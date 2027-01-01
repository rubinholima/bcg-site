import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { mediaKeyFromStoredUrl } from '../common/media-key.util';
import {
  isLibraryKey,
  isPrivateMediaFolderKey,
  isSharedLogoKey,
  isSharedMediaFolderKey,
  mediaFolderSegment,
  requiresTenantIdOnUpload,
} from './media-access.config';

@Injectable()
export class MediaAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantAccess: TenantAccessService,
  ) {}

  async resolveUploadTenantId(
    allowed: string[] | null,
    sizeKey: string,
    bodyTenantId?: string,
    slug?: string,
  ): Promise<string | null> {
    const size = sizeKey.toLowerCase();
    // A classificação deve preceder a gravação e usar o mesmo segmento que o S3.
    if (!/^[a-z0-9_-]+$/.test(size)) throw new BadRequestException('Pasta de mídia inválida.');
    const explicit = typeof bodyTenantId === 'string' ? bodyTenantId.trim() : '';
    if (size === 'galeria_clubes' && slug) {
      const tenant = await this.prisma.tenant.findFirst({
        where: { slug: slug.toLowerCase() }, select: { id: true },
      });
      if (!tenant || (explicit && explicit !== tenant.id)) throw new BadRequestException('Confira a empresa da galeria.');
      this.tenantAccess.assertCanAccessTenant(allowed, tenant.id);
      return tenant.id;
    }
    if (size === 'eventos' && slug) {
      const event = await this.prisma.event.findUnique({
        where: { id: slug.toLowerCase() }, select: { tenantId: true, organizer: true },
      });
      if (!event) throw new BadRequestException('Evento não encontrado.');
      if (event.organizer === 'group') return null;
      if (!event.tenantId || (explicit && explicit !== event.tenantId)) throw new BadRequestException('Confira a empresa do evento.');
      this.tenantAccess.assertCanAccessTenant(allowed, event.tenantId);
      return event.tenantId;
    }
    if (!requiresTenantIdOnUpload(size)) return null;
    const id = explicit || (allowed?.length === 1 ? allowed[0] : '');
    if (!id) throw new BadRequestException('Selecione a empresa para o envio desta mídia.');
    this.tenantAccess.assertCanAccessTenant(allowed, id);
    if (allowed === null && !(await this.prisma.tenant.findUnique({ where: { id }, select: { id: true } }))) {
      throw new BadRequestException('Empresa não encontrada.');
    }
    return id;
  }

  async assertCanReadKey(key: string, allowed: string[] | null, group?: GroupReadAccess): Promise<void> {
    if (!(await this.filterAccessibleKeys([key], allowed, { group })).has(key)) {
      throw new ForbiddenException('Acesso negado a este arquivo.');
    }
  }

  /** A mesma decisão vale para lista, leitura, alteração de nome e exclusão. */
  async filterAccessibleKeys(
    keys: string[],
    allowed: string[] | null,
    options: { group?: GroupReadAccess; target?: string } = {},
  ): Promise<Set<string>> {
    const { group, target } = options;
    const valid = [...new Set(keys.filter(isLibraryKey))];
    const result = new Set<string>();
    for (let start = 0; start < valid.length; start += 250) {
      const batch = valid.slice(start, start + 250);
      const owners = new Map(batch.map(key => [key, new Set<string>()]));
      const add = (key: string, id: string | null | undefined) => {
        if (id?.trim()) owners.get(key)?.add(id.trim());
      };
      const metadata = await this.prisma.mediaMeta.findMany({
        where: { key: { in: batch } }, select: { key: true, tenantId: true },
      });
      for (const row of metadata) add(row.key, row.tenantId);
      const scoped = batch.filter(key => !isSharedLogoKey(key) && !isSharedMediaFolderKey(key));
      const restricted = new Set(scoped.filter(isPrivateMediaFolderKey));
      if (scoped.length) {
        await this.pathOwners(scoped, restricted, add);
        // Cada consulta de histórico só pode resolver chaves da sua própria pasta.
        // Assim, a presença de outros itens na listagem não muda a decisão individual.
        const folders = new Map<string | null, string[]>();
        for (const key of scoped) {
          const folder = mediaFolderSegment(key);
          if (!folders.has(folder)) folders.set(folder, []);
          folders.get(folder)!.push(key);
        }
        for (const [folder, keys] of folders) {
          const members = new Set(keys);
          await this.historicalOwners(keys, folder, (key, id) => {
            if (members.has(key)) add(key, id);
          });
        }
        if (group && folders.has('psicologia_apoio')) {
          const unowned = folders.get('psicologia_apoio')!.filter(key => !owners.get(key)?.size);
          if (unowned.length) await this.authorizeGroupDocuments(unowned, group, restricted);
        }
      }
      // Não escolher uma das empresas em caso de divergência, nem mesmo para um superadmin.
      const ids = [...new Set([...owners.values()].flatMap(set => [...set]))];
      const existing = allowed ?? (ids.length ? (await this.prisma.tenant.findMany({
        where: { id: { in: ids } }, select: { id: true },
      })).map(row => row.id) : []);
      for (const [key, evidence] of owners) {
        if (evidence.size === 0 && !restricted.has(key)) result.add(key);
        const [owner] = evidence;
        if (evidence.size === 1 && existing.includes(owner) && (!target || owner === target)) result.add(key);
      }
    }
    return result;
  }

  private async pathOwners(keys: string[], restricted: Set<string>, add: AddOwner) {
    const byId = (pattern: RegExp) => {
      const paths = new Map<string, string>();
      for (const key of keys) {
        const id = pattern.exec(key)?.[1];
        if (id) {
          paths.set(key, id);
          restricted.add(key);
        }
      }
      return paths;
    };
    const ids = (paths: Map<string, string>) => [...new Set(paths.values())];
    const link = (paths: Map<string, string>, rows: Array<{ id: string; tenantId: string }>) => {
      const index = new Map(rows.map(row => [row.id, row.tenantId]));
      for (const [key, id] of paths) add(key, index.get(id));
    };
    for (const [key, id] of byId(/^logos\/tenants\/([^/.]+)\./i)) add(key, id);
    for (const [key, id] of byId(/^media\/imprensa\/([^/]+)\//i)) add(key, id);
    const players = byId(/^media\/jogadores-documentos\/([^/]+)\//i);
    const invites = byId(/^media\/cadastro-convite\/([^/]+)\//i);
    const galleries = byId(/^media\/galeria_clubes\/([^/]+)\//i);
    const events = byId(/^(?:logos|media)\/eventos\/([^/.]+)[/.]/i);
    const select = { id: true, tenantId: true };
    if (players.size) link(players, await this.prisma.player.findMany({ where: { id: { in: ids(players) } }, select }));
    if (invites.size) link(invites, await this.prisma.registrationInvite.findMany({ where: { id: { in: ids(invites) } }, select }));
    if (galleries.size) {
      const clubs = await this.prisma.tenant.findMany({ where: { slug: { in: ids(galleries) } }, select: { id: true, slug: true } });
      for (const [key, slug] of galleries) add(key, clubs.find(c => c.slug === slug)?.id);
    }
    if (events.size) {
      const rows = await this.prisma.event.findMany({ where: { id: { in: ids(events) } }, select: { ...select, organizer: true } });
      for (const [key, id] of events) {
        const row = rows.find(event => event.id === id);
        if (row?.organizer === 'group') restricted.delete(key);
        else add(key, row?.tenantId);
      }
    }
  }

  /** Materiais explicitamente cadastrados para o grupo são lidos só no contexto autorizado. */
  private async authorizeGroupDocuments(keys: string[], group: GroupReadAccess, restricted: Set<string>) {
    if (group.health) {
      const materials = await this.prisma.psychologySupportMaterial.findMany({
        where: { fileKey: { in: keys }, tenantId: null }, select: { fileKey: true },
      });
      for (const row of materials) restricted.delete(row.fileKey);
    }
    if (group.learnerId) {
      const lessons = await this.prisma.learningLesson.findMany({
        where: {
          fileKey: { in: keys },
          module: { course: { tenantId: null, enrollments: { some: { userId: group.learnerId } } } },
        },
        select: { fileKey: true },
      });
      for (const row of lessons) if (row.fileKey) restricted.delete(row.fileKey);
    }
  }

  /** O filtro SQL apenas reduz os candidatos. Só uma chave exata é evidência de titularidade. */
  private async historicalOwners(keys: string[], folder: string | null, add: AddOwner) {
    const db = this.prisma;
    const url = (value: string | null, tenantId: string | null) => {
      const key = mediaKeyFromStoredUrl(value);
      if (key) add(key, tenantId);
    };
    const candidates = keys.map(key => ({ contains: key.split('/').pop()! }));
    const photoWhere = { OR: candidates.map(photoUrl => ({ photoUrl })) };
    const fileWhere = { OR: candidates.map(fileUrl => ({ fileUrl })) };
    const select = { tenantId: true, photoUrl: true };
    const photos = (rows: Array<{ tenantId: string | null; photoUrl: string | null }>) => {
      for (const row of rows) url(row.photoUrl, row.tenantId);
    };
    const tenant = { select: { tenantId: true } };
    const exact = { in: keys };
    // Uma URL inserida como foto ou logo não comprova a titularidade de um documento.
    const protectedDocument = folder === 'cadastro-convite' || folder === 'psicologia_apoio' || folder === 'jogadores-documentos';
    if (!protectedDocument) {
      // As relações legadas do cadastro podem apontar para outra pasta da biblioteca.
      for (const row of await db.tenant.findMany({
        where: { OR: candidates.map(logoUrl => ({ logoUrl })) }, select: { id: true, logoUrl: true },
      })) url(row.logoUrl, row.id);
      photos(await db.player.findMany({ where: photoWhere, select }));
      for (const row of await db.tenantPressPhoto.findMany({ where: { s3Key: exact }, select: { s3Key: true, tenantId: true } }))
        add(row.s3Key, row.tenantId);
      for (const row of await db.eventPhoto.findMany({ where: { s3Key: exact }, select: { s3Key: true, event: { select: { tenantId: true, organizer: true } } } }))
        if (row.event.organizer !== 'group') add(row.s3Key, row.event.tenantId);
    }
    if (folder === 'psicologia_apoio') {
      for (const row of await db.psychologySupportMaterial.findMany({ where: { fileKey: exact }, select: { fileKey: true, tenantId: true } }))
        add(row.fileKey, row.tenantId);
      for (const row of await db.learningLesson.findMany({ where: { fileKey: exact }, select: { fileKey: true, module: { select: { course: tenant } } } }))
        if (row.fileKey) add(row.fileKey, row.module.course.tenantId);
    }
    if (folder === 'jogadores-documentos' || folder === 'cadastro-convite') {
      for (const row of await db.legalDocument.findMany({ where: { fileKey: exact }, select: { fileKey: true, player: tenant } }))
        add(row.fileKey, row.player.tenantId);
    }
    if (folder === 'patrimonio') photos(await db.asset.findMany({ where: photoWhere, select }));
    if (folder === 'comissao') photos(await db.technicalStaff.findMany({ where: photoWhere, select }));
    if (folder === 'rh') photos(await db.employee.findMany({ where: photoWhere, select }));
    if (folder === 'psicologia') photos(await db.psychologist.findMany({ where: photoWhere, select }));
    if (folder === 'medico' || folder === 'psicologia') photos(await db.healthIntern.findMany({ where: photoWhere, select }));
    if (folder === 'medico') {
      for (const row of await db.medicalStaff.findMany({
        where: { OR: [...photoWhere.OR, ...candidates.map(signatureImageUrl => ({ signatureImageUrl }))] },
        select: { ...select, signatureImageUrl: true },
      })) {
        url(row.photoUrl, row.tenantId);
        url(row.signatureImageUrl, row.tenantId);
      }
    }
    if (folder === 'rh_documentos' || folder === 'cadastro-convite') {
      for (const row of await db.employeeDocument.findMany({
        where: { OR: [{ fileKey: exact }, ...fileWhere.OR] }, select: { employee: tenant, fileKey: true, fileUrl: true },
      })) {
        if (row.fileKey) add(row.fileKey, row.employee.tenantId);
        url(row.fileUrl, row.employee.tenantId);
      }
      if (folder === 'cadastro-convite') return;
      for (const row of await db.socialPedagogyDocument.findMany({ where: fileWhere, select: { player: tenant, fileUrl: true } }))
        url(row.fileUrl, row.player.tenantId);
      for (const row of await db.employee.findMany({
        where: { OR: candidates.flatMap(c => [{ ctpsUrl: c }, { admissionMedicalExamFileUrl: c }, { dismissalMedicalExamFileUrl: c }]) },
        select: { tenantId: true, ctpsUrl: true, admissionMedicalExamFileUrl: true, dismissalMedicalExamFileUrl: true },
      })) for (const value of [row.ctpsUrl, row.admissionMedicalExamFileUrl, row.dismissalMedicalExamFileUrl]) url(value, row.tenantId);
      for (const row of await db.employeeDependent.findMany({
        where: { OR: candidates.flatMap(c => [{ birthCertificateFileUrl: c }, { schoolAttendanceFileUrl: c }, { vaccinationCardFileUrl: c }]) },
        select: { employee: tenant, birthCertificateFileUrl: true, schoolAttendanceFileUrl: true, vaccinationCardFileUrl: true },
      })) for (const value of [row.birthCertificateFileUrl, row.schoolAttendanceFileUrl, row.vaccinationCardFileUrl]) url(value, row.employee.tenantId);
    }
    if (folder === 'futebol_treinadores') {
      const files = { tenantId: true, fileUrl: true };
      for (const row of await db.footballMatchAttachment.findMany({ where: fileWhere, select: files })) url(row.fileUrl, row.tenantId);
      for (const row of await db.coachTrainingPlanTemplate.findMany({ where: fileWhere, select: files })) url(row.fileUrl, row.tenantId);
      for (const row of await db.coachTrainingSessionAttachment.findMany({ where: fileWhere, select: { fileUrl: true, session: tenant } })) url(row.fileUrl, row.session.tenantId);
      for (const row of await db.coachMatchReportAttachment.findMany({ where: fileWhere, select: { fileUrl: true, report: tenant } })) url(row.fileUrl, row.report.tenantId);
      for (const row of await db.goalkeeperMatchAnalysisAttachment.findMany({ where: fileWhere, select: { fileUrl: true, analysis: tenant } })) url(row.fileUrl, row.analysis.tenantId);
    }
    if (folder === 'jogadores_apoio') {
      for (const row of await db.player.findMany({ where: { images: { not: Prisma.AnyNull } }, select: { tenantId: true, images: true } })) {
        if (Array.isArray(row.images)) for (const image of row.images) {
          if (image && typeof image === 'object' && !Array.isArray(image) && typeof image.url === 'string') url(image.url, row.tenantId);
        }
      }
    }
    if (folder === 'logistica_comprovantes') {
      for (const row of await db.travelLogistics.findMany({
        where: { beatscodeMeta: { path: ['expenseLines'], not: Prisma.AnyNull } }, select: { tenantId: true, beatscodeMeta: true },
      })) {
        const meta = row.beatscodeMeta;
        if (meta && typeof meta === 'object' && !Array.isArray(meta) && Array.isArray(meta.expenseLines)) {
          for (const line of meta.expenseLines) {
            if (line && typeof line === 'object' && !Array.isArray(line) && typeof line.receiptUrl === 'string') url(line.receiptUrl, row.tenantId);
          }
        }
      }
    }
  }
}

type GroupReadAccess = { health: boolean; learnerId?: string | null };
type AddOwner = (key: string, tenantId: string | null | undefined) => void;

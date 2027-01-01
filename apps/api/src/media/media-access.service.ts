import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import {
  isPrivateMediaFolderKey,
  isSharedLogoKey,
  isSharedMediaFolderKey,
  mediaFolderSegment,
  normalizeStorageKey,
  requiresTenantIdOnUpload,
} from './media-access.config';

type ResolveResult = 'shared' | 'deny' | string[];

@Injectable()
export class MediaAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantAccess: TenantAccessService,
  ) {}

  tenantRequiredForUpload(sizeKey: string): boolean {
    return requiresTenantIdOnUpload(sizeKey);
  }

  async resolveUploadTenantId(
    allowedTenantIds: string[] | null,
    sizeKey: string,
    bodyTenantId?: string,
    slug?: string,
  ): Promise<string | null> {
    const size = sizeKey.toLowerCase();
    if (size === 'galeria_clubes' && slug?.trim()) {
      const tenantId = await this.tenantIdFromGaleriaSlug(slug.trim());
      if (tenantId) {
        this.tenantAccess.assertCanAccessTenant(allowedTenantIds, tenantId);
        return tenantId;
      }
      return null;
    }
    if (!requiresTenantIdOnUpload(size)) return null;

    const explicit = typeof bodyTenantId === 'string' ? bodyTenantId.trim() : '';
    if (explicit) {
      this.tenantAccess.assertCanAccessTenant(allowedTenantIds, explicit);
      return explicit;
    }
    if (Array.isArray(allowedTenantIds) && allowedTenantIds.length === 1) {
      return allowedTenantIds[0]!;
    }
    if (allowedTenantIds === null) {
      throw new BadRequestException('Informe tenantId (empresa) para upload nesta pasta.');
    }
    throw new BadRequestException(
      'Informe tenantId (empresa) para upload nesta pasta ou use um usuário com escopo de uma única empresa.',
    );
  }

  async assertCanReadKey(
    key: string,
    allowedTenantIds: string[] | null,
    metaTenantId?: string | null,
  ): Promise<void> {
    if (allowedTenantIds === null) return;
    const verdict = await this.resolveKeyAccess(key, metaTenantId);
    if (verdict === 'shared') return;
    if (verdict === 'deny') {
      throw new ForbiddenException('Acesso negado a este arquivo.');
    }
    const ok = verdict.some((id) => this.tenantAccess.canAccessTenant(allowedTenantIds, id));
    if (!ok) throw new ForbiddenException('Acesso negado a este arquivo.');
  }

  async filterAccessibleKeys(
    keys: string[],
    allowedTenantIds: string[] | null,
  ): Promise<Set<string>> {
    if (allowedTenantIds === null) return new Set(keys);
    const metaRows = keys.length
      ? await this.prisma.mediaMeta.findMany({
          where: { key: { in: keys } },
          select: { key: true, tenantId: true },
        })
      : [];
    const metaMap = new Map(metaRows.map((r) => [r.key, r.tenantId]));
    const allowed = new Set<string>();
    for (const key of keys) {
      const verdict = await this.resolveKeyAccess(key, metaMap.get(key) ?? null);
      if (verdict === 'shared') {
        allowed.add(key);
        continue;
      }
      if (verdict === 'deny') continue;
      if (verdict.some((id) => this.tenantAccess.canAccessTenant(allowedTenantIds, id))) {
        allowed.add(key);
      }
    }
    return allowed;
  }

  private async resolveKeyAccess(
    rawKey: string,
    metaTenantId?: string | null,
  ): Promise<ResolveResult> {
    const key = normalizeStorageKey(rawKey);
    if (!key) return 'deny';

    if (isSharedLogoKey(key)) return 'shared';
    if (isSharedMediaFolderKey(key)) return 'shared';

    const pathTenant = await this.tenantIdsFromPath(key);
    if (pathTenant === 'shared') return 'shared';
    if (pathTenant && pathTenant.length > 0) return pathTenant;

    if (metaTenantId?.trim()) return [metaTenantId.trim()];

    const fromDb = await this.tenantIdsFromRelations(key);
    if (fromDb.length > 0) return fromDb;

    if (isPrivateMediaFolderKey(key)) return 'deny';

    // Histórico em pastas não privadas — mantém acesso (sem inferir tenant).
    return 'shared';
  }

  private async tenantIdsFromPath(key: string): Promise<string[] | 'shared' | null> {
    const logoTenant = key.match(/^logos\/tenants\/([a-z0-9]+)\./i);
    if (logoTenant?.[1]) return [logoTenant[1]];

    const logoEvent = key.match(/^logos\/eventos\/([a-z0-9]+)\./i);
    if (logoEvent?.[1]) {
      return this.tenantIdsForEventId(logoEvent[1]);
    }

    const imprensa = key.match(/^media\/imprensa\/([a-z0-9]+)\//i);
    if (imprensa?.[1]) return [imprensa[1]];

    const galeria = key.match(/^media\/galeria_clubes\/([^/]+)\//i);
    if (galeria?.[1]) {
      const tid = await this.tenantIdFromGaleriaSlug(galeria[1]);
      return tid ? [tid] : null;
    }

    const eventos = key.match(/^media\/eventos\/([a-z0-9]+)\//i);
    if (eventos?.[1]) {
      const r = await this.tenantIdsForEventId(eventos[1]);
      return r;
    }

    const jogDoc = key.match(/^media\/jogadores-documentos\/([a-z0-9]+)\//i);
    if (jogDoc?.[1]) {
      const player = await this.prisma.player.findUnique({
        where: { id: jogDoc[1] },
        select: { tenantId: true },
      });
      return player ? [player.tenantId] : null;
    }

    return null;
  }

  private async tenantIdsForEventId(eventId: string): Promise<string[] | 'shared'> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { tenantId: true, organizer: true },
    });
    if (!event) return 'shared';
    if (event.organizer === 'group' || !event.tenantId) return 'shared';
    return [event.tenantId];
  }

  private async tenantIdFromGaleriaSlug(slug: string): Promise<string | null> {
    const tenant = await this.prisma.tenant.findFirst({
      where: { slug: slug.toLowerCase() },
      select: { id: true },
    });
    return tenant?.id ?? null;
  }

  private async tenantIdsFromRelations(key: string): Promise<string[]> {
    const ids = new Set<string>();

    const press = await this.prisma.tenantPressPhoto.findFirst({
      where: { s3Key: key },
      select: { tenantId: true },
    });
    if (press) ids.add(press.tenantId);

    const eventPhoto = await this.prisma.eventPhoto.findFirst({
      where: { s3Key: key },
      select: { event: { select: { tenantId: true, organizer: true } } },
    });
    if (eventPhoto?.event.tenantId) ids.add(eventPhoto.event.tenantId);

    const tenantLogo = await this.prisma.tenant.findFirst({
      where: { logoUrl: { contains: key } },
      select: { id: true },
    });
    if (tenantLogo) ids.add(tenantLogo.id);

    const players = await this.prisma.player.findMany({
      where: { photoUrl: { contains: key } },
      select: { tenantId: true },
      take: 8,
    });
    for (const p of players) ids.add(p.tenantId);

    const seg = mediaFolderSegment(key);
    if (seg === 'patrimonio') {
      const assets = await this.prisma.asset.findMany({
        where: { OR: [{ photoUrl: { contains: key } }] },
        select: { tenantId: true },
        take: 4,
      });
      for (const a of assets) ids.add(a.tenantId);
    }

    return [...ids];
  }
}
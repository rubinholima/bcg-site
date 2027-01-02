import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ANALYSIS_PRIVATE_PREFIX, S3Service } from '../s3/s3.service';
import { COPINHA_KEY } from '../federation/fpf/copinha-2027';
import {
  archiveOf,
  mergeBroadcastOverride,
  resolveFixtureBroadcast,
  validExpiration,
  type Archive,
} from '../federation/fixture-broadcast';
import { competitionVersion, metadataConflict, metadataJson, metadataObject } from './competition-metadata';
import { assertCompetitionReader, assessmentKind } from './copinha-access';
import { CompetitionMatchEditAccessService } from './competition-match-edit-access.service';
import { assignmentMode } from './coverage-plan';

export const PART_BYTES = 8 * 1024 * 1024;
const MAX_BYTES = 10 * 1024 ** 3;
const issuer = 'cup360-match-upload';
type Scope = { userId: string; coordinator: boolean; allowed: string[] | null; analysis: boolean };
type Upload = {
  tenant: string;
  fixture: string;
  actor: string;
  id: string;
  upload: string;
  size: number;
  expiresAt?: string | null;
  version: string;
};
export type UploadAction = {
  action: 'start' | 'cancel' | 'finish';
  authorized?: boolean;
  size?: number;
  expiresAt?: string | null;
  broadcastVersion?: string;
  ticket?: string;
  tags?: string[];
};

function prefix(tenant: string) {
  return ANALYSIS_PRIVATE_PREFIX + tenant.replace(/[^a-zA-Z0-9_-]/g, '_') + '/';
}

function objectKey(tenant: string, fixture: string, id: string) {
  return prefix(tenant) + 'copinha/' + fixture + '/' + id + '.mp4';
}

function sources(tenantId: string): Prisma.AnalysisVideoSourceWhereInput {
  return {
    tenantId,
    analysisSession: { tenantId },
    sourceType: 'UPLOAD',
    processingStatus: 'ready',
    storageKey: { startsWith: prefix(tenantId) },
    mimeType: { in: ['video/mp4', 'video/webm'] },
  };
}

@Injectable()
export class CopinhaLibraryService {
  constructor(
    private readonly db: PrismaService,
    private readonly tenants: TenantAccessService,
    private readonly s3: S3Service,
    private readonly jwt: JwtService,
    private readonly editors: CompetitionMatchEditAccessService,
  ) {}

  private async game(id: string, scope: Scope, management = false) {
    if (management && !scope.coordinator) throw new ForbiddenException();
    const fixture = await this.db.externalCompetitionFixture.findUnique({
      where: { id },
      include: { competition: true },
    });
    if (!fixture || fixture.competition.sourceKey !== COPINHA_KEY) throw new NotFoundException();
    this.tenants.assertCanAccessTenant(scope.allowed, fixture.competition.tenantId);
    if (management && !(await this.editors.resolveAuth(
      scope.userId, fixture.competition.tenantId, scope.coordinator, fixture.competition.coordinatorUserId,
    )).canEdit) throw new ForbiddenException();
    await assertCompetitionReader(this.db, fixture.competition, scope.userId, scope.coordinator);
    return fixture;
  }

  // A replacement upload in Analysis must never inherit approval for the old video.
  async verifiedBroadcasts(tenant: string, provenance: Prisma.JsonValue) {
    const links = metadataObject(metadataObject(provenance).broadcastLinks);
    const archives = Object.entries(links).flatMap(([key, value]) => {
      const entry = metadataObject(value);
      const archive = archiveOf(entry.archive);
      return entry.recordingState === 'internal' && archive?.kind === 'analysis' ? [{ key, archive }] : [];
    });
    const versions = new Map<string, string>();
    if (archives.length) {
      const rows = await this.db.analysisVideoSource.findMany({
        where: { ...sources(tenant), id: { in: archives.map((a) => a.archive.id) } },
        select: { id: true, updatedAt: true },
      });
      for (const row of rows) versions.set(row.id, row.updatedAt.toISOString());
    }
    const invalid = new Set(archives.filter((a) => versions.get(a.archive.id) !== a.archive.version).map((a) => a.key));
    return (key: string) => {
      const view = resolveFixtureBroadcast(provenance, key);
      return invalid.has(key)
        ? { ...view, recordingState: 'unavailable' as const, archiveAvailable: false, archiveVersion: null, recordingUnavailable: true }
        : view;
    };
  }

  async library(id: string, scope: Scope) {
    const competition = await this.db.externalCompetition.findUniqueOrThrow({ where: { id } });
    if (competition.sourceKey !== COPINHA_KEY) throw new NotFoundException();
    this.tenants.assertCanAccessTenant(scope.allowed, competition.tenantId);
    await assertCompetitionReader(this.db, competition, scope.userId, scope.coordinator);
    const broadcast = await this.verifiedBroadcasts(competition.tenantId, competition.provenance);
    const userId = scope.userId;
    const fixtures = await this.db.externalCompetitionFixture.findMany({
      where: { competitionId: id },
      orderBy: [{ kickoffAt: 'asc' }, { matchNumber: 'asc' }],
      select: {
        id: true,
        matchNumber: true,
        sourceKey: true,
        phase: true,
        status: true,
        manualLive: true,
        dateLabel: true,
        timeLabel: true,
        kickoffAt: true,
        group: { select: { name: true } },
        homeLabel: true,
        awayLabel: true,
        homeClub: { select: { crestUrl: true } },
        awayClub: { select: { crestUrl: true } },
        assignments: { where: { userId }, select: { status: true, history: true } },
        evaluations: {
          where: { evaluatorUserId: userId, athlete: { tenantId: competition.tenantId } },
          select: {
            athlete: { select: { name: true } },
            score: true,
            status: true,
            revisions: true,
            updatedAt: true,
            id: true,
          },
        },
      },
    });
    const monitors = await this.db.talentMonitor.findMany({
      where: {
        tenantId: competition.tenantId,
        status: 'active',
        athlete: { tenantId: competition.tenantId },
        history: { array_contains: [{ action: 'highlight' }] },
      },
      select: { athlete: { select: { name: true, id: true } }, history: true },
    });
    const ids = new Set(fixtures.map((f) => f.id));
    const monitored = monitors.flatMap((m) => {
      const history = Array.isArray(m.history) ? m.history : [];
      const games = history.flatMap((h) =>
        h &&
        typeof h === 'object' &&
        !Array.isArray(h) &&
        h.action === 'highlight' &&
        typeof h.fixtureId === 'string' &&
        ids.has(h.fixtureId) &&
        (scope.coordinator || h.actorId === userId)
          ? [h.fixtureId]
          : [],
      );
      return games.length ? [{ ...m.athlete, games: [...new Set(games)] }] : [];
    });
    return {
      monitored,
      games: fixtures.map(({ assignments, evaluations, ...f }) => ({
        ...f,
        competition: { sourceKey: competition.sourceKey },
        ...broadcast(f.sourceKey),
        myStatus: assignments[0]?.status,
        myReplay: assignmentMode(assignments[0]?.history ?? null).replay,
        marks: evaluations.map(({ revisions, ...mark }) => ({ ...mark, kind: assessmentKind(revisions) })),
      })),
    };
  }

  async request(id: string, scope: Scope, kind: 'missing' | 'broken', version: string) {
    const { competition, sourceKey } = await this.game(id, scope);
    if (kind !== 'missing' && kind !== 'broken') throw new BadRequestException();
    const current = resolveFixtureBroadcast(competition.provenance, sourceKey);
    if (version !== current.broadcastVersion) throw new ConflictException('Atualize o jogo antes de solicitar.');
    const base = metadataObject(competition.provenance);
    const requests = metadataObject(base.recordingRequests);
    const prior = metadataObject(requests[sourceKey]);
    if (current.requests?.[kind]) return { saved: true };
    const row = {
      ...(prior.version === version ? prior : {}),
      version,
      [kind]: { at: new Date().toISOString(), actorId: scope.userId },
    };
    await this.db.externalCompetition
      .update({
        where: competitionVersion(competition),
        data: { provenance: metadataJson({ ...base, recordingRequests: { ...requests, [sourceKey]: row } }) },
      })
      .catch(metadataConflict);
    return { saved: true };
  }

  async videos(id: string, scope: Scope) {
    if (!scope.analysis) throw new ForbiddenException();
    const { competition } = await this.game(id, scope, true);
    return this.db.analysisVideoSource.findMany({
      where: sources(competition.tenantId),
      select: { id: true, title: true, analysisSession: { select: { title: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async authorizeSource(tenant: string, id: string, analysis: boolean): Promise<Archive> {
    if (!analysis || typeof id !== 'string' || !id) throw new ForbiddenException();
    const src = await this.db.analysisVideoSource.findFirst({ where: { ...sources(tenant), id } });
    if (!src) throw new NotFoundException('Vídeo privado indisponível.');
    return { kind: 'analysis', id, version: src.updatedAt.toISOString() };
  }

  async stream(id: string, scope: Scope, version: string, range?: string) {
    const { competition, sourceKey } = await this.game(id, scope);
    const view = resolveFixtureBroadcast(competition.provenance, sourceKey);
    const links = metadataObject(metadataObject(competition.provenance).broadcastLinks);
    const archive = archiveOf(metadataObject(links[sourceKey]).archive);
    if (!view.archiveAvailable || !archive || !version || view.archiveVersion !== version) throw new NotFoundException();
    const tenant = competition.tenantId;
    let key = objectKey(tenant, id, archive.id);
    let type = 'video/mp4';
    if (archive.kind === 'analysis') {
      const video = await this.db.analysisVideoSource.findFirst({ where: { ...sources(tenant), id: archive.id } });
      if (!video?.storageKey || video.updatedAt.toISOString() !== archive.version) throw new NotFoundException();
      key = video.storageKey;
      type = video.mimeType!;
    }
    if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) throw new BadRequestException();
    const file = await this.s3.matchVideo(key, range).catch(() => {
      throw new NotFoundException('Arquivo indisponível.');
    });
    return { ...file, type };
  }

  private verify(ticket: string | undefined, fixture: string, scope: Scope) {
    if (!scope.coordinator || typeof ticket !== 'string') throw new ForbiddenException();
    let session: Upload;
    try {
      session = this.jwt.verify<Upload>(ticket, { algorithms: ['HS256'], issuer });
    } catch {
      throw new ForbiddenException('Envio inválido ou expirado.');
    }
    this.tenants.assertCanAccessTenant(scope.allowed, session.tenant);
    if (session.actor !== scope.userId || session.fixture !== fixture) throw new ForbiddenException();
    return { ...session, key: objectKey(session.tenant, fixture, session.id) };
  }

  async part(id: string, scope: Scope, ticket: string, part: number, body?: Buffer) {
    const session = this.verify(ticket, id, scope);
    const remaining = session.size - (part - 1) * PART_BYTES;
    if (
      !Number.isSafeInteger(part) ||
      part < 1 ||
      !body ||
      remaining <= 0 ||
      body.length !== Math.min(PART_BYTES, remaining) ||
      (part === 1 && body.toString('ascii', 4, 8) !== 'ftyp')
    )
      throw new BadRequestException('Parte de MP4 inválida.');
    return { tag: await this.s3.putMatchPart(session.key, session.upload, part, body) };
  }

  async upload(id: string, scope: Scope, input: UploadAction) {
    if (input.action === 'cancel') {
      const session = this.verify(input.ticket, id, scope);
      await this.s3.cancelMatchVideo(session.key, session.upload);
      return { cancelled: true };
    }
    const { competition, sourceKey } = await this.game(id, scope, true);
    const tenant = competition.tenantId;
    const { broadcastVersion } = resolveFixtureBroadcast(competition.provenance, sourceKey);
    if (input.action === 'start') {
      const size = input.size;
      if (
        input.authorized !== true ||
        (input.expiresAt != null && !validExpiration(input.expiresAt)) ||
        !size ||
        !Number.isSafeInteger(size) ||
        size < 12 ||
        size > MAX_BYTES ||
        input.broadcastVersion !== broadcastVersion
      )
        throw new BadRequestException('Confira autorização, tamanho e versão.');
      const uuid = randomUUID();
      const upload = await this.s3.beginMatchVideo(objectKey(tenant, id, uuid));
      const session: Upload = {
        tenant,
        fixture: id,
        actor: scope.userId,
        upload,
        size,
        id: uuid,
        version: broadcastVersion,
        expiresAt: input.expiresAt,
      };
      return { ticket: this.jwt.sign(session, { issuer, expiresIn: '12h' }), partBytes: PART_BYTES };
    }
    const session = this.verify(input.ticket, id, scope);
    if (session.tenant !== tenant || session.version !== broadcastVersion)
      throw new ConflictException('A transmissão mudou.');
    const tags = input.tags;
    if (
      input.action !== 'finish' ||
      !Array.isArray(tags) ||
      tags.length !== Math.ceil(session.size / PART_BYTES) ||
      tags.some((t) => typeof t !== 'string' || !t || t.length > 128)
    )
      throw new BadRequestException('Envio incompleto.');
    const archive: Archive = { kind: 'upload', id: session.id, version: new Date().toISOString() };
    if (session.expiresAt && !validExpiration(session.expiresAt)) throw new BadRequestException('Prazo da gravação encerrado.');
    const merged = mergeBroadcastOverride(competition.provenance, sourceKey, { expiresAt: session.expiresAt }, scope.userId, archive);
    await this.s3.finishMatchVideo(session.key, session.upload, tags);
    await this.db.externalCompetition
      .update({ where: competitionVersion(competition), data: { provenance: metadataJson(merged.provenance) } })
      .catch(async (e) => {
        if (e?.code === 'P2025') await this.s3.deleteObject(session.key);
        return metadataConflict(e);
      });
    return { saved: true };
  }
}

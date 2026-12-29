import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateScoutDto } from './dto/create-scout.dto';
import { UpdateScoutDto } from './dto/update-scout.dto';
import { CreateProspectDto } from './dto/create-prospect.dto';
import { UpdateProspectDto } from './dto/update-prospect.dto';
import { CreateReportDto } from './dto/create-report.dto';
import { ScoutLocationPingDto, ScoutTrackingDto } from './dto/scout-location.dto';
import { ApproveProspectDto, PromoteProspectDto } from './dto/approve-prospect.dto';
import { UpdateCtScheduleDto } from './dto/update-ct-schedule.dto';
import {
  SCOUTING_EVALUATION_OUTCOMES,
  CT_SCHEDULE_STATUSES,
  type CtScheduleStatus,
  type ScoutingEvaluationOutcome,
} from './captacao.constants';
import {
  buildOperationalSchedulerNotification,
  resolveCaptacaoManagerEmail,
} from './captacao-notify.util';
import {
  buildManagerApprovalEmailHtml,
  buildManagerApprovalEmailText,
  captacaoProspectProfileUrl,
  computeReportDimensionRatings,
  enrichProspectDisplay,
  isProspectInCtQueue,
  mergeDescriptiveObservation,
  resolveStageFromOutcome,
} from './captacao-scouting.util';
import { ManagerDecisionDto } from './dto/manager-decision.dto';
import { ProposeCtDto } from './dto/propose-ct.dto';
import { SupervisorCtDto } from './dto/supervisor-ct.dto';
import {
  CAPTACAO_MANAGER_DECISIONS,
  type CaptacaoManagerDecision,
} from './captacao.constants';
import { MailService } from '../common/mail.service';
import { PhysioTryoutClearanceService } from '../fisioterapia/physio-tryout-clearance.service';
import { TryoutWorkflowService } from '../tryout-workflow/tryout-workflow.service';
import { isProspectInTryoutWorkflow } from '../tryout-workflow/tryout-workflow.constants';
import { TenantAccessService } from '../auth/tenant-access.service';
import { S3Service } from '../s3/s3.service';

const SCOUTING_PROSPECT_PHOTO_KINDS = ['face', 'full_body'] as const;

const ACTIVE_STAGES = [
  'identificado',
  'em_observacao',
  'prioridade',
  'tryout',
  'negociacao',
];

const prospectListSelect = {
  id: true,
  name: true,
  position: true,
  birthDate: true,
  nationality: true,
  currentClub: true,
  competition: true,
  competitionLevel: true,
  contractSituation: true,
  contractEndDate: true,
  agentName: true,
  agentPhone: true,
  agentEmail: true,
  targetCategory: true,
  priority: true,
  stage: true,
  evaluationOutcome: true,
  overallRating: true,
  technicalRating: true,
  tacticalRating: true,
  physicalRating: true,
  cognitiveRating: true,
  descriptiveObservation: true,
  preferredFoot: true,
  height: true,
  weight: true,
  source: true,
  scoutId: true,
} as const;

@Injectable()
export class CaptacaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly physioTryoutClearance: PhysioTryoutClearanceService,
    private readonly tryoutWorkflow: TryoutWorkflowService,
    private readonly tenantAccess: TenantAccessService,
    private readonly s3: S3Service,
  ) {}

  private normalizeEvaluationOutcome(value?: string | null): ScoutingEvaluationOutcome {
    if (
      value &&
      SCOUTING_EVALUATION_OUTCOMES.includes(value as ScoutingEvaluationOutcome)
    ) {
      return value as ScoutingEvaluationOutcome;
    }
    return 'pendente';
  }

  private buildSchedulerNotification(
    input: Parameters<typeof buildOperationalSchedulerNotification>[0],
  ) {
    return buildOperationalSchedulerNotification(input);
  }

  private async notifyManagerForApproval(input: {
    prospect: {
      id: string;
      tenantId: string;
      name: string;
      position?: string | null;
      currentClub?: string | null;
      targetCategory?: string | null;
    };
    scoutName?: string | null;
    overallRating?: number | null;
    technicalRating?: number | null;
    tacticalRating?: number | null;
    physicalRating?: number | null;
    cognitiveRating?: number | null;
    needsLodging?: boolean | null;
    presentationDate?: string | null;
  }): Promise<{ sent: boolean; error?: string }> {
    const to = resolveCaptacaoManagerEmail();
    const { subject, text } = buildManagerApprovalEmailText({
      prospectName: input.prospect.name,
      position: input.prospect.position,
      currentClub: input.prospect.currentClub,
      targetCategory: input.prospect.targetCategory,
      scoutName: input.scoutName,
      overallRating: input.overallRating,
      technicalRating: input.technicalRating,
      tacticalRating: input.tacticalRating,
      physicalRating: input.physicalRating,
      cognitiveRating: input.cognitiveRating,
      needsLodging: input.needsLodging,
      presentationDate: input.presentationDate,
      profileUrl: captacaoProspectProfileUrl(input.prospect.id, input.prospect.tenantId),
    });
    const profileUrl = captacaoProspectProfileUrl(input.prospect.id, input.prospect.tenantId);
    const html = buildManagerApprovalEmailHtml({
      prospectName: input.prospect.name,
      profileUrl,
      scoutName: input.scoutName,
      overallRating: input.overallRating,
    });
    return this.mail.sendMail({ to, subject, text, html });
  }

  private async notifyManagerTryout(input: {
    prospect: {
      id: string;
      tenantId: string;
      name: string;
      position?: string | null;
      targetCategory?: string | null;
    };
    scoutName?: string | null;
    matchName?: string | null;
  }): Promise<{ sent: boolean; error?: string }> {
    const to = resolveCaptacaoManagerEmail();
    const profileUrl = captacaoProspectProfileUrl(input.prospect.id, input.prospect.tenantId);
    const text = [
      'Olá,',
      '',
      'Novo encaminhamento para teste / try-out na captação.',
      '',
      `Atleta: ${input.prospect.name}`,
      input.prospect.position ? `Posição: ${input.prospect.position}` : null,
      input.prospect.targetCategory ? `Categoria alvo: ${input.prospect.targetCategory}` : null,
      input.scoutName ? `Captador: ${input.scoutName}` : null,
      input.matchName ? `Jogo: ${input.matchName}` : null,
      '',
      `Ficha: ${profileUrl}`,
      '',
      'Agendamento operacional: WhatsApp (33) 98413-3636 — não use o telefone do agente.',
      '',
      'Boston City Group — Captação',
    ]
      .filter(Boolean)
      .join('\n');
    return this.mail.sendMail({
      to,
      subject: `Captação — try-out: ${input.prospect.name}`,
      text,
    });
  }

  private assertGerenteDecisor(role: string | undefined): void {
    const r = role?.trim().toLowerCase() ?? '';
    if (
      r === 'gerente' ||
      r === 'gestor' ||
      r === 'super_admin' ||
      r === 'company_admin'
    ) {
      return;
    }
    throw new ForbiddenException('Decisão exclusiva do gerente de futebol.');
  }

  private validateLodgingForOutcome(
    evaluationOutcome: ScoutingEvaluationOutcome,
    needsLodging?: boolean,
    presentationDate?: string,
  ) {
    if (evaluationOutcome !== 'aprovado') return;
    if (needsLodging === false && !presentationDate?.trim()) {
      throw new BadRequestException(
        'Informe a data de apresentação quando o atleta não precisa de alojamento.',
      );
    }
  }

  async getStats(tenantId?: string) {
    const where: Prisma.ScoutingProspectWhereInput = tenantId
      ? { tenantId }
      : {};
    const scoutWhere: Prisma.ScoutWhereInput = tenantId
      ? { tenantId, active: true }
      : { active: true };

    const [byStage, byPriority, totalScouts, totalReports, activeProspects] =
      await Promise.all([
        this.prisma.scoutingProspect.groupBy({
          by: ['stage'],
          where,
          _count: true,
        }),
        this.prisma.scoutingProspect.groupBy({
          by: ['priority'],
          where: { ...where, stage: { notIn: ['recusado', 'arquivado', 'aprovado'] } },
          _count: true,
        }),
        this.prisma.scout.count({ where: scoutWhere }),
        this.prisma.scoutingReport.count({
          where: tenantId ? { tenantId } : {},
        }),
        this.prisma.scoutingProspect.count({
          where: {
            ...where,
            stage: { in: ACTIVE_STAGES },
          },
        }),
      ]);

    return {
      activeProspects,
      totalScouts,
      totalReports,
      byStage: Object.fromEntries(byStage.map((r) => [r.stage, r._count])),
      byPriority: Object.fromEntries(
        byPriority.map((r) => [r.priority, r._count]),
      ),
    };
  }

  // ─── Scouts ───────────────────────────────────────────────────────────────

  async findScouts(tenantId?: string, active?: string, search?: string) {
    const where: Prisma.ScoutWhereInput = {};
    if (tenantId) where.tenantId = tenantId;
    if (active === 'true') where.active = true;
    if (active === 'false') where.active = false;
    if (search?.trim()) {
      where.OR = [
        { name: { contains: search.trim(), mode: 'insensitive' } },
        { email: { contains: search.trim(), mode: 'insensitive' } },
      ];
    }

    const scouts = await this.prisma.scout.findMany({
      where,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        technicalStaff: { select: { id: true, name: true, role: true } },
        _count: {
          select: {
            prospects: {
              where: { stage: { in: ACTIVE_STAGES } },
            },
            reports: true,
          },
        },
      },
    });

    return scouts.map((s) => ({
      ...s,
      activeProspectsCount: s._count.prospects,
      reportsCount: s._count.reports,
      locationStatus: this.locationStatus(s),
      _count: undefined,
    }));
  }

  private locationStatus(scout: {
    isTracking: boolean;
    lastLocationAt: Date | null;
  }): 'live' | 'recent' | 'offline' {
    if (!scout.lastLocationAt) return 'offline';
    const ageMs = Date.now() - scout.lastLocationAt.getTime();
    if (scout.isTracking && ageMs < 10 * 60 * 1000) return 'live';
    if (ageMs < 24 * 60 * 60 * 1000) return 'recent';
    return 'offline';
  }

  private async reverseGeocode(lat: number, lng: number): Promise<string | null> {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'json');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lng));
      url.searchParams.set('zoom', '14');
      url.searchParams.set('accept-language', 'pt-BR');
      const res = await fetch(url.toString(), {
        headers: { 'User-Agent': 'BCG-Platform-Captacao/1.0 (contact@bostoncitygroup.biz)' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { display_name?: string };
      if (!data.display_name) return null;
      return data.display_name.split(',').slice(0, 3).join(',').trim();
    } catch {
      return null;
    }
  }

  async getMapData(tenantId?: string) {
    const where: Prisma.ScoutWhereInput = { active: true };
    if (tenantId) where.tenantId = tenantId;

    const scouts = await this.prisma.scout.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            prospects: {
              where: { stage: { in: ACTIVE_STAGES } },
            },
          },
        },
      },
    });

    const scoutIds = scouts.map((s) => s.id);
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const pings = scoutIds.length
      ? await this.prisma.scoutLocationPing.findMany({
          where: {
            scoutId: { in: scoutIds },
            createdAt: { gte: since },
          },
          orderBy: { createdAt: 'asc' },
          take: 500,
        })
      : [];

    const trails: Record<string, Array<{ lat: number; lng: number; at: string; label?: string | null }>> = {};
    for (const ping of pings) {
      if (!trails[ping.scoutId]) trails[ping.scoutId] = [];
      trails[ping.scoutId].push({
        lat: ping.latitude,
        lng: ping.longitude,
        at: ping.createdAt.toISOString(),
        label: ping.label,
      });
    }

    return {
      scouts: scouts.map((s) => ({
        id: s.id,
        name: s.name,
        tenantId: s.tenantId,
        lastLatitude: s.lastLatitude,
        lastLongitude: s.lastLongitude,
        lastLocationLabel: s.lastLocationLabel,
        lastLocationAt: s.lastLocationAt,
        isTracking: s.isTracking,
        trackingStartedAt: s.trackingStartedAt,
        activeProspectsCount: s._count.prospects,
        locationStatus: this.locationStatus(s),
        regions: s.regions,
      })),
      trails,
      updatedAt: new Date().toISOString(),
    };
  }

  async getScoutLocationHistory(scoutId: string, limit = 50) {
    await this.findScout(scoutId);
    return this.prisma.scoutLocationPing.findMany({
      where: { scoutId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async recordPing(scoutId: string, dto: ScoutLocationPingDto) {
    const scout = await this.findScout(scoutId);
    if (dto.latitude == null || dto.longitude == null) {
      throw new BadRequestException('latitude e longitude obrigatórios');
    }

    let label = dto.label?.trim() || null;
    if (!label && dto.reverseGeocode) {
      label = await this.reverseGeocode(dto.latitude, dto.longitude);
    }

    const now = new Date();
    const [ping] = await this.prisma.$transaction([
      this.prisma.scoutLocationPing.create({
        data: {
          tenantId: scout.tenantId,
          scoutId,
          latitude: dto.latitude,
          longitude: dto.longitude,
          accuracy: dto.accuracy ?? null,
          altitude: dto.altitude ?? null,
          heading: dto.heading ?? null,
          speed: dto.speed ?? null,
          label,
          source: dto.source || 'checkin',
          reportId: dto.reportId || null,
        },
      }),
      this.prisma.scout.update({
        where: { id: scoutId },
        data: {
          lastLatitude: dto.latitude,
          lastLongitude: dto.longitude,
          lastLocationLabel: label,
          lastLocationAt: now,
        },
      }),
    ]);

    return ping;
  }

  async setTracking(scoutId: string, dto: ScoutTrackingDto) {
    await this.findScout(scoutId);
    return this.prisma.scout.update({
      where: { id: scoutId },
      data: {
        isTracking: dto.active,
        trackingStartedAt: dto.active ? new Date() : null,
        ...(!dto.active && {
          isTracking: false,
        }),
      },
    });
  }

  async findScout(id: string) {
    const scout = await this.prisma.scout.findUnique({
      where: { id },
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        technicalStaff: true,
        prospects: {
          where: { stage: { in: ACTIVE_STAGES } },
          orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
          take: 50,
        },
        reports: {
          orderBy: { reportDate: 'desc' },
          take: 20,
          include: {
            prospect: { select: { id: true, name: true, position: true } },
          },
        },
      },
    });
    if (!scout) throw new NotFoundException('Captador não encontrado');
    return scout;
  }

  async createScout(dto: CreateScoutDto) {
    if (!dto.tenantId?.trim()) throw new BadRequestException('tenantId obrigatório');
    if (!dto.name?.trim()) throw new BadRequestException('Nome obrigatório');
    return this.prisma.scout.create({
      data: {
        tenantId: dto.tenantId,
        technicalStaffId: dto.technicalStaffId || null,
        name: dto.name.trim(),
        email: dto.email?.trim() || null,
        phone: dto.phone?.trim() || null,
        regions: dto.regions ?? undefined,
        categories: dto.categories ?? undefined,
        specialties: dto.specialties ?? undefined,
        licenseInfo: dto.licenseInfo?.trim() || null,
        active: dto.active ?? true,
        notes: dto.notes?.trim() || null,
      },
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  async updateScout(id: string, dto: UpdateScoutDto) {
    await this.findScout(id);
    return this.prisma.scout.update({
      where: { id },
      data: {
        ...(dto.technicalStaffId !== undefined && {
          technicalStaffId: dto.technicalStaffId || null,
        }),
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.email !== undefined && { email: dto.email?.trim() || null }),
        ...(dto.phone !== undefined && { phone: dto.phone?.trim() || null }),
        ...(dto.regions !== undefined && { regions: dto.regions }),
        ...(dto.categories !== undefined && { categories: dto.categories }),
        ...(dto.specialties !== undefined && { specialties: dto.specialties }),
        ...(dto.licenseInfo !== undefined && {
          licenseInfo: dto.licenseInfo?.trim() || null,
        }),
        ...(dto.active !== undefined && { active: dto.active }),
        ...(dto.notes !== undefined && { notes: dto.notes?.trim() || null }),
      },
    });
  }

  async removeScout(id: string) {
    const active = await this.prisma.scoutingProspect.count({
      where: { scoutId: id, stage: { in: ACTIVE_STAGES } },
    });
    if (active > 0) {
      throw new BadRequestException(
        'Captador com prospects ativos. Reatribua ou arquive antes de excluir.',
      );
    }
    await this.prisma.scout.delete({ where: { id } });
    return { ok: true };
  }

  // ─── Prospects ────────────────────────────────────────────────────────────

  async findProspects(
    tenantId?: string,
    stage?: string,
    priority?: string,
    scoutId?: string,
    search?: string,
  ) {
    const where: Prisma.ScoutingProspectWhereInput = {};
    if (tenantId) where.tenantId = tenantId;
    if (stage) where.stage = stage;
    if (priority) where.priority = priority;
    if (scoutId) where.scoutId = scoutId;
    if (search?.trim()) {
      where.OR = [
        { name: { contains: search.trim(), mode: 'insensitive' } },
        { currentClub: { contains: search.trim(), mode: 'insensitive' } },
        { position: { contains: search.trim(), mode: 'insensitive' } },
      ];
    }

    return this.prisma.scoutingProspect.findMany({
      where,
      orderBy: [
        { priority: 'asc' },
        { overallRating: 'desc' },
        { updatedAt: 'desc' },
      ],
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        scout: { select: { id: true, name: true } },
        player: { select: { id: true, name: true, photoUrl: true } },
        _count: { select: { reports: true } },
      },
    });
  }

  async findProspect(id: string, allowed?: string[] | null) {
    const prospect = await this.prisma.scoutingProspect.findUnique({
      where: { id },
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        scout: true,
        player: true,
        reports: {
          orderBy: { reportDate: 'desc' },
          include: { scout: { select: { id: true, name: true } } },
        },
      },
    });
    if (!prospect) throw new NotFoundException('Prospect não encontrado');
    if (allowed !== undefined) {
      this.tenantAccess.assertCanAccessTenant(allowed, prospect.tenantId);
    }
    return this.attachPhysioClearanceStatus(enrichProspectDisplay(prospect));
  }

  private async attachPhysioClearanceStatus<T extends { id: string; tenantId: string }>(row: T) {
    return this.tryoutWorkflow.enrichProspectTryout(row);
  }

  async getPhysioClearanceOperationalStatus(prospectId: string) {
    const prospect = await this.prisma.scoutingProspect.findUnique({
      where: { id: prospectId },
      select: { id: true },
    });
    if (!prospect) throw new NotFoundException('Prospect não encontrado');
    return this.physioTryoutClearance.getOperationalStatusForProspect(prospectId);
  }

  async findCtEvaluationQueue(tenantId?: string) {
    const where: Prisma.ScoutingProspectWhereInput = {
      stage: { notIn: ['recusado', 'arquivado'] },
      NOT: { ctScheduleStatus: 'concluido' },
      OR: [
        {
          ctScheduleStatus: {
            in: ['nao_agendado', 'agendado', 'faltou', 'compareceu', 'em_avaliacao'],
          },
        },
        { stage: 'tryout' },
        { evaluationOutcome: { in: ['para_teste', 'aprovado'] } },
      ],
    };
    if (tenantId) where.tenantId = tenantId;

    const rows = await this.prisma.scoutingProspect.findMany({
      where,
      orderBy: [
        { priority: 'asc' },
        { ctScheduledAt: 'asc' },
        { updatedAt: 'desc' },
      ],
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        scout: { select: { id: true, name: true, phone: true } },
        reports: {
          orderBy: { reportDate: 'desc' },
          take: 1,
          select: {
            id: true,
            overallRating: true,
            technicalRating: true,
            tacticalRating: true,
            physicalRating: true,
            cognitiveRating: true,
            scoutNotes: true,
            strengths: true,
            weaknesses: true,
            risks: true,
          },
        },
      },
    });

    return Promise.all(
      rows
        .filter((p) => isProspectInCtQueue(p))
        .map(async (p) => this.attachPhysioClearanceStatus(enrichProspectDisplay(p))),
    );
  }

  async findPlayerCaptacaoHistory(playerId: string) {
    const prospect = await this.prisma.scoutingProspect.findFirst({
      where: { playerId },
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        scout: { select: { id: true, name: true, phone: true, email: true } },
        reports: {
          orderBy: { reportDate: 'desc' },
          include: { scout: { select: { id: true, name: true } } },
        },
      },
    });
    if (!prospect) return null;
    return this.attachPhysioClearanceStatus(enrichProspectDisplay(prospect));
  }

  async updateCtSchedule(id: string, dto: UpdateCtScheduleDto) {
    const prospect = await this.prisma.scoutingProspect.findUnique({ where: { id } });
    if (!prospect) throw new NotFoundException('Prospect não encontrado');

    const nextStatus = dto.ctScheduleStatus;
    if (nextStatus && !CT_SCHEDULE_STATUSES.includes(nextStatus)) {
      throw new BadRequestException('Status de agendamento inválido.');
    }

    const data: Prisma.ScoutingProspectUpdateInput = {};

    if (nextStatus) {
      data.ctScheduleStatus = nextStatus;
      if (nextStatus === 'agendado') {
        if (!dto.ctScheduledAt?.trim()) {
          throw new BadRequestException('Informe data e hora do agendamento.');
        }
        data.ctScheduledAt = new Date(dto.ctScheduledAt);
        if (dto.presentationDate?.trim()) {
          data.presentationDate = dto.presentationDate.trim();
        }
      } else if (nextStatus === 'faltou') {
        if (dto.ctScheduleNotes !== undefined) {
          data.ctScheduleNotes = dto.ctScheduleNotes?.trim() || null;
        }
      } else if (nextStatus === 'compareceu') {
        if (dto.presentationDate?.trim()) {
          data.presentationDate = dto.presentationDate.trim();
        } else if (!prospect.presentationDate) {
          const today = new Date().toISOString().slice(0, 10);
          data.presentationDate = today;
        }
      } else if (nextStatus === 'em_avaliacao') {
        await this.physioTryoutClearance.assertCanStartCtFieldEvaluation(id);
        data.ctEvaluationStartedAt = new Date();
        if (dto.presentationDate?.trim()) {
          data.presentationDate = dto.presentationDate.trim();
        }
      } else if (nextStatus === 'concluido') {
        data.ctEvaluationCompletedAt = new Date();
      }
    }

    if (dto.ctScheduledAt && !nextStatus) {
      data.ctScheduledAt = new Date(dto.ctScheduledAt);
    }
    if (dto.ctScheduleNotes !== undefined && nextStatus !== 'faltou') {
      data.ctScheduleNotes = dto.ctScheduleNotes?.trim() || null;
    }
    if (dto.presentationDate !== undefined && !['agendado', 'compareceu', 'em_avaliacao'].includes(nextStatus ?? '')) {
      data.presentationDate = dto.presentationDate?.trim() || null;
    }

    const updated = await this.prisma.scoutingProspect.update({
      where: { id },
      data,
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        scout: true,
        player: true,
        reports: {
          orderBy: { reportDate: 'desc' },
          include: { scout: { select: { id: true, name: true } } },
        },
      },
    });

    await this.tryoutWorkflow.onCtScheduleChange(id, nextStatus);

    return this.attachPhysioClearanceStatus(enrichProspectDisplay(updated));
  }

  async createProspect(dto: CreateProspectDto) {
    if (!dto.tenantId?.trim()) throw new BadRequestException('tenantId obrigatório');
    if (!dto.name?.trim()) throw new BadRequestException('Nome obrigatório');
    const evaluationOutcome = this.normalizeEvaluationOutcome(dto.evaluationOutcome);
    const prospect = await this.prisma.scoutingProspect.create({
      data: {
        tenantId: dto.tenantId,
        playerId: dto.playerId || null,
        scoutId: dto.scoutId || null,
        stage: resolveStageFromOutcome(evaluationOutcome, dto.stage || 'identificado'),
        priority: dto.priority || 'media',
        name: dto.name.trim(),
        birthDate: dto.birthDate || null,
        nationality: dto.nationality || null,
        position: dto.position || null,
        secondaryPositions: dto.secondaryPositions ?? undefined,
        preferredFoot: dto.preferredFoot || null,
        height: dto.height ?? null,
        weight: dto.weight ?? null,
        currentClub: dto.currentClub || null,
        competition: dto.competition || null,
        competitionLevel: dto.competitionLevel || null,
        contractSituation: dto.contractSituation || null,
        contractEndDate: dto.contractEndDate || null,
        agentName: dto.agentName || null,
        agentPhone: dto.agentPhone || null,
        agentEmail: dto.agentEmail || null,
        source: dto.source || null,
        sourceDetails: dto.sourceDetails || null,
        targetCategory: dto.targetCategory || null,
        strengths: dto.strengths || null,
        weaknesses: dto.weaknesses || null,
        risks: dto.risks || null,
        profileLinks: dto.profileLinks ?? undefined,
        notes: dto.notes || null,
        evaluationOutcome,
        descriptiveObservation: dto.descriptiveObservation?.trim() || null,
        guardianName: dto.guardianName?.trim() || null,
        guardianPhone: dto.guardianPhone?.trim() || null,
        guardianEmail: dto.guardianEmail?.trim() || null,
        guardianAddress: dto.guardianAddress?.trim() || null,
        flowPath: dto.flowPath?.trim() || 'tryout',
        arrivalReferralSource: dto.arrivalReferralSource?.trim() || null,
        proposedCtAt: dto.proposedCtAt ? new Date(dto.proposedCtAt) : null,
        needsLodging: dto.needsLodging ?? null,
        technicalRating: dto.technicalRating ?? null,
        tacticalRating: dto.tacticalRating ?? null,
        physicalRating: dto.physicalRating ?? null,
        cognitiveRating: dto.cognitiveRating ?? null,
      },
      include: {
        scout: { select: { id: true, name: true } },
      },
    });

    if (
      evaluationOutcome === 'para_teste' ||
      evaluationOutcome === 'aprovado' ||
      dto.flowPath === 'tryout'
    ) {
      await this.tryoutWorkflow.enterTryoutWorkflow(
        prospect.id,
        dto.arrivalReferralSource ?? dto.source ?? null,
      );
    }

    return prospect;
  }

  async uploadProspectPhoto(
    prospectId: string,
    kind: string,
    file: { buffer: Buffer; mimetype?: string; originalname?: string },
    allowed: string[] | null,
  ) {
    if (
      !SCOUTING_PROSPECT_PHOTO_KINDS.includes(
        kind as (typeof SCOUTING_PROSPECT_PHOTO_KINDS)[number],
      )
    ) {
      throw new BadRequestException('Tipo de foto inválido (face ou full_body).');
    }
    if (!file?.buffer?.length) {
      throw new BadRequestException('Envie o arquivo no campo "file".');
    }
    const prospect = await this.findProspect(prospectId, allowed);
    const mime = file.mimetype?.trim() || 'image/jpeg';
    if (!mime.startsWith('image/')) {
      throw new BadRequestException('Envie uma imagem (JPG, PNG ou WEBP).');
    }
    const uploaded = await this.s3.uploadMedia(
      file.buffer,
      mime,
      'captacao_prospects',
      `${prospect.tenantId}_${prospectId}`,
    );
    const updated = await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data:
        kind === 'face'
          ? { facePhotoUrl: uploaded.url }
          : { fullBodyPhotoUrl: uploaded.url },
    });
    return this.attachPhysioClearanceStatus(enrichProspectDisplay(updated));
  }

  async updateProspect(id: string, dto: UpdateProspectDto) {
    await this.findProspect(id);
    return this.prisma.scoutingProspect.update({
      where: { id },
      data: {
        ...(dto.playerId !== undefined && { playerId: dto.playerId || null }),
        ...(dto.scoutId !== undefined && { scoutId: dto.scoutId || null }),
        ...(dto.stage !== undefined && { stage: dto.stage }),
        ...(dto.priority !== undefined && { priority: dto.priority }),
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.birthDate !== undefined && { birthDate: dto.birthDate || null }),
        ...(dto.nationality !== undefined && { nationality: dto.nationality || null }),
        ...(dto.position !== undefined && { position: dto.position || null }),
        ...(dto.secondaryPositions !== undefined && {
          secondaryPositions: dto.secondaryPositions,
        }),
        ...(dto.preferredFoot !== undefined && {
          preferredFoot: dto.preferredFoot || null,
        }),
        ...(dto.height !== undefined && { height: dto.height ?? null }),
        ...(dto.weight !== undefined && { weight: dto.weight ?? null }),
        ...(dto.currentClub !== undefined && {
          currentClub: dto.currentClub || null,
        }),
        ...(dto.competition !== undefined && {
          competition: dto.competition || null,
        }),
        ...(dto.competitionLevel !== undefined && {
          competitionLevel: dto.competitionLevel || null,
        }),
        ...(dto.contractSituation !== undefined && {
          contractSituation: dto.contractSituation || null,
        }),
        ...(dto.contractEndDate !== undefined && {
          contractEndDate: dto.contractEndDate || null,
        }),
        ...(dto.agentName !== undefined && { agentName: dto.agentName || null }),
        ...(dto.agentPhone !== undefined && { agentPhone: dto.agentPhone || null }),
        ...(dto.agentEmail !== undefined && { agentEmail: dto.agentEmail || null }),
        ...(dto.source !== undefined && { source: dto.source || null }),
        ...(dto.sourceDetails !== undefined && {
          sourceDetails: dto.sourceDetails || null,
        }),
        ...(dto.targetCategory !== undefined && {
          targetCategory: dto.targetCategory || null,
        }),
        ...(dto.strengths !== undefined && { strengths: dto.strengths || null }),
        ...(dto.weaknesses !== undefined && { weaknesses: dto.weaknesses || null }),
        ...(dto.risks !== undefined && { risks: dto.risks || null }),
        ...(dto.profileLinks !== undefined && { profileLinks: dto.profileLinks }),
        ...(dto.notes !== undefined && { notes: dto.notes || null }),
        ...(dto.evaluationOutcome !== undefined && {
          evaluationOutcome: this.normalizeEvaluationOutcome(dto.evaluationOutcome),
        }),
        ...(dto.descriptiveObservation !== undefined && {
          descriptiveObservation: dto.descriptiveObservation?.trim() || null,
        }),
        ...(dto.needsLodging !== undefined && { needsLodging: dto.needsLodging }),
        ...(dto.presentationDate !== undefined && {
          presentationDate: dto.presentationDate || null,
        }),
      },
    });
  }

  async removeProspect(id: string) {
    await this.findProspect(id);
    await this.prisma.scoutingProspect.delete({ where: { id } });
    return { ok: true };
  }

  // ─── Reports ──────────────────────────────────────────────────────────────

  async findReports(tenantId?: string, prospectId?: string, scoutId?: string) {
    const where: Prisma.ScoutingReportWhereInput = {};
    if (tenantId) where.tenantId = tenantId;
    if (prospectId) where.prospectId = prospectId;
    if (scoutId) where.scoutId = scoutId;

    return this.prisma.scoutingReport.findMany({
      where,
      orderBy: { reportDate: 'desc' },
      include: {
        prospect: { select: prospectListSelect },
        scout: { select: { id: true, name: true, phone: true } },
      },
      take: 200,
    });
  }

  async findReport(id: string) {
    const report = await this.prisma.scoutingReport.findUnique({
      where: { id },
      include: {
        prospect: {
          include: {
            scout: { select: { id: true, name: true, phone: true, email: true } },
            player: { select: { id: true, name: true, photoUrl: true } },
          },
        },
        scout: { select: { id: true, name: true, phone: true, email: true } },
      },
    });
    if (!report) throw new NotFoundException('Relatório não encontrado');
    return report;
  }

  async createReport(dto: CreateReportDto) {
    if (!dto.tenantId?.trim()) throw new BadRequestException('tenantId obrigatório');
    if (!dto.prospectId) throw new BadRequestException('prospectId obrigatório');
    if (!dto.scoutId) throw new BadRequestException('scoutId obrigatório');
    if (!dto.recommendation?.trim()) {
      throw new BadRequestException('Recomendação obrigatória');
    }

    const prospect = await this.findProspect(dto.prospectId);
    if (prospect.tenantId !== dto.tenantId) {
      throw new BadRequestException('Prospect não pertence ao tenant');
    }

    let locationLabel = dto.locationLabel?.trim() || null;
    if (
      !locationLabel &&
      dto.reverseGeocode &&
      dto.latitude != null &&
      dto.longitude != null
    ) {
      locationLabel = await this.reverseGeocode(dto.latitude, dto.longitude);
    }

    const mentalPayload =
      dto.cognitive != null
        ? (dto.cognitive as Prisma.InputJsonValue)
        : dto.mental != null
          ? (dto.mental as Prisma.InputJsonValue)
          : undefined;

    const dimensionRatings = computeReportDimensionRatings({
      technical: dto.technical,
      tactical: dto.tactical,
      physical: dto.physical,
      mental: dto.mental,
      cognitive: dto.cognitive,
    });

    const evaluationOutcome = this.normalizeEvaluationOutcome(dto.evaluationOutcome);
    this.validateLodgingForOutcome(
      evaluationOutcome,
      dto.needsLodging,
      dto.presentationDate,
    );

    const needsLodging =
      dto.needsLodging !== undefined ? dto.needsLodging : prospect.needsLodging;
    const presentationDate =
      needsLodging === false
        ? (dto.presentationDate?.trim() || prospect.presentationDate)
        : null;

    const report = await this.prisma.scoutingReport.create({
      data: {
        tenantId: dto.tenantId,
        prospectId: dto.prospectId,
        scoutId: dto.scoutId,
        reportDate: dto.reportDate ? new Date(dto.reportDate) : new Date(),
        matchName: dto.matchName || null,
        matchDate: dto.matchDate || null,
        competition: dto.competition || null,
        minutesObserved: dto.minutesObserved ?? null,
        positionPlayed: dto.positionPlayed || null,
        observationType: dto.observationType || null,
        opponentStrength: dto.opponentStrength || null,
        technical:
          dto.technical != null
            ? (dto.technical as Prisma.InputJsonValue)
            : undefined,
        tactical:
          dto.tactical != null
            ? (dto.tactical as Prisma.InputJsonValue)
            : undefined,
        physical:
          dto.physical != null
            ? (dto.physical as Prisma.InputJsonValue)
            : undefined,
        mental: mentalPayload,
        ...dimensionRatings,
        overallRating: dto.overallRating ?? null,
        evaluationOutcome,
        recommendation: dto.recommendation,
        strengths: dto.strengths || null,
        weaknesses: dto.weaknesses || null,
        risks: dto.risks || null,
        scoutNotes: dto.scoutNotes || null,
        latitude: dto.latitude ?? null,
        longitude: dto.longitude ?? null,
        locationLabel,
      },
      include: {
        scout: { select: { id: true, name: true } },
        prospect: { select: prospectListSelect },
      },
    });

    if (dto.latitude != null && dto.longitude != null) {
      await this.recordPing(dto.scoutId, {
        latitude: dto.latitude,
        longitude: dto.longitude,
        label: locationLabel || undefined,
        source: 'report',
        reportId: report.id,
        reverseGeocode: false,
      });
    }

    const descriptiveObservation = mergeDescriptiveObservation({
      scoutNotes: dto.scoutNotes,
      strengths: dto.strengths,
      weaknesses: dto.weaknesses,
      risks: dto.risks,
    });

    let nextStage = prospect.stage;
    if (dto.recommendation === 'contratar' && prospect.stage === 'identificado') {
      nextStage = 'prioridade';
    } else if (prospect.stage === 'identificado') {
      nextStage = 'em_observacao';
    }
    nextStage = resolveStageFromOutcome(evaluationOutcome, nextStage);

    await this.prisma.scoutingProspect.update({
      where: { id: dto.prospectId },
      data: {
        observationCount: { increment: 1 },
        lastObservedAt: report.reportDate,
        overallRating: dto.overallRating ?? prospect.overallRating,
        recommendation: dto.recommendation,
        strengths: dto.strengths || prospect.strengths,
        weaknesses: dto.weaknesses || prospect.weaknesses,
        risks: dto.risks || prospect.risks,
        scoutId: dto.scoutId,
        evaluationOutcome,
        technicalRating: dimensionRatings.technicalRating ?? prospect.technicalRating,
        tacticalRating: dimensionRatings.tacticalRating ?? prospect.tacticalRating,
        physicalRating: dimensionRatings.physicalRating ?? prospect.physicalRating,
        cognitiveRating: dimensionRatings.cognitiveRating ?? prospect.cognitiveRating,
        descriptiveObservation: descriptiveObservation ?? prospect.descriptiveObservation,
        needsLodging: needsLodging ?? null,
        presentationDate: presentationDate ?? null,
        stage: nextStage,
        ...(evaluationOutcome === 'para_teste' || evaluationOutcome === 'aprovado'
          ? {
              ctScheduleStatus:
                prospect.ctScheduleStatus &&
                prospect.ctScheduleStatus !== 'nao_agendado'
                  ? prospect.ctScheduleStatus
                  : ('nao_agendado' as CtScheduleStatus),
            }
          : {}),
      },
    });

    let schedulerNotification: ReturnType<CaptacaoService['buildSchedulerNotification']> | null =
      null;
    let managerEmail: { sent: boolean; error?: string } | null = null;
    const notifyTimestamps: Prisma.ScoutingProspectUpdateInput = {};

    if (evaluationOutcome === 'para_teste') {
      schedulerNotification = this.buildSchedulerNotification({
        prospect: {
          name: prospect.name,
          position: prospect.position,
          currentClub: prospect.currentClub,
          targetCategory: prospect.targetCategory,
          priority: prospect.priority,
          evaluationOutcome,
          agentPhone: prospect.agentPhone,
        },
        scoutName: report.scout?.name,
        overallRating: dto.overallRating ?? null,
        ...dimensionRatings,
        matchName: dto.matchName,
        recommendation: dto.recommendation,
        prospectId: dto.prospectId,
      });
      if (schedulerNotification.whatsappUrl) {
        notifyTimestamps.schedulerNotifiedAt = new Date();
      }
      managerEmail = await this.notifyManagerTryout({
        prospect: {
          id: prospect.id,
          tenantId: prospect.tenantId,
          name: prospect.name,
          position: prospect.position,
          targetCategory: prospect.targetCategory,
        },
        scoutName: report.scout?.name,
        matchName: dto.matchName,
      });
      if (managerEmail.sent) {
        notifyTimestamps.managerNotifiedAt = new Date();
      }
    }

    if (evaluationOutcome === 'para_teste' || evaluationOutcome === 'aprovado') {
      await this.tryoutWorkflow.enterTryoutWorkflow(
        dto.prospectId,
        prospect.arrivalReferralSource ?? prospect.source,
      );
    }

    if (Object.keys(notifyTimestamps).length > 0) {
      await this.prisma.scoutingProspect.update({
        where: { id: dto.prospectId },
        data: notifyTimestamps,
      });
    }

    return { ...report, schedulerNotification, managerEmail };
  }

  // ─── Supervisor → cadastro do clube ───────────────────────────────────────

  async approveProspect(
    id: string,
    dto: ApproveProspectDto,
    actorName: string,
  ) {
    const prospect = await this.findProspect(id);
    const allowed = ['tryout', 'negociacao', 'prioridade', 'aprovado'];
    if (!allowed.includes(prospect.stage)) {
      throw new BadRequestException(
        'Só é possível aprovar prospects em try-out, negociação ou prioridade.',
      );
    }
    if (prospect.playerId) {
      throw new BadRequestException('Prospect já vinculado a um atleta cadastrado.');
    }
    if (isProspectInTryoutWorkflow(prospect) && prospect.managerDecision !== 'aprovado') {
      throw new BadRequestException('Aguardando aprovação da gerência de futebol (Try Out).');
    }

    return this.prisma.scoutingProspect.update({
      where: { id },
      data: {
        stage: 'aprovado',
        supervisorApprovedAt: new Date(),
        supervisorApprovedBy: actorName,
        supervisorNotes: dto.notes?.trim() || null,
        legalStatus: 'pendente',
      },
      include: {
        scout: { select: { id: true, name: true } },
        player: { select: { id: true, name: true } },
      },
    });
  }

  async promoteToPlayer(id: string, dto: PromoteProspectDto) {
    const prospect = await this.findProspect(id);
    if (prospect.stage !== 'aprovado') {
      throw new BadRequestException(
        'O prospect precisa estar aprovado pelo supervisor antes do cadastro no clube.',
      );
    }
    if (isProspectInTryoutWorkflow(prospect)) {
      this.tryoutWorkflow.assertCanPromoteToSquad(prospect);
    }

    if (prospect.playerId) {
      const player = await this.prisma.player.findUnique({
        where: { id: prospect.playerId },
      });
      if (player) {
        return { prospect, player, created: false };
      }
    }

    let playerId = dto.playerId?.trim();
    if (playerId) {
      const existing = await this.prisma.player.findUnique({
        where: { id: playerId },
      });
      if (!existing || existing.tenantId !== prospect.tenantId) {
        throw new BadRequestException('Jogador não encontrado neste clube.');
      }
    } else {
      const created = await this.prisma.player.create({
        data: {
          tenantId: prospect.tenantId,
          name: prospect.name,
          category: prospect.targetCategory || null,
          birthDate: prospect.birthDate || null,
          nationality: prospect.nationality || null,
          height: prospect.height ?? null,
          weight: prospect.weight ?? null,
          preferredFoot: prospect.preferredFoot || null,
          position: prospect.position || null,
          currentTeam: prospect.currentClub || null,
        },
      });
      playerId = created.id;
    }

    const updated = await this.prisma.scoutingProspect.update({
      where: { id },
      data: {
        playerId,
        stage: 'cadastrado',
        legalStatus: 'em_andamento',
        tryoutWorkflowStage: 'concluido',
        tryoutCompletedAt: new Date(),
      },
      include: {
        player: { select: { id: true, name: true, photoUrl: true } },
        scout: { select: { id: true, name: true } },
      },
    });

    const player = await this.prisma.player.findUniqueOrThrow({
      where: { id: playerId! },
    });

    await this.physioTryoutClearance.linkPlayerOnPromote(id, playerId!);

    return { prospect: updated, player, created: !dto.playerId };
  }

  // ─── Fluxo mobile: supervisor CT + fila gerente ───────────────────────────

  async findSupervisorQueue(tenantId?: string) {
    const where: Prisma.ScoutingProspectWhereInput = {
      proposedCtAt: { not: null },
      supervisorCtConfirmedAt: null,
      stage: { in: ['tryout', 'prioridade', 'em_observacao'] },
    };
    if (tenantId?.trim()) where.tenantId = tenantId.trim();
    const rows = await this.prisma.scoutingProspect.findMany({
      where,
      orderBy: { proposedCtAt: 'asc' },
      include: {
        scout: { select: { id: true, name: true, phone: true, email: true } },
      },
    });
    return rows.map((p) => enrichProspectDisplay(p));
  }

  async proposeCtSchedule(id: string, dto: ProposeCtDto) {
    await this.findProspect(id);
    return this.prisma.scoutingProspect.update({
      where: { id },
      data: {
        proposedCtAt: new Date(dto.proposedCtAt),
        ctScheduleNotes: dto.notes?.trim() || null,
      },
    });
  }

  async updateSupervisorCt(id: string, dto: SupervisorCtDto, actorName: string) {
    const prospect = await this.findProspect(id);
    if (!prospect.proposedCtAt && dto.action === 'confirm' && !dto.ctScheduledAt) {
      throw new BadRequestException('Informe data/hora do CT.');
    }
    const scheduled = dto.ctScheduledAt
      ? new Date(dto.ctScheduledAt)
      : prospect.proposedCtAt;
    if (!scheduled) {
      throw new BadRequestException('Data do CT não definida.');
    }
    return this.prisma.scoutingProspect.update({
      where: { id },
      data: {
        ctScheduledAt: scheduled,
        ctScheduleStatus: 'agendado',
        ctRoom: dto.ctRoom?.trim() || prospect.ctRoom,
        ctScheduleNotes: dto.notes?.trim() || prospect.ctScheduleNotes,
        supervisorCtConfirmedAt: new Date(),
        supervisorCtConfirmedBy: actorName,
      },
    });
  }

  async findManagerQueue(allowed: string[] | null, tenantId?: string) {
    const club = tenantId?.trim();
    if (club) this.tenantAccess.assertCanAccessTenant(allowed, club);
    const where: Prisma.ScoutingProspectWhereInput = {
      tryoutWorkflowStage: 'aguardando_gerencia',
      OR: [{ managerDecision: 'pendente' }, { managerDecision: null }],
    };
    if (club) where.tenantId = club;
    else if (allowed !== null) where.tenantId = { in: allowed };
    const rows = await this.prisma.scoutingProspect.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        scout: { select: { id: true, name: true, phone: true, email: true } },
      },
    });
    return rows.map((p) => enrichProspectDisplay(p));
  }

  async recordManagerDecision(
    id: string,
    dto: ManagerDecisionDto,
    actor: { name?: string; email?: string; role?: string },
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    const prospect = await this.findProspect(id, allowed);
    if (isProspectInTryoutWorkflow(prospect)) {
      return this.tryoutWorkflow.recordTryoutManagerDecision(
        id,
        dto,
        actor,
        allowed,
        actorUserId,
      );
    }
    this.assertGerenteDecisor(actor.role);
    if (dto.expectedUpdatedAt && Date.parse(dto.expectedUpdatedAt) !== prospect.updatedAt.getTime()) {
      throw new BadRequestException('A ficha foi alterada. Atualize antes de decidir.');
    }
    const decision = dto.decision as CaptacaoManagerDecision;
    if (!CAPTACAO_MANAGER_DECISIONS.includes(decision) || decision === 'pendente') {
      throw new BadRequestException('Decisão inválida.');
    }
    if (decision === 'aprovado' && !dto.presentationDate?.trim()) {
      throw new BadRequestException('Informe a data de apresentação para aprovar.');
    }
    const actorName = actor.name?.trim() || actor.email?.trim() || 'Gerente';
    const stage =
      decision === 'aprovado'
        ? 'prioridade'
        : decision === 'reprovado'
          ? 'recusado'
          : prospect.stage;

    return this.prisma.scoutingProspect.update({
      where: { id, tenantId: prospect.tenantId, updatedAt: prospect.updatedAt },
      data: {
        managerDecision: decision,
        managerDecisionAt: new Date(),
        managerDecisionBy: actorName,
        managerDecisionNotes: dto.notes?.trim() || null,
        presentationDate:
          decision === 'aprovado' ? dto.presentationDate!.trim() : prospect.presentationDate,
        stage,
      },
      include: {
        scout: { select: { id: true, name: true } },
      },
    });
  }
}

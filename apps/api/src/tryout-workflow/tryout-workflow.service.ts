import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../common/mail.service';
import { PhysioTryoutClearanceService } from '../fisioterapia/physio-tryout-clearance.service';
import { resolveCaptacaoManagerEmail } from '../captacao/captacao-notify.util';
import {
  TRYOUT_COACH_RATING_MIN,
  TRYOUT_COACH_RATING_MAX,
  TRYOUT_REFERRAL_SOURCES,
  TRYOUT_WORKFLOW_STAGES,
  type TryoutWorkflowStage,
  isProspectInTryoutWorkflow,
} from './tryout-workflow.constants';
import {
  addDays,
  computeEvaluationDurationDays,
  defaultTryoutPeriodEnd,
  inferTryoutWorkflowStage,
  parseRenewalHistory,
  resolveTryoutBlockReason,
  type TryoutRenewalHistoryEntry,
} from './tryout-workflow.util';
import { TenantAccessService } from '../auth/tenant-access.service';
import { S3Service } from '../s3/s3.service';
import { TryoutSupervisionValidateDto } from './dto/tryout-supervision.dto';
import { TryoutRenewPeriodDto, TryoutEarlyApprovalDto } from './dto/tryout-renewal.dto';
import { CreateTryoutCoachEvaluationDto } from './dto/tryout-coach-evaluation.dto';
import { UpdateTryoutRegistrationDto } from './dto/tryout-registration.dto';
import { TryoutArrivalDto } from './dto/tryout-arrival.dto';
import {
  TryoutActivateLegacyDto,
  TryoutDirectEntryDto,
  TryoutDuplicateSearchDto,
} from './dto/tryout-direct-entry.dto';
import { TryoutResponsibleCoachDto } from './dto/tryout-responsible-coach.dto';
import { TryoutWorkflowEventsService } from './tryout-workflow-events.service';
import { TryoutProspectDocumentsService } from './tryout-prospect-documents.service';
import {
  isLegacyTryoutReviewRecord,
  isTryoutAwaitingArrival,
} from './tryout-workflow.constants';
import {
  isActiveTechnicalStaff,
  isEligibleTryoutCoach,
} from './tryout-coach-eligibility.util';
import {
  classifyCoachTryoutTask,
  coachEvaluationPath,
  isOpenCoachTryoutTask,
  pendingAthleteCount,
  type CoachTryoutTaskStatus,
} from './tryout-coach-inbox.util';
import {
  DuplicateMatch,
  normalizeDocument,
  normalizePersonKey,
  normalizePhone,
  scoreDuplicateStrength,
} from './tryout-duplicate.util';
import { isDefinitivePhysioTryoutFailure } from '../fisioterapia/physio-periodic-protocols.util';
import {
  buildTryoutManagerDossierText,
  resolveTryoutFisiologiaEmail,
  resolveTryoutSupervisionEmail,
} from './tryout-workflow.notify.util';
import {
  parseEmailList,
  resolveHealthPerformanceRecipients,
} from '../saude/health-performance-notify.util';
import { ManagerDecisionDto } from '../captacao/dto/manager-decision.dto';
import {
  CAPTACAO_MANAGER_DECISIONS,
  type CaptacaoManagerDecision,
} from '../captacao/captacao.constants';

@Injectable()
export class TryoutWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly physioTryout: PhysioTryoutClearanceService,
    private readonly tenantAccess: TenantAccessService,
    private readonly workflowEvents: TryoutWorkflowEventsService,
    private readonly prospectDocuments: TryoutProspectDocumentsService,
    private readonly s3: S3Service,
  ) {}

  async getDocumentBuffer(storageKey: string): Promise<Buffer> {
    return this.s3.getObjectBuffer(storageKey);
  }

  /** Captação / encaminhamento — não inicia ciclo semanal nem ativa workflow até chegada. */
  async enterTryoutWorkflow(prospectId: string, referralSource?: string | null) {
    const prospect = await this.prisma.scoutingProspect.findUnique({ where: { id: prospectId } });
    if (!prospect) return;
    await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        stage:
          prospect.stage === 'identificado' || prospect.stage === 'em_observacao'
            ? 'tryout'
            : prospect.stage,
        flowPath: 'tryout',
        arrivalReferralSource:
          referralSource?.trim() ||
          prospect.arrivalReferralSource ||
          this.mapLegacySource(prospect.source),
      },
    });
  }

  private mapLegacySource(source?: string | null): string | null {
    if (!source) return null;
    if (source === 'indicacao') return 'indicacao_parceira';
    if (TRYOUT_REFERRAL_SOURCES.includes(source as (typeof TRYOUT_REFERRAL_SOURCES)[number])) {
      return source;
    }
    return 'captacao';
  }

  async setArrival(
    prospectId: string,
    dto: TryoutArrivalDto,
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    if (!TRYOUT_REFERRAL_SOURCES.includes(dto.arrivalReferralSource as (typeof TRYOUT_REFERRAL_SOURCES)[number])) {
      throw new BadRequestException('Origem de chegada inválida.');
    }
    const arrivalAt = this.parseDateInput(dto.arrivalAt, 'Data de chegada inválida.');
    const prevStage = prospect.tryoutWorkflowStage;
    const updated = await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        arrivalAt,
        tryoutWorkflowActivatedAt: prospect.tryoutWorkflowActivatedAt ?? arrivalAt,
        tryoutWorkflowStage: prospect.tryoutWorkflowStage ?? 'aguardando_supervisao',
        arrivalReferralSource: dto.arrivalReferralSource,
        sourceDetails: dto.sourceDetails?.trim() || prospect.sourceDetails,
        source: prospect.source ?? 'outro',
        ...(dto.targetCategory?.trim() && { targetCategory: dto.targetCategory.trim() }),
        stage: prospect.stage === 'identificado' ? 'tryout' : prospect.stage,
        flowPath: 'tryout',
      },
    });
    await this.workflowEvents.append({
      tenantId: prospect.tenantId,
      prospectId,
      eventType: 'arrival',
      previousStage: prevStage,
      newStage: updated.tryoutWorkflowStage,
      actorUserId,
      metadata: { arrivalAt: arrivalAt.toISOString(), source: dto.arrivalReferralSource },
    });
    return updated;
  }

  async validateSupervision(
    prospectId: string,
    dto: TryoutSupervisionValidateDto,
    actorName: string,
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    this.assertInTryout(prospect);
    if (!prospect.arrivalAt) {
      throw new BadRequestException('Registre a chegada antes de validar documentação.');
    }
    if (!prospect.name?.trim()) throw new BadRequestException('Nome obrigatório.');
    if (!prospect.birthDate?.trim()) throw new BadRequestException('Data de nascimento obrigatória.');
    if (!prospect.guardianName?.trim() || !prospect.guardianPhone?.trim()) {
      throw new BadRequestException('Responsável e celular são obrigatórios para validação.');
    }
    if (!prospect.targetCategory?.trim()) {
      throw new BadRequestException('Informe a categoria alvo.');
    }
    const docs = await this.prospectDocuments.getBlockingStatus(prospectId, prospect.birthDate);
    if (!docs.satisfied) {
      throw new BadRequestException(
        `Documentos obrigatórios pendentes: ${docs.missing.join(', ')}.`,
      );
    }

    const prevStage = prospect.tryoutWorkflowStage;
    const updated = await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        supervisionDocsValidatedAt: new Date(),
        supervisionDocsValidatedBy: actorName,
        supervisionDocsNotes: dto.notes?.trim() || null,
        tryoutWorkflowStage: 'aguardando_fisio',
      },
    });
    await this.workflowEvents.append({
      tenantId: prospect.tenantId,
      prospectId,
      eventType: 'documentation_validated',
      previousStage: prevStage,
      newStage: 'aguardando_fisio',
      actorUserId,
    });
    return updated;
  }

  async renewPeriod(_prospectId: string, _dto: TryoutRenewPeriodDto, _actorName: string) {
    throw new BadRequestException(
      'Renovação avulsa desativada. Use a avaliação semanal com decisão "Mais uma semana".',
    );
  }

  async earlyApproval(prospectId: string, dto: TryoutEarlyApprovalDto, actorName: string) {
    const prospect = await this.findProspectOrThrow(prospectId);
    this.assertInTryout(prospect);
    const now = new Date();
    const history = parseRenewalHistory(prospect.tryoutRenewalHistory);
    history.push({
      periodStart: (prospect.tryoutPeriodStartedAt ?? now).toISOString(),
      periodEnd: (prospect.tryoutPeriodEndsAt ?? now).toISOString(),
      renewedAt: now.toISOString(),
      renewedBy: actorName,
      earlyApproval: true,
      notes: dto.notes?.trim(),
    });

    return this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        tryoutEarlyApprovedAt: now,
        tryoutPeriodEndsAt: now,
        tryoutRenewalHistory: history as Prisma.InputJsonValue,
      },
    });
  }

  async afterPhysioClearance(prospectId: string, outcome: string) {
    const prospect = await this.findProspectOrThrow(prospectId);
    if (!isProspectInTryoutWorkflow(prospect)) return;

    const prevStage = prospect.tryoutWorkflowStage;
    if (isDefinitivePhysioTryoutFailure(outcome)) {
      await this.prisma.scoutingProspect.update({
        where: { id: prospectId },
        data: {
          tryoutWorkflowStage: 'reprovado',
          tryoutRejectedAt: new Date(),
          tryoutRejectedReason: 'Try-out encerrado — liberação fisioterapêutica não concedida.',
          stage: 'recusado',
        },
      });
      await this.expireTryoutNotices(prospectId);
      await this.workflowEvents.append({
        tenantId: prospect.tenantId,
        prospectId,
        eventType: 'physio_clearance',
        previousStage: prevStage,
        newStage: 'reprovado',
        metadata: { outcome, operationalOnly: true },
      });
      return;
    }

    if (outcome === 'nao_liberado_temporario') {
      await this.prisma.scoutingProspect.update({
        where: { id: prospectId },
        data: { tryoutWorkflowStage: 'aguardando_fisio' },
      });
      await this.workflowEvents.append({
        tenantId: prospect.tenantId,
        prospectId,
        eventType: 'physio_reassessment',
        previousStage: prevStage,
        newStage: 'aguardando_fisio',
        metadata: { outcome, operationalOnly: true },
      });
      return;
    }

    if (outcome === 'aprovado') {
      await this.prisma.scoutingProspect.update({
        where: { id: prospectId },
        data: { tryoutWorkflowStage: 'liberado_campo' },
      });
      await this.workflowEvents.append({
        tenantId: prospect.tenantId,
        prospectId,
        eventType: 'physio_clearance',
        previousStage: prevStage,
        newStage: 'liberado_campo',
        metadata: { outcome, operationalOnly: true },
      });
    }
  }

  async onCtScheduleChange(prospectId: string, status: string | undefined) {
    if (!status) return;
    const prospect = await this.findProspectOrThrow(prospectId);
    if (!isProspectInTryoutWorkflow(prospect)) return;

    if (status === 'em_avaliacao') {
      await this.prisma.scoutingProspect.update({
        where: { id: prospectId },
        data: { tryoutWorkflowStage: 'em_avaliacao_campo' },
      });
    } else if (status === 'concluido') {
      await this.prisma.scoutingProspect.update({
        where: { id: prospectId },
        data: { tryoutWorkflowStage: 'aguardando_treinador' },
      });
    }
  }

  async createCoachEvaluation(
    prospectId: string,
    dto: CreateTryoutCoachEvaluationDto,
    allowed: string[] | null,
    userId?: string,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    this.assertInTryout(prospect);
    if (!dto.descriptiveObservation?.trim()) {
      throw new BadRequestException('Observação descritiva é obrigatória.');
    }
    if (!dto.justification?.trim()) {
      throw new BadRequestException('Justificativa obrigatória para a decisão semanal.');
    }
    if (!dto.staffId?.trim()) {
      throw new BadRequestException('Informe o treinador responsável (staffId).');
    }
    const staffId = dto.staffId.trim();
    await this.assertValidCoachStaff(prospect.tenantId, staffId);

    const physio = await this.physioTryout.getOperationalStatusForProspect(prospectId);
    if (!physio.canStartFieldEvaluation) {
      throw new BadRequestException('Liberação fisioterapêutica aprovada é obrigatória.');
    }
    if (
      prospect.tryoutWorkflowStage !== 'em_avaliacao_campo' &&
      prospect.tryoutWorkflowStage !== 'aguardando_treinador'
    ) {
      throw new BadRequestException('Avaliação semanal só durante o período em campo.');
    }
    const cycleNumber = prospect.tryoutCycleNumber > 0 ? prospect.tryoutCycleNumber : 1;
    const existingCycle = await this.prisma.tryoutCoachEvaluation.findFirst({
      where: { prospectId, cycleNumber },
    });
    if (existingCycle) {
      throw new BadRequestException('Já existe avaliação registrada para esta semana.');
    }
    await this.assertAssignedCoachActor(prospect, staffId, userId);

    const cycleStartedAt = prospect.tryoutPeriodStartedAt ?? new Date();
    const cycleEndedAt = prospect.tryoutPeriodEndsAt ?? defaultTryoutPeriodEnd(cycleStartedAt);
    const prevStage = prospect.tryoutWorkflowStage;
    const staff = await this.prisma.technicalStaff.findFirst({
      where: { id: staffId, tenantId: prospect.tenantId },
      select: { name: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.tryoutCoachEvaluation.create({
        data: {
          tenantId: prospect.tenantId,
          prospectId,
          staffId,
          staffName: staff?.name ?? dto.staffName?.trim() ?? null,
          technicalRating: dto.technicalRating,
          physicalRating: dto.physicalRating,
          tacticalRating: dto.tacticalRating,
          cognitiveRating: dto.cognitiveRating,
          descriptiveObservation: dto.descriptiveObservation.trim(),
          outcome: dto.outcome,
          justification: dto.justification.trim(),
          cycleNumber,
          cycleStartedAt,
          cycleEndedAt,
          createdByUserId: userId ?? null,
        },
      });

      if (dto.outcome === 'reprovado') {
        await tx.scoutingProspect.update({
          where: { id: prospectId },
          data: {
            tryoutWorkflowStage: 'reprovado',
            tryoutRejectedAt: new Date(),
            tryoutRejectedBy: staff?.name ?? dto.staffName?.trim() ?? 'Treinador',
            tryoutRejectedReason: dto.justification.trim(),
            stage: 'recusado',
          },
        });
        await this.workflowEvents.append({
          tenantId: prospect.tenantId,
          prospectId,
          eventType: 'coach_rejection',
          previousStage: prevStage,
          newStage: 'reprovado',
          actorUserId: userId,
          staffId,
          metadata: { cycleNumber, operationalOnly: true },
          tx,
        });
        await this.expireTryoutNotices(prospectId);
        return row;
      }

      if (dto.outcome === 'mais_uma_semana') {
        const now = new Date();
        const nextCycle = cycleNumber + 1;
        const nextEnd = defaultTryoutPeriodEnd(now);
        await tx.scoutingProspect.update({
          where: { id: prospectId },
          data: {
            tryoutCycleNumber: nextCycle,
            tryoutPeriodStartedAt: now,
            tryoutPeriodEndsAt: nextEnd,
            tryoutRenewalCount: { increment: 1 },
            tryoutWorkflowStage: 'em_avaliacao_campo',
          },
        });
        await this.workflowEvents.append({
          tenantId: prospect.tenantId,
          prospectId,
          eventType: 'one_more_week',
          previousStage: prevStage,
          newStage: 'em_avaliacao_campo',
          actorUserId: userId,
          staffId,
          metadata: { cycleNumber, nextCycle, operationalOnly: true },
          tx,
        });
        return row;
      }

      await tx.scoutingProspect.update({
        where: { id: prospectId },
        data: {
          tryoutWorkflowStage: 'aguardando_gerencia',
          managerDecision: 'pendente',
          managerDecisionAt: null,
          managerDecisionBy: null,
          managerDecisionNotes: null,
        },
      });
      await this.workflowEvents.append({
        tenantId: prospect.tenantId,
        prospectId,
        eventType: 'coach_approval',
        previousStage: prevStage,
        newStage: 'aguardando_gerencia',
        actorUserId: userId,
        staffId,
        metadata: { cycleNumber, operationalOnly: true },
        tx,
      });

      const latestPhysio = await this.physioTryout.getLatestForProspect(prospectId);
      const { subject, text } = buildTryoutManagerDossierText({
        prospectId,
        tenantId: prospect.tenantId,
        name: prospect.name,
        targetCategory: prospect.targetCategory,
        arrivalReferralSource: prospect.arrivalReferralSource,
        sourceDetails: prospect.sourceDetails,
        physioOutcome: latestPhysio?.outcome ?? null,
        physioStaff: latestPhysio?.staffName ?? null,
        periodStart: cycleStartedAt.toISOString(),
        periodEnd: cycleEndedAt.toISOString(),
        renewalCount: prospect.tryoutRenewalCount,
        coachTechnical: dto.technicalRating,
        coachPhysical: dto.physicalRating,
        coachTactical: dto.tacticalRating,
        coachCognitive: dto.cognitiveRating,
        coachObservation: dto.descriptiveObservation.trim(),
        coachOutcome: dto.outcome,
      });
      const gerencia = resolveCaptacaoManagerEmail();
      await this.mail.sendMail({ to: gerencia, subject, text });
      await this.expireTryoutNotices(prospectId);
      await this.notifyClubManagers(prospect, userId);

      return row;
    });
  }

  async startFieldEvaluation(
    prospectId: string,
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    this.assertInTryout(prospect);
    if (!prospect.arrivalAt) {
      throw new BadRequestException('Registre a chegada antes de iniciar avaliação em campo.');
    }
    const docs = await this.prospectDocuments.getBlockingStatus(prospectId, prospect.birthDate);
    if (!docs.satisfied) {
      throw new BadRequestException('Documentos obrigatórios pendentes.');
    }
    if (!prospect.supervisionDocsValidatedAt) {
      throw new BadRequestException('Supervisão deve validar a documentação.');
    }
    await this.physioTryout.assertCanStartCtFieldEvaluation(prospectId);
    if (prospect.tryoutWorkflowStage === 'em_avaliacao_campo' && prospect.tryoutPeriodStartedAt) {
      throw new BadRequestException('Avaliação em campo já iniciada.');
    }

    const now = new Date();
    const end = defaultTryoutPeriodEnd(now);
    const prevStage = prospect.tryoutWorkflowStage;
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.scoutingProspect.update({
        where: { id: prospectId },
        data: {
          tryoutWorkflowStage: 'em_avaliacao_campo',
          tryoutCycleNumber: 1,
          tryoutPeriodStartedAt: now,
          tryoutPeriodEndsAt: end,
          ctScheduleStatus: 'em_avaliacao',
          ctEvaluationStartedAt: now,
        },
      });
      await this.workflowEvents.append({
        tenantId: prospect.tenantId,
        prospectId,
        eventType: 'field_evaluation_start',
        previousStage: prevStage,
        newStage: 'em_avaliacao_campo',
        actorUserId,
        metadata: { cycleNumber: 1, periodEnd: end.toISOString() },
        tx,
      });
      return row;
    });
    return updated;
  }

  async searchDuplicates(dto: TryoutDuplicateSearchDto, allowed: string[] | null) {
    this.tenantAccess.assertCanAccessTenant(allowed, dto.tenantId);
    return this.findDuplicateMatches(dto);
  }

  async createDirectEntry(
    dto: TryoutDirectEntryDto,
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    this.tenantAccess.assertCanAccessTenant(allowed, dto.tenantId);
    if (dto.reuseProspectId?.trim()) {
      const existing = await this.findProspectForAccess(dto.reuseProspectId.trim(), allowed);
      if (existing.tenantId !== dto.tenantId) {
        throw new BadRequestException('Prospect de outro clube.');
      }
      return this.setArrival(
        existing.id,
        {
          arrivalReferralSource: dto.arrivalReferralSource,
          arrivalAt: dto.arrivalAt,
          sourceDetails: dto.sourceDetails,
          targetCategory: dto.targetCategory,
        },
        allowed,
        actorUserId,
      );
    }

    const duplicates = await this.findDuplicateMatches({
      tenantId: dto.tenantId,
      documentNumber: dto.documentNumber,
      name: dto.name,
      birthDate: dto.birthDate,
      athletePhone: dto.athletePhone,
      athleteEmail: dto.athleteEmail,
      guardianPhone: dto.guardianPhone,
    });
    const strong = duplicates.filter((d) => scoreDuplicateStrength(d.reasons) === 'strong');
    if (strong.length > 0 && !dto.confirmNewDespiteDuplicates) {
      throw new BadRequestException({
        message:
          'Possível duplicidade encontrada — confirme reutilização ou criação excepcional.',
        duplicates: strong,
      });
    }

    const arrivalAt = this.parseDateInput(dto.arrivalAt, 'Data de chegada inválida.');
    const coachStaffId = await this.resolveDefaultCoachStaffId(dto.tenantId, dto.targetCategory, allowed);

    const created = await this.prisma.$transaction(async (tx) => {
      const prospect = await tx.scoutingProspect.create({
        data: {
          tenantId: dto.tenantId,
          name: dto.name.trim(),
          birthDate: dto.birthDate.trim(),
          nationality: dto.nationality?.trim() || null,
          position: dto.position?.trim() || null,
          secondaryPositions: dto.secondaryPositions?.length
            ? (dto.secondaryPositions as Prisma.InputJsonValue)
            : undefined,
          athletePhone: dto.athletePhone?.trim() || null,
          athleteEmail: dto.athleteEmail?.trim() || null,
          documentNumber:
            normalizeDocument(dto.documentNumber) ?? (dto.documentNumber?.trim() || null),
          guardianName: dto.guardianName?.trim() || null,
          guardianPhone: dto.guardianPhone?.trim() || null,
          guardianEmail: dto.guardianEmail?.trim() || null,
          targetCategory: dto.targetCategory.trim(),
          notes: dto.notes?.trim() || null,
          stage: 'tryout',
          flowPath: 'tryout',
          evaluationOutcome: 'para_teste',
          arrivalReferralSource: dto.arrivalReferralSource,
          sourceDetails: dto.sourceDetails?.trim() || null,
          source: 'outro',
          arrivalAt,
          tryoutWorkflowActivatedAt: arrivalAt,
          tryoutWorkflowStage: 'aguardando_supervisao',
          responsibleCoachStaffId: coachStaffId,
          duplicateCreationConfirmedAt: dto.confirmNewDespiteDuplicates ? new Date() : null,
        },
      });
      await this.workflowEvents.append({
        tenantId: dto.tenantId,
        prospectId: prospect.id,
        eventType: 'direct_creation',
        newStage: 'aguardando_supervisao',
        actorUserId,
        metadata: {
          source: dto.arrivalReferralSource,
          duplicateConfirmed: Boolean(dto.confirmNewDespiteDuplicates),
        },
        tx,
      });
      if (dto.confirmNewDespiteDuplicates && strong.length) {
        await this.workflowEvents.append({
          tenantId: dto.tenantId,
          prospectId: prospect.id,
          eventType: 'duplicate_decision',
          actorUserId,
          metadata: { decision: 'create_new', matches: strong.map((m) => m.id) },
          tx,
        });
      }
      return prospect;
    });

    return created;
  }

  async activateLegacyWorkflow(
    prospectId: string,
    dto: TryoutActivateLegacyDto,
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    if (!isLegacyTryoutReviewRecord(prospect)) {
      throw new BadRequestException('Registro não está na fila de revisão anterior.');
    }
    const arrivalAt = this.parseDateInput(dto.arrivalAt, 'Data de chegada inválida.');
    const arrivalReferralSource =
      this.mapLegacySource(dto.arrivalReferralSource) ?? 'captacao';
    if (
      !TRYOUT_REFERRAL_SOURCES.includes(
        arrivalReferralSource as (typeof TRYOUT_REFERRAL_SOURCES)[number],
      )
    ) {
      throw new BadRequestException('Origem de chegada inválida.');
    }
    const updated = await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        arrivalAt,
        tryoutWorkflowActivatedAt: arrivalAt,
        tryoutWorkflowStage: 'aguardando_supervisao',
        arrivalReferralSource,
        sourceDetails: dto.sourceDetails?.trim() || prospect.sourceDetails,
      },
    });
    await this.workflowEvents.append({
      tenantId: prospect.tenantId,
      prospectId,
      eventType: 'legacy_activation',
      newStage: 'aguardando_supervisao',
      actorUserId,
      metadata: { arrivalAt: arrivalAt.toISOString() },
    });
    return updated;
  }

  async setResponsibleCoach(
    prospectId: string,
    dto: TryoutResponsibleCoachDto,
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    this.assertInTryout(prospect);
    const nextStaffId = dto.staffId.trim();
    if (prospect.responsibleCoachStaffId === nextStaffId) {
      return prospect;
    }
    await this.assertValidCoachStaff(prospect.tenantId, nextStaffId);
    const staff = await this.prisma.technicalStaff.findFirst({
      where: { id: nextStaffId, tenantId: prospect.tenantId },
      select: { id: true, name: true, email: true },
    });
    const history = Array.isArray(prospect.responsibleCoachHistory)
      ? [...(prospect.responsibleCoachHistory as object[])]
      : [];
    history.push({
      at: new Date().toISOString(),
      fromStaffId: prospect.responsibleCoachStaffId,
      toStaffId: nextStaffId,
      actorUserId,
      reason: dto.reason?.trim() || null,
    });

    const updated = await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        responsibleCoachStaffId: nextStaffId,
        responsibleCoachHistory: history as Prisma.InputJsonValue,
      },
    });
    await this.workflowEvents.append({
      tenantId: prospect.tenantId,
      prospectId,
      eventType: 'coach_change',
      actorUserId,
      staffId: nextStaffId,
      metadata: { staffName: staff?.name, reason: dto.reason?.trim() || null },
    });
    await this.expireTryoutNotices(prospectId);
    await this.notifyAssignedCoach({
      tenantId: prospect.tenantId,
      prospectId,
      prospectName: prospect.name,
      staffEmail: staff?.email,
      actorRef: actorUserId,
    });
    return updated;
  }

  async recordTryoutManagerDecision(
    prospectId: string,
    dto: ManagerDecisionDto,
    actor: { name?: string; email?: string; role?: string },
    allowed: string[] | null,
    actorUserId?: string,
  ) {
    this.assertGerenteDecisor(actor.role);
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    if (prospect.tryoutWorkflowStage !== 'aguardando_gerencia') {
      throw new BadRequestException('Prospect não está aguardando decisão da gerência (Try Out).');
    }

    if (!dto.expectedUpdatedAt || Date.parse(dto.expectedUpdatedAt) !== prospect.updatedAt.getTime()) {
      throw new BadRequestException('A ficha foi alterada. Atualize antes de decidir.');
    }

    const decision = dto.decision as CaptacaoManagerDecision;
    if (!CAPTACAO_MANAGER_DECISIONS.includes(decision) || decision === 'pendente') {
      throw new BadRequestException('Decisão inválida.');
    }
    if (decision === 'reprovado' && !dto.notes?.trim()) {
      throw new BadRequestException('Justificativa obrigatória para não integrar o atleta ao grupo.');
    }

    const cycle = Math.max(1, prospect.tryoutCycleNumber);
    const weeks = await this.prisma.tryoutCoachEvaluation.findMany({
      where: { prospectId, tenantId: prospect.tenantId },
      orderBy: { cycleNumber: 'asc' },
    });
    const current = weeks.at(-1);
    if (
      !current || weeks.length !== cycle ||
      weeks.some((week) => week.evaluatedAt > current.evaluatedAt) ||
      weeks.some((week, index) =>
        week.cycleNumber !== index + 1 ||
        week.outcome !== (week.cycleNumber === cycle ? 'aprovado' : 'mais_uma_semana') ||
        !week.descriptiveObservation.trim() || !week.justification?.trim() ||
        [week.technicalRating, week.physicalRating, week.tacticalRating, week.cognitiveRating]
          .some((score) => !Number.isFinite(score) || score < TRYOUT_COACH_RATING_MIN || score > TRYOUT_COACH_RATING_MAX),
      )
    ) {
      throw new BadRequestException('É necessário histórico completo com aprovação do treinador na semana atual.');
    }

    const actorName = actor.name?.trim() || actor.email?.trim() || 'Gerente';
    const stage =
      decision === 'aprovado'
        ? 'prioridade'
        : decision === 'reprovado'
          ? 'recusado'
          : prospect.stage;

    const tryoutStage: TryoutWorkflowStage =
      decision === 'aprovado'
        ? 'aprovado_documentacao'
        : decision === 'reprovado'
          ? 'reprovado'
          : 'aguardando_gerencia';

    const updated = await this.prisma.scoutingProspect.update({
      where: {
        id: prospectId,
        tenantId: prospect.tenantId,
        tryoutWorkflowStage: 'aguardando_gerencia',
        updatedAt: prospect.updatedAt,
      },
      data: {
        managerDecision: decision,
        managerDecisionAt: new Date(),
        managerDecisionBy: actorName,
        managerDecisionNotes: dto.notes?.trim() || null,
        presentationDate:
          decision === 'aprovado' ? dto.presentationDate?.trim() || prospect.presentationDate : prospect.presentationDate,
        stage,
        tryoutWorkflowStage: tryoutStage,
        tryoutRejectedAt: decision === 'reprovado' ? new Date() : null,
        tryoutRejectedBy: decision === 'reprovado' ? actorName : null,
        tryoutRejectedReason:
          decision === 'reprovado' ? dto.notes?.trim() || 'Reprovado pela gerência.' : null,
        tryoutRegDocumentation: decision === 'aprovado' ? 'pendente' : prospect.tryoutRegDocumentation,
        tryoutRegCbf: decision === 'aprovado' ? 'pendente' : prospect.tryoutRegCbf,
        tryoutRegBid: decision === 'aprovado' ? 'pendente' : prospect.tryoutRegBid,
      },
    });
    await this.workflowEvents.append({
      tenantId: prospect.tenantId,
      prospectId,
      eventType: 'management_decision',
      previousStage: prospect.tryoutWorkflowStage,
      newStage: tryoutStage,
      actorUserId,
      metadata: { decision, operationalOnly: true, coachPreserved: true },
    });
    await this.expireTryoutNotices(prospectId);
    return updated;
  }

  async updateRegistration(
    prospectId: string,
    dto: UpdateTryoutRegistrationDto,
    allowed: string[] | null,
  ) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    if (prospect.tryoutWorkflowStage !== 'aprovado_documentacao') {
      throw new BadRequestException('Registro só após aprovação da gerência.');
    }

    const updated = await this.prisma.scoutingProspect.update({
      where: { id: prospectId },
      data: {
        ...(dto.tryoutRegDocumentation !== undefined && {
          tryoutRegDocumentation: dto.tryoutRegDocumentation,
        }),
        ...(dto.tryoutRegCbf !== undefined && { tryoutRegCbf: dto.tryoutRegCbf }),
        ...(dto.tryoutRegFederation !== undefined && {
          tryoutRegFederation: dto.tryoutRegFederation,
        }),
        ...(dto.tryoutRegBid !== undefined && { tryoutRegBid: dto.tryoutRegBid }),
        ...(dto.notes !== undefined && { supervisionDocsNotes: dto.notes?.trim() || null }),
      },
    });

    if (this.isRegistrationComplete(updated)) {
      return this.prisma.scoutingProspect.update({
        where: { id: prospectId },
        data: { tryoutWorkflowStage: 'concluido' },
      });
    }
    return updated;
  }

  isRegistrationComplete(prospect: {
    tryoutRegDocumentation?: string | null;
    tryoutRegCbf?: string | null;
    tryoutRegFederation?: string | null;
    tryoutRegBid?: string | null;
  }): boolean {
    const doc = prospect.tryoutRegDocumentation === 'concluido';
    const cbf = prospect.tryoutRegCbf === 'concluido';
    const bid = prospect.tryoutRegBid === 'concluido';
    const fed =
      prospect.tryoutRegFederation === 'concluido' || prospect.tryoutRegFederation === 'na';
    return doc && cbf && bid && fed;
  }

  assertCanPromoteToSquad(prospect: {
    tryoutWorkflowStage?: string | null;
    tryoutRegDocumentation?: string | null;
    tryoutRegCbf?: string | null;
    tryoutRegFederation?: string | null;
    tryoutRegBid?: string | null;
    managerDecision?: string | null;
  }) {
    if (prospect.managerDecision !== 'aprovado') {
      throw new BadRequestException('Gerência deve aprovar o Try Out antes do cadastro no elenco.');
    }
    if (!this.isRegistrationComplete(prospect)) {
      throw new BadRequestException(
        'Conclua documentação, CBF, federação (se aplicável) e BID antes de integrar ao elenco.',
      );
    }
    if (
      prospect.tryoutWorkflowStage !== 'concluido' &&
      prospect.tryoutWorkflowStage !== 'aprovado_documentacao'
    ) {
      throw new BadRequestException('Try Out ainda não liberado para elenco.');
    }
  }

  async enrichProspectTryout<T extends { id: string; tenantId: string }>(row: T) {
    const [physio, coach] = await Promise.all([
      this.physioTryout.getOperationalStatusForProspect(row.id),
      this.getLatestCoachEvaluation(row.id, row.tenantId),
    ]);
    const prospect = row as T & {
      tryoutWorkflowStage?: string | null;
      supervisionDocsValidatedAt?: Date | null;
      tryoutPeriodStartedAt?: Date | null;
      tryoutPeriodEndsAt?: Date | null;
      tryoutRenewalCount?: number;
      tryoutCycleNumber?: number;
      managerDecision?: string | null;
      ctScheduleStatus?: string | null;
      birthDate?: string | null;
      arrivalAt?: Date | null;
      flowPath?: string | null;
      tryoutWorkflowActivatedAt?: Date | null;
    };
    const stage =
      inferTryoutWorkflowStage(prospect) ?? prospect.tryoutWorkflowStage ?? null;
    const blockReason = resolveTryoutBlockReason({
      prospect,
      physioStatus: physio.status,
      coachOutcome: coach?.outcome ?? null,
      managerDecision: prospect.managerDecision ?? null,
    });
    const durationDays = computeEvaluationDurationDays(
      prospect.tryoutPeriodStartedAt,
      prospect.tryoutPeriodEndsAt,
    );
    const docs = await this.prospectDocuments.getBlockingStatus(row.id, prospect.birthDate);
    const progressBanner = this.resolveProgressBanner({
      prospect,
      physioStatus: physio.status,
      docsSatisfied: docs.satisfied,
      stage: stage ?? null,
    });
    return {
      ...row,
      tryoutEffectiveStage: stage,
      physioClearanceStatus: physio.status,
      canStartCtFieldEvaluation: physio.canStartFieldEvaluation,
      physioReassessmentPending: physio.reassessmentPending,
      latestCoachEvaluation: coach,
      tryoutBlockReason: blockReason ?? progressBanner,
      tryoutProgressBanner: progressBanner,
      tryoutEvaluationDurationDays: durationDays,
      tryoutCycleNumber: prospect.tryoutCycleNumber ?? 0,
      arrivalAt: prospect.arrivalAt,
      isLegacyReview: isLegacyTryoutReviewRecord(prospect),
      awaitingArrival: isTryoutAwaitingArrival(prospect),
      documentsBlockingMissing: docs.missing,
    };
  }

  async getHub(tenantId: string, allowed: string[] | null, stageFilter?: string) {
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const where: Prisma.ScoutingProspectWhereInput = {
      tenantId,
      stage: { notIn: ['arquivado'] },
      OR: [
        { tryoutWorkflowStage: { not: null } },
        { tryoutWorkflowActivatedAt: { not: null } },
        { flowPath: 'tryout' },
        { evaluationOutcome: 'para_teste' },
      ],
    };
    if (stageFilter?.trim() && TRYOUT_WORKFLOW_STAGES.includes(stageFilter as TryoutWorkflowStage)) {
      where.tryoutWorkflowStage = stageFilter.trim();
    }

    const rows = await this.prisma.scoutingProspect.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 300,
      include: {
        scout: { select: { id: true, name: true } },
      },
    });

    const legacyReview: typeof rows = [];
    const awaitingArrival: typeof rows = [];
    const activeRows: typeof rows = [];
    for (const p of rows) {
      if (isLegacyTryoutReviewRecord(p)) {
        legacyReview.push(p);
        continue;
      }
      if (isTryoutAwaitingArrival(p)) {
        awaitingArrival.push(p);
        continue;
      }
      activeRows.push(p);
    }

    const enriched = await Promise.all(activeRows.map((p) => this.enrichProspectTryout(p)));
    const legacyEnriched = await Promise.all(legacyReview.map((p) => this.enrichProspectTryout(p)));
    const awaitingEnriched = await Promise.all(awaitingArrival.map((p) => this.enrichProspectTryout(p)));
    const byStage: Record<string, number> = {};
    for (const s of TRYOUT_WORKFLOW_STAGES) byStage[s] = 0;
    for (const p of enriched) {
      const key = p.tryoutEffectiveStage ?? 'aguardando_supervisao';
      byStage[key] = (byStage[key] ?? 0) + 1;
    }
    return {
      items: enriched,
      legacyReview: legacyEnriched,
      awaitingArrival: awaitingEnriched,
      byStage,
      total: enriched.length,
    };
  }

  async getReporting(
    tenantId: string,
    allowed: string[] | null,
    filters: {
      from?: string;
      to?: string;
      targetCategory?: string;
      referralSource?: string;
      stage?: string;
    },
  ) {
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const where: Prisma.ScoutingProspectWhereInput = {
      tenantId,
      tryoutPeriodStartedAt: { not: null },
    };
    if (filters.from?.trim()) {
      where.tryoutPeriodStartedAt = {
        ...(where.tryoutPeriodStartedAt as object),
        gte: new Date(filters.from),
      };
    }
    if (filters.to?.trim()) {
      where.tryoutPeriodStartedAt = {
        ...(where.tryoutPeriodStartedAt as object),
        lte: new Date(filters.to),
      };
    }
    if (filters.targetCategory?.trim()) {
      where.targetCategory = filters.targetCategory.trim();
    }
    if (filters.referralSource?.trim()) {
      where.arrivalReferralSource = filters.referralSource.trim();
    }
    if (filters.stage?.trim()) {
      where.tryoutWorkflowStage = filters.stage.trim();
    }

    const rows = await this.prisma.scoutingProspect.findMany({
      where,
      select: {
        id: true,
        tryoutWorkflowStage: true,
        tryoutPeriodStartedAt: true,
        tryoutPeriodEndsAt: true,
        tryoutRenewalCount: true,
        tryoutRejectedAt: true,
        managerDecision: true,
        stage: true,
        arrivalReferralSource: true,
        targetCategory: true,
      },
    });

    let approved = 0;
    let rejected = 0;
    let underEvaluation = 0;
    let totalDuration = 0;
    let durationCount = 0;
    let totalRenewals = 0;
    const bySource: Record<string, number> = {};
    const byStage: Record<string, number> = {};

    for (const r of rows) {
      const src = r.arrivalReferralSource ?? 'outro';
      bySource[src] = (bySource[src] ?? 0) + 1;
      const st = r.tryoutWorkflowStage ?? 'aguardando_supervisao';
      byStage[st] = (byStage[st] ?? 0) + 1;
      if (r.managerDecision === 'aprovado' || r.tryoutWorkflowStage === 'concluido') approved++;
      if (r.tryoutWorkflowStage === 'reprovado' || r.stage === 'recusado') rejected++;
      if (
        st !== 'reprovado' &&
        st !== 'concluido' &&
        r.managerDecision !== 'reprovado'
      ) {
        underEvaluation++;
      }
      totalRenewals += r.tryoutRenewalCount ?? 0;
      const d = computeEvaluationDurationDays(r.tryoutPeriodStartedAt, r.tryoutPeriodEndsAt);
      if (d != null) {
        totalDuration += d;
        durationCount++;
      }
    }

    return {
      total: rows.length,
      approved,
      rejected,
      underEvaluation,
      averageEvaluationDurationDays:
        durationCount > 0 ? Math.round((totalDuration / durationCount) * 10) / 10 : null,
      totalWeeklyRenewals: totalRenewals,
      byReferralSource: bySource,
      byWorkflowStage: byStage,
    };
  }

  async listCoachesForTryout(tenantId: string, allowed: string[] | null, category?: string) {
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const cat = category?.trim().toLowerCase() || null;
    const now = new Date();
    const rows = await this.prisma.technicalStaff.findMany({
      where: { tenantId },
      select: {
        id: true,
        name: true,
        role: true,
        categories: true,
        contractEnd: true,
        jobRole: { select: { name: true, code: true } },
      },
      orderBy: { name: 'asc' },
      take: 400,
    });
    return rows
      .filter(
        (r) =>
          isActiveTechnicalStaff(r.contractEnd, now) &&
          isEligibleTryoutCoach({
            role: r.role,
            jobRoleName: r.jobRole?.name,
            jobRoleCode: r.jobRole?.code,
          }),
      )
      .map((r) => {
        const categories = Array.isArray(r.categories) ? (r.categories as string[]) : [];
        const matchesCategory =
          !cat ||
          categories.length === 0 ||
          categories.some((c) => String(c).toLowerCase() === cat);
        return {
          id: r.id,
          name: r.name,
          role: r.role,
          categories,
          matchesCategory,
        };
      })
      .sort((a, b) => {
        if (a.matchesCategory !== b.matchesCategory) return a.matchesCategory ? -1 : 1;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
  }

  async getDossier(prospectId: string, allowed: string[] | null, actorRef?: string) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    const [physioOp, coach, documents, events, weeklyEvaluations, documentBlocking] =
      await Promise.all([
      this.physioTryout.getOperationalStatusForProspect(prospectId),
      this.getLatestCoachEvaluation(prospectId, prospect.tenantId),
      this.prospectDocuments.listActive(prospectId),
      this.workflowEvents.listForProspect(prospectId, 50),
      this.prisma.tryoutCoachEvaluation.findMany({
        where: { prospectId, tenantId: prospect.tenantId },
        orderBy: { cycleNumber: 'asc' },
      }),
      this.prospectDocuments.getBlockingStatus(prospectId, prospect.birthDate),
    ]);
    return {
      prospect,
      physioOperational: physioOp,
      coachEvaluation: coach,
      weeklyEvaluations,
      documents: documents.map((d) => this.prospectDocuments.toPublicRow(d)),
      documentBlocking,
      workflowEvents: events,
      renewalHistory: parseRenewalHistory(prospect.tryoutRenewalHistory),
      access: actorRef ? await this.buildDossierAccess(prospect, actorRef) : undefined,
    };
  }

  async notifyFisiologiaOnPhysioComplete(
    prospectName: string,
    outcome: string,
    targetCategory?: string | null,
    tenantId?: string | null,
  ) {
    const manager = resolveCaptacaoManagerEmail();
    let emails: string[] = [];
    if (tenantId) {
      const [technicalStaff, medicalStaff] = await Promise.all([
        this.prisma.technicalStaff.findMany({
          where: { tenantId },
          select: { role: true, email: true, categories: true, contractEnd: true },
        }),
        this.prisma.medicalStaff.findMany({
          where: { tenantId },
          select: { role: true, email: true },
        }),
      ]);
      emails = resolveHealthPerformanceRecipients({
        technicalStaff,
        medicalStaff,
        category: targetCategory,
        configuredEmails: parseEmailList(resolveTryoutFisiologiaEmail()),
        managerEmail: manager,
      }).emails;
    } else {
      const configured = resolveTryoutFisiologiaEmail();
      if (configured && configured.toLowerCase() !== manager.toLowerCase()) emails = [configured];
    }
    if (!emails.length) {
      return { sent: false, error: 'Fisiologista responsável não configurado.' };
    }
    const subject = `Try Out — liberação fisio ${outcome}: ${prospectName}`;
    const text = [
      'Liberação fisioterapêutica de Try Out registrada.',
      '',
      `Atleta: ${prospectName}`,
      targetCategory ? `Categoria: ${targetCategory}` : null,
      `Resultado: ${outcome}`,
      '',
      'Boston City Group — Fisiologia / Preparador',
    ]
      .filter(Boolean)
      .join('\n');
    let sent = false;
    let error: string | undefined;
    for (const to of emails) {
      const result = await this.mail.sendMail({ to, subject, text });
      sent = sent || result.sent;
      if (!result.sent && result.error) error = result.error;
    }
    return { sent, error };
  }

  resolveSupervisionEmail() {
    return resolveTryoutSupervisionEmail();
  }

  private async getLatestCoachEvaluation(prospectId: string, tenantId: string) {
    return this.prisma.tryoutCoachEvaluation.findFirst({
      where: { prospectId, tenantId },
      orderBy: [{ evaluatedAt: 'desc' }, { cycleNumber: 'desc' }],
    });
  }

  private assertInTryout(prospect: { tryoutWorkflowStage?: string | null; stage?: string; evaluationOutcome?: string | null }) {
    if (!isProspectInTryoutWorkflow(prospect)) {
      throw new BadRequestException('Prospect não está no fluxo de Try Out.');
    }
  }

  private async findProspectOrThrow(id: string) {
    const p = await this.prisma.scoutingProspect.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('Prospect não encontrado.');
    return p;
  }

  private async findProspectForAccess(id: string, allowed: string[] | null) {
    const p = await this.findProspectOrThrow(id);
    this.tenantAccess.assertCanAccessTenant(allowed, p.tenantId);
    return p;
  }

  private parseDateInput(raw: string, message: string): Date {
    const d = new Date(raw.length <= 10 ? `${raw.trim()}T12:00:00` : raw.trim());
    if (Number.isNaN(d.getTime())) throw new BadRequestException(message);
    return d;
  }

  private async assertValidCoachStaff(tenantId: string, staffId: string) {
    const staff = await this.prisma.technicalStaff.findFirst({
      where: { id: staffId, tenantId },
      select: {
        id: true,
        role: true,
        contractEnd: true,
        jobRole: { select: { name: true, code: true } },
      },
    });
    if (!staff) throw new BadRequestException('Treinador/comissão não encontrado neste clube.');
    if (!isActiveTechnicalStaff(staff.contractEnd)) {
      throw new BadRequestException('Treinador com contrato encerrado não pode ser atribuído.');
    }
    if (
      !isEligibleTryoutCoach({
        role: staff.role,
        jobRoleName: staff.jobRole?.name,
        jobRoleCode: staff.jobRole?.code,
      })
    ) {
      throw new BadRequestException('Staff informado não possui função de treinador técnico.');
    }
  }

  private async resolveDefaultCoachStaffId(
    tenantId: string,
    category: string,
    allowed: string[] | null,
  ) {
    const coaches = await this.listCoachesForTryout(tenantId, allowed, category);
    const cat = category.trim().toLowerCase();
    const match = coaches.find((c) => {
      if (!c.categories.length) return false;
      return c.categories.some((x) => x.toLowerCase() === cat);
    });
    return match?.id ?? null;
  }

  private async findDuplicateMatches(input: TryoutDuplicateSearchDto): Promise<DuplicateMatch[]> {
    const matches = new Map<string, DuplicateMatch>();
    const add = (key: string, entry: DuplicateMatch) => {
      const prev = matches.get(key);
      if (!prev) {
        matches.set(key, entry);
        return;
      }
      prev.reasons = [...new Set([...prev.reasons, ...entry.reasons])];
    };

    if (input.prospectId?.trim()) {
      const p = await this.prisma.scoutingProspect.findFirst({
        where: { id: input.prospectId.trim(), tenantId: input.tenantId },
      });
      if (p) {
        add(`prospect:${p.id}`, {
          kind: 'prospect',
          id: p.id,
          name: p.name,
          reasons: ['prospect_id'],
          birthDate: p.birthDate,
          targetCategory: p.targetCategory,
        });
      }
    }

    const doc = normalizeDocument(input.documentNumber);
    if (doc) {
      const prospects = await this.prisma.scoutingProspect.findMany({
        where: { tenantId: input.tenantId, documentNumber: doc },
        take: 10,
      });
      for (const p of prospects) {
        add(`prospect:${p.id}`, {
          kind: 'prospect',
          id: p.id,
          name: p.name,
          reasons: ['document'],
          birthDate: p.birthDate,
          targetCategory: p.targetCategory,
        });
      }
    }

    const nameKey = input.name?.trim() ? normalizePersonKey(input.name) : null;
    const birth = input.birthDate?.trim() || null;
    if (nameKey && birth) {
      const prospects = await this.prisma.scoutingProspect.findMany({
        where: { tenantId: input.tenantId, birthDate: birth },
        take: 40,
      });
      for (const p of prospects) {
        if (normalizePersonKey(p.name) === nameKey) {
          add(`prospect:${p.id}`, {
            kind: 'prospect',
            id: p.id,
            name: p.name,
            reasons: ['name_birth'],
            birthDate: p.birthDate,
            targetCategory: p.targetCategory,
          });
        }
      }
    }

    const phone = normalizePhone(input.athletePhone) ?? normalizePhone(input.guardianPhone);
    if (phone) {
      const prospects = await this.prisma.scoutingProspect.findMany({
        where: {
          tenantId: input.tenantId,
          OR: [{ athletePhone: { contains: phone.slice(-8) } }, { guardianPhone: { contains: phone.slice(-8) } }],
        },
        take: 20,
      });
      for (const p of prospects) {
        add(`prospect:${p.id}`, {
          kind: 'prospect',
          id: p.id,
          name: p.name,
          reasons: ['phone'],
          birthDate: p.birthDate,
          targetCategory: p.targetCategory,
        });
      }
    }

    if (input.athleteEmail?.trim()) {
      const email = input.athleteEmail.trim().toLowerCase();
      const prospects = await this.prisma.scoutingProspect.findMany({
        where: { tenantId: input.tenantId, athleteEmail: { equals: email, mode: 'insensitive' } },
        take: 10,
      });
      for (const p of prospects) {
        add(`prospect:${p.id}`, {
          kind: 'prospect',
          id: p.id,
          name: p.name,
          reasons: ['email'],
          birthDate: p.birthDate,
          targetCategory: p.targetCategory,
        });
      }
    }

    return [...matches.values()];
  }

  private resolveProgressBanner(input: {
    prospect: {
      arrivalAt?: Date | null;
      supervisionDocsValidatedAt?: Date | null;
      tryoutWorkflowStage?: string | null;
      tryoutCycleNumber?: number;
    };
    physioStatus: string;
    docsSatisfied: boolean;
    stage: string | null;
  }): string | null {
    if (!input.prospect.arrivalAt) return 'Aguardando registro de chegada.';
    if (!input.docsSatisfied) return 'Aguardando documentos.';
    if (!input.prospect.supervisionDocsValidatedAt) return 'Aguardando validação da supervisão.';
    if (input.physioStatus === 'pendente') return 'Aguardando liberação da fisioterapia.';
    if (input.physioStatus === 'temporario_nao_liberado') {
      return 'Não liberado — aguardando reavaliação.';
    }
    if (input.stage === 'liberado_campo') return 'Liberado — iniciar avaliação em campo.';
    if (input.stage === 'em_avaliacao_campo') {
      const n = input.prospect.tryoutCycleNumber ?? 1;
      return `Em avaliação — semana ${n}`;
    }
    if (input.stage === 'aguardando_treinador') return 'Avaliação do treinador pendente.';
    if (input.stage === 'aguardando_gerencia') return 'Aguardando decisão do gerente.';
    return null;
  }

  async listCoachInbox(
    actorRef: string | undefined,
    allowed: string[] | null,
    tenantId?: string,
    status?: string,
  ) {
    const empty = {
      eligible: true,
      unresolved: null as string | null,
      pendingAthleteCount: 0,
      pendingTaskCount: 0,
      count: 0,
      items: [] as const,
    };
    const user = await this.resolveActorUser(actorRef);
    if (!user?.email) {
      return {
        ...empty,
        unresolved: 'Seu usuário não tem e-mail para vincular à comissão técnica.',
      };
    }
    if (tenantId) this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const staffRows = await this.prisma.technicalStaff.findMany({
      where: {
        email: { equals: user.email, mode: 'insensitive' },
        ...(allowed ? { tenantId: { in: allowed } } : {}),
      },
      select: { id: true, email: true },
    });
    const staffIds = staffRows.map((row) => row.id);
    if (!staffIds.length) {
      return {
        ...empty,
        unresolved: 'Nenhum cadastro da comissão técnica usa o e-mail desta conta.',
      };
    }
    const rows = await this.prisma.scoutingProspect.findMany({
      where: {
        responsibleCoachStaffId: { in: staffIds },
        tryoutWorkflowStage: { not: null },
        ...(tenantId ? { tenantId } : allowed ? { tenantId: { in: allowed } } : {}),
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        targetCategory: true,
        position: true,
        tryoutCycleNumber: true,
        tryoutWorkflowStage: true,
        responsibleCoachHistory: true,
        player: { select: { photoUrl: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    const evaluations = rows.length
      ? await this.prisma.tryoutCoachEvaluation.findMany({
          where: { prospectId: { in: rows.map((row) => row.id) } },
          select: { prospectId: true, cycleNumber: true, outcome: true },
        })
      : [];
    const byProspect = new Map<string, Array<{ cycleNumber: number; outcome: string }>>();
    for (const evaluation of evaluations) {
      const list = byProspect.get(evaluation.prospectId) ?? [];
      list.push(evaluation);
      byProspect.set(evaluation.prospectId, list);
    }
    const eligible = rows.flatMap((row) => {
      const taskStatus = classifyCoachTryoutTask({
        stage: row.tryoutWorkflowStage,
        cycleNumber: row.tryoutCycleNumber,
        evaluations: byProspect.get(row.id) ?? [],
      });
      if (!taskStatus) return [];
      return [
        {
          prospectId: row.id,
          tenantId: row.tenantId,
          athleteName: row.name,
          photoUrl: row.player?.photoUrl ?? null,
          category: row.targetCategory,
          position: row.position,
          week: row.tryoutCycleNumber > 0 ? row.tryoutCycleNumber : 1,
          assignedAt: this.lastAssignmentAt(row.responsibleCoachHistory),
          status: taskStatus,
          statusLabel: this.coachTaskLabel(taskStatus),
          href: coachEvaluationPath(row.id),
        },
      ];
    });
    const openItems = eligible.filter((item) => isOpenCoachTryoutTask(item.status));
    const athletes = pendingAthleteCount(eligible);
    const items =
      status && status !== 'all' ? eligible.filter((item) => item.status === status) : eligible;
    return {
      eligible: true,
      unresolved: null,
      pendingAthleteCount: athletes,
      pendingTaskCount: openItems.length,
      count: athletes,
      items,
    };
  }

  async getCoachAssignment(prospectId: string, actorRef: string | undefined, allowed: string[] | null) {
    const prospect = await this.findProspectForAccess(prospectId, allowed);
    const user = await this.resolveActorUser(actorRef);
    if (!user?.email || !prospect.responsibleCoachStaffId) {
      throw new ForbiddenException('Esta avaliação não está atribuída a você.');
    }
    const staff = await this.prisma.technicalStaff.findFirst({
      where: {
        id: prospect.responsibleCoachStaffId,
        tenantId: prospect.tenantId,
        email: { equals: user.email, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (!staff) {
      throw new ForbiddenException('Esta avaliação não está atribuída a você.');
    }
    const evaluations = await this.prisma.tryoutCoachEvaluation.findMany({
      where: { prospectId },
      select: { prospectId: true, cycleNumber: true, outcome: true },
    });
    const taskStatus = classifyCoachTryoutTask({
      stage: prospect.tryoutWorkflowStage,
      cycleNumber: prospect.tryoutCycleNumber,
      evaluations,
    });
    if (!taskStatus) {
      throw new ForbiddenException('Esta avaliação não está atribuída a você.');
    }
    return {
      prospectId: prospect.id,
      tenantId: prospect.tenantId,
      athleteName: prospect.name,
      photoUrl: null,
      category: prospect.targetCategory,
      position: prospect.position,
      week: prospect.tryoutCycleNumber > 0 ? prospect.tryoutCycleNumber : 1,
      assignedAt: this.lastAssignmentAt(prospect.responsibleCoachHistory),
      status: taskStatus,
      statusLabel: this.coachTaskLabel(taskStatus),
      href: coachEvaluationPath(prospect.id),
    };
  }

  async listManagerInbox(actor: { role?: string }, allowed: string[] | null, tenantId?: string) {
    const role = actor.role?.trim().toLowerCase() ?? '';
    if (role !== 'gerente' && role !== 'gestor' && role !== 'super_admin') {
      return { count: 0, items: [] as const };
    }
    if (tenantId) this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const rows = await this.prisma.scoutingProspect.findMany({
      where: {
        tryoutWorkflowStage: 'aguardando_gerencia',
        OR: [{ managerDecision: 'pendente' }, { managerDecision: null }],
        ...(tenantId ? { tenantId } : allowed ? { tenantId: { in: allowed } } : {}),
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        targetCategory: true,
        position: true,
        responsibleCoachStaffId: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    const items: Array<{
      prospectId: string;
      tenantId: string;
      athleteName: string;
      category: string | null;
      position: string | null;
      week: number | null;
      assignedAt: string | null;
      statusLabel: string;
      coachName: string | null;
      recommendation: string | null;
      summary: string | null;
      completedAt: string;
      href: string;
    }> = [];
    for (const row of rows) {
      const coach = await this.getLatestCoachEvaluation(row.id, row.tenantId);
      const staff = row.responsibleCoachStaffId
        ? await this.prisma.technicalStaff.findFirst({
            where: { id: row.responsibleCoachStaffId, tenantId: row.tenantId },
            select: { name: true },
          })
        : null;
      items.push({
        prospectId: row.id,
        tenantId: row.tenantId,
        athleteName: row.name,
        category: row.targetCategory,
        position: row.position,
        week: coach?.cycleNumber ?? null,
        assignedAt: null,
        statusLabel: 'Aguardando decisão do gerente',
        coachName: staff?.name ?? coach?.staffName ?? null,
        recommendation: coach?.outcome === 'aprovado' ? 'Aprovado' : coach?.outcome ?? null,
        summary: coach?.descriptiveObservation ?? null,
        completedAt: coach?.evaluatedAt?.toISOString() ?? row.updatedAt.toISOString(),
        href: `/dashboard/futebol/captacao/prospects/${row.id}?tenantId=${row.tenantId}`,
      });
    }
    return { count: items.length, items };
  }

  private async buildDossierAccess(
    prospect: {
      id: string;
      tenantId: string;
      tryoutWorkflowStage?: string | null;
      responsibleCoachStaffId?: string | null;
    },
    actorRef: string,
  ) {
    const user = await this.resolveActorUser(actorRef);
    const managers = await this.resolveClubManagers(prospect.tenantId);
    let canEvaluate = user?.role === 'super_admin';
    if (!canEvaluate && user?.email && prospect.responsibleCoachStaffId) {
      const staff = await this.prisma.technicalStaff.findFirst({
        where: {
          id: prospect.responsibleCoachStaffId,
          tenantId: prospect.tenantId,
          email: { equals: user.email, mode: 'insensitive' },
        },
        select: { id: true },
      });
      canEvaluate = Boolean(staff);
    }
    return {
      canEvaluate,
      canDecide: user?.role === 'super_admin' || user?.role === 'gerente' || user?.role === 'gestor',
      managerResolved: managers.length > 0,
      managerPendingIssue:
        prospect.tryoutWorkflowStage === 'aguardando_gerencia' && managers.length === 0
          ? 'Nenhum gerente de futebol está vinculado a este clube. A decisão fica pendente até o vínculo.'
          : null,
    };
  }

  private async assertAssignedCoachActor(
    prospect: { tenantId: string; responsibleCoachStaffId?: string | null },
    staffId: string,
    actorRef?: string,
  ) {
    if (!prospect.responsibleCoachStaffId) {
      throw new BadRequestException('Atribua o treinador responsável antes de registrar a avaliação.');
    }
    if (prospect.responsibleCoachStaffId !== staffId) {
      throw new ForbiddenException('A avaliação é exclusiva do treinador responsável atribuído.');
    }
    const user = await this.resolveActorUser(actorRef);
    if (user?.role === 'super_admin') return;
    if (!user?.email) {
      throw new ForbiddenException('Somente o treinador responsável pode registrar esta avaliação.');
    }
    const staff = await this.prisma.technicalStaff.findFirst({
      where: {
        id: staffId,
        tenantId: prospect.tenantId,
        email: { equals: user.email, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (!staff) {
      throw new ForbiddenException('Somente o treinador responsável pode registrar esta avaliação.');
    }
  }

  private async resolveActorUser(actorRef?: string) {
    if (!actorRef?.trim()) return null;
    return this.prisma.user.findFirst({
      where: { OR: [{ id: actorRef }, { cognitoSub: actorRef }] },
      select: { id: true, email: true, role: true, name: true },
    });
  }

  private async resolveClubManagers(tenantId: string) {
    return this.prisma.user.findMany({
      where: {
        blocked: false,
        role: { in: ['gerente', 'gestor'] },
        userTenants: { some: { tenantId } },
      },
      select: { id: true, role: true },
    });
  }

  private tryoutNoticeMarker(prospectId: string) {
    return `Tryout ${prospectId}`;
  }

  private async expireTryoutNotices(prospectId: string) {
    const marker = this.tryoutNoticeMarker(prospectId);
    await this.prisma.platformAnnouncement.updateMany({
      where: {
        message: { contains: marker },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
  }

  private async notifyAssignedCoach(input: {
    tenantId: string;
    prospectId: string;
    prospectName: string;
    staffEmail?: string | null;
    actorRef?: string;
  }) {
    if (!input.staffEmail?.trim()) return;
    const coachUser = await this.prisma.user.findFirst({
      where: { email: { equals: input.staffEmail.trim(), mode: 'insensitive' }, blocked: false },
      select: { id: true },
    });
    if (!coachUser) return;
    const actor = await this.resolveActorUser(input.actorRef);
    const createdBy = actor?.id ?? (await this.fallbackAnnouncementAuthor());
    if (!createdBy) return;
    const marker = this.tryoutNoticeMarker(input.prospectId);
    const title = 'Nova avaliação de Tryout';
    const existing = await this.prisma.platformAnnouncement.findFirst({
      where: { targetUserId: coachUser.id, title, message: { contains: marker }, expiresAt: null },
    });
    if (existing) return;
    await this.prisma.platformAnnouncement.create({
      data: {
        title,
        message: [
          'Você possui uma avaliação de atleta pendente. Acesse o Tryout para finalizar sua avaliação.',
          `Atleta: ${input.prospectName}.`,
          marker,
        ].join('\n'),
        type: 'info',
        targetMode: 'user',
        targetUserId: coachUser.id,
        dismissible: true,
        createdByUserId: createdBy,
      },
    });
  }

  private async notifyClubManagers(
    prospect: { id: string; tenantId: string; name: string },
    actorRef?: string,
  ) {
    const managers = await this.resolveClubManagers(prospect.tenantId);
    if (!managers.length) return;
    const actor = await this.resolveActorUser(actorRef);
    const createdBy = actor?.id ?? (await this.fallbackAnnouncementAuthor());
    if (!createdBy) return;
    const marker = this.tryoutNoticeMarker(prospect.id);
    const title = 'Tryout aguardando decisão';
    for (const manager of managers) {
      const existing = await this.prisma.platformAnnouncement.findFirst({
        where: { targetUserId: manager.id, title, message: { contains: marker }, expiresAt: null },
      });
      if (existing) continue;
      await this.prisma.platformAnnouncement.create({
        data: {
          title,
          message: [
            `${prospect.name} foi aprovado pelo treinador e aguarda a decisão de integração.`,
            marker,
          ].join('\n'),
          type: 'warning',
          targetMode: 'user',
          targetUserId: manager.id,
          dismissible: true,
          createdByUserId: createdBy,
        },
      });
    }
  }

  private async fallbackAnnouncementAuthor() {
    const user = await this.prisma.user.findFirst({
      where: { role: 'super_admin' },
      select: { id: true },
    });
    return user?.id ?? null;
  }

  private coachTaskLabel(status: CoachTryoutTaskStatus): string {
    if (status === 'awaiting') return 'Aguardando avaliação';
    if (status === 'in_progress') return 'Avaliação em andamento';
    if (status === 'additional') return 'Nova semana de avaliação';
    return 'Avaliação enviada';
  }

  private lastAssignmentAt(history: unknown): string | null {
    if (!Array.isArray(history) || history.length === 0) return null;
    const last = history[history.length - 1] as { at?: string };
    return last?.at ?? null;
  }

  private assertGerenteDecisor(role: string | undefined): void {
    const r = role?.trim().toLowerCase() ?? '';
    if (r === 'gerente' || r === 'gestor' || r === 'super_admin' || r === 'company_admin') {
      return;
    }
    throw new ForbiddenException('Decisão exclusiva do gerente de futebol.');
  }
}

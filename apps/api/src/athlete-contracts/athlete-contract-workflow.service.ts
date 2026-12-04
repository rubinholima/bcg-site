import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { TenantAccessService } from '../auth/tenant-access.service';
import { FinanceiroLancamentosService } from '../financeiro/financeiro-lancamentos.service';
import { ModulesService } from '../modules/modules.service';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AthleteLegalTemplateService } from './athlete-legal-template.service';
import { actorSub, assertAthleteContractAccess, resolveAthleteContractAccess } from './athlete-contract-access.util';
import {
  accrualEventKey,
  assertOfficialEvidence,
  bonusDueDate,
  shouldSkipSalaryObligation,
} from './contract-bonus.util';
import {
  assertTermsMutable,
  assertWorkflowTransition,
  freezeSnapshot,
  signedTermsLocked,
  isInstrumentKind,
  signedContractCanCreateObligation,
  type WorkflowStage,
} from './contract-workflow.util';
import { docusignConfigStatus, refuseLiveEnvelope, signatureEventId, verifyDocuSignSignature } from './docusign-signature.util';
import { convertDocxToPdf } from './contract-pdf-convert.util';

@Injectable()
export class AthleteContractWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
    private readonly tenantAccess: TenantAccessService,
    private readonly financeiro: FinanceiroLancamentosService,
    private readonly s3: S3Service,
    private readonly templates: AthleteLegalTemplateService,
  ) {}

  docusignStatus() {
    return docusignConfigStatus();
  }

  async createTemplate(tenantId: string, user: CognitoJwtPayload, allowed: string[] | null, body: Record<string, unknown>) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const kind = String(body.instrumentKind ?? '');
    if (!isInstrumentKind(kind)) throw new BadRequestException('Tipo de instrumento inválido.');
    const name = String(body.name ?? '').trim();
    if (!name) throw new BadRequestException('Informe o nome do modelo.');
    return this.prisma.athleteLegalTemplate.create({
      data: {
        tenantId,
        instrumentKind: kind,
        name,
        approvalStatus: 'draft',
        createdByUserId: actorSub(user),
        versions: {
          create: {
            version: 1,
            variableFields: Array.isArray(body.variableFields) ? (body.variableFields as Prisma.InputJsonValue) : [],
            signatureRoles: Array.isArray(body.signatureRoles) ? (body.signatureRoles as Prisma.InputJsonValue) : [],
          },
        },
      },
      include: { versions: true },
    });
  }

  async uploadTemplateFile(
    tenantId: string,
    templateId: string,
    user: CognitoJwtPayload,
    allowed: string[] | null,
    file: { buffer: Buffer; originalname?: string; mimetype?: string },
  ) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    if (!file?.buffer?.length || !file.originalname?.toLowerCase().endsWith('.docx')) {
      throw new BadRequestException('Envie um modelo DOCX. PDF estático não gera o contrato.');
    }
    const template = await this.prisma.athleteLegalTemplate.findFirst({
      where: { id: templateId, tenantId },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    const version = template?.versions[0];
    if (!version) throw new NotFoundException('Modelo não encontrado.');
    if (version.approvedAt) throw new BadRequestException('Modelo aprovado não recebe arquivo novo. Crie outra versão.');
    const stored = await this.s3.uploadAthleteContractDocx(file.buffer, template.id, file.originalname ?? 'modelo.docx');
    return this.prisma.athleteLegalTemplateVersion.update({
      where: { id: version.id },
      data: { fileKey: stored.key },
      select: { id: true, version: true, fileKey: true, approvedAt: true },
    });
  }

  async approveTemplate(tenantId: string, templateId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const template = await this.prisma.athleteLegalTemplate.findFirst({
      where: { id: templateId, tenantId },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    if (!template?.versions[0]) throw new NotFoundException('Modelo não encontrado.');
    if (!template.versions[0].fileKey || template.versions[0].fileKey.toLowerCase().endsWith('.pdf')) {
      throw new BadRequestException('O modelo precisa ser um DOCX aprovável. PDF estático não é publicado.');
    }
    const now = new Date();
    await this.prisma.athleteLegalTemplateVersion.update({
      where: { id: template.versions[0].id },
      data: { approvedAt: now, approvedByUserId: actorSub(user) },
    });
    return this.prisma.athleteLegalTemplate.update({
      where: { id: template.id },
      data: { approvalStatus: 'approved' },
    });
  }

  async advance(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null, stage: string) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canManage');
    const contract = await this.requireContract(playerId, contractId, allowed);
    assertWorkflowTransition(contract.workflowStage as WorkflowStage | null, stage as WorkflowStage);
    const data: Prisma.AthleteContractUpdateInput = { workflowStage: stage, updatedByUserId: actorSub(user) };
    if (stage === 'ready_for_signature') {
      if (contract.instrumentKind === 'sports_formation') {
        const parties = await this.prisma.athleteContractParty.findMany({ where: { contractId: contract.id } });
        const hasGuardian = parties.some((party) => /guardian|responsavel|responsável|representante/i.test(`${party.partyType} ${party.roleLabel ?? ''}`));
        if (!hasGuardian) throw new BadRequestException('Contrato de formação exige responsável legal.');
      }
      if (contract.templateVersionId) {
        const version = await this.prisma.athleteLegalTemplateVersion.findUnique({
          where: { id: contract.templateVersionId },
          include: { template: true },
        });
        if (!version?.approvedAt || version.template.approvalStatus !== 'approved') {
          throw new BadRequestException('O modelo usado ainda não foi aprovado.');
        }
      }
      const frozen = freezeSnapshot({
        instrumentKind: contract.instrumentKind,
        startDate: contract.startDate?.toISOString().slice(0, 10) ?? null,
        endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
        financialTerms: contract.financialTerms,
        documentData: contract.documentData,
        templateVersionId: contract.templateVersionId,
      });
      data.termsSnapshot = frozen.snapshot as Prisma.InputJsonValue;
      data.documentHash = frozen.hash;
      data.termsFrozenAt = new Date();
      if (contract.templateVersionId) {
        const rendered = await this.templates.renderApproved(playerId, contractId, allowed, access.canViewFinancial);
        const pdf = await convertDocxToPdf(rendered.buffer).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : 'Conversão DOCX para PDF indisponível.';
          throw new BadRequestException(message);
        });
        const stored = await this.s3.uploadAthleteContractPdf(pdf.pdf, contract.id);
        data.signedDocumentKey = stored.key;
        data.documentHash = pdf.hash;
      }
    }
    if (stage === 'fully_signed') data.signatureStatus = 'SIGNED';
    if (stage === 'active') data.validityStatus = 'active';
    if (stage === 'expired') data.validityStatus = 'expired';
    if (stage === 'terminated') data.validityStatus = 'terminated';
    if (stage === 'pending_federal_registration') data.federalRegistrationStatus = 'pending';
    return this.prisma.athleteContract.update({ where: { id: contract.id }, data });
  }

  async createAmendment(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canManage');
    const parent = await this.requireContract(playerId, contractId, allowed);
    return this.prisma.athleteContract.create({
      data: {
        tenantId: parent.tenantId,
        playerId: parent.playerId,
        contractTypeId: parent.contractTypeId,
        parentContractId: parent.id,
        negotiationGroupId: parent.negotiationGroupId ?? parent.id,
        instrumentKind: 'amendment_or_termination',
        workflowStage: 'draft',
        validityStatus: 'pending',
        federalRegistrationStatus: parent.federalRegistrationStatus ?? 'not_required',
        status: 'DRAFT',
        startDate: parent.startDate,
        endDate: parent.endDate,
        clubName: parent.clubName,
        signatureStatus: 'PENDING',
        createdSource: 'amendment',
        createdByUserId: actorSub(user),
      },
    });
  }

  async addBonusRule(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null, body: Record<string, unknown>) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canEditBonusRates');
    const contract = await this.requireContract(playerId, contractId, allowed);
    assertTermsMutable(contract);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new BadRequestException('Informe o valor da regra.');
    return this.prisma.athleteContractBonusRule.create({
      data: {
        contractId: contract.id,
        metric: String(body.metric ?? 'other'),
        amount: new Prisma.Decimal(amount),
        currency: typeof body.currency === 'string' ? body.currency : 'BRL',
        competitionLabel: typeof body.competitionLabel === 'string' ? body.competitionLabel : null,
        paymentDeadlineDays: Number(body.paymentDeadlineDays ?? 30),
        triggerCondition: typeof body.triggerCondition === 'string' ? body.triggerCondition : null,
        evidenceRequirement: typeof body.evidenceRequirement === 'string' ? body.evidenceRequirement : null,
        capAmount: body.capAmount != null ? new Prisma.Decimal(Number(body.capAmount)) : null,
      },
    });
  }

  async submitEvidence(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null, body: Record<string, unknown>) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canSubmitPerformance');
    const contract = await this.requireContract(playerId, contractId, allowed);
    if (!signedContractCanCreateObligation(contract.workflowStage)) {
      throw new BadRequestException('O contrato ainda não está assinado para apurar bônus.');
    }
    const evidenceKind = String(body.evidenceKind ?? '');
    assertOfficialEvidence(evidenceKind);
    const rule = await this.prisma.athleteContractBonusRule.findFirst({
      where: { id: String(body.ruleId ?? ''), contractId: contract.id },
    });
    if (!rule) throw new NotFoundException('Regra de bônus não encontrada.');
    const eventKey = accrualEventKey(rule.metric, String(body.eventRef ?? ''));
    const existing = await this.prisma.athleteContractBonusAccrual.findUnique({
      where: { ruleId_eventKey: { ruleId: rule.id, eventKey } },
    });
    if (existing) return access.canViewFinancial ? existing : { ...existing, amount: null };
    const trigger = body.triggerOn ? new Date(String(body.triggerOn)) : new Date();
    const created = await this.prisma.athleteContractBonusAccrual.create({
      data: {
        contractId: contract.id,
        ruleId: rule.id,
        playerId,
        eventKey,
        amount: rule.amount,
        currency: rule.currency,
        dueDate: bonusDueDate(trigger, rule.paymentDeadlineDays),
        evidenceKind,
        evidenceRef: typeof body.evidenceRef === 'string' ? body.evidenceRef : null,
        status: 'pending_validation',
      },
    });
    return access.canViewFinancial ? created : { ...created, amount: null };
  }

  async validateAccrual(playerId: string, accrualId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canValidateEvidence');
    const accrual = await this.prisma.athleteContractBonusAccrual.findFirst({
      where: { id: accrualId, playerId },
      include: { contract: true },
    });
    if (!accrual) throw new NotFoundException('Apuração não encontrada.');
    this.tenantAccess.assertCanAccessTenant(allowed, accrual.contract.tenantId);
    if (accrual.financeLinkId) return accrual;
    const link = await this.prisma.athleteContractFinanceLink.create({
      data: {
        playerId,
        contractId: accrual.contractId,
        linkType: 'performance_bonus',
        description: 'Bônus de desempenho validado',
        amount: accrual.amount,
        currency: accrual.currency,
        status: 'pendente',
      },
    });
    const projection = await this.financeiro.createOrGetProjection({
      tenantId: accrual.contract.tenantId,
      tipo: 'pagar',
      descricao: 'Bônus contratual de desempenho',
      valor: Number(accrual.amount),
      dueDate: accrual.dueDate.toISOString().slice(0, 10),
      status: 'pendente',
      ownershipKind: 'projection',
      sourceModule: 'athlete_contracts',
      sourceType: 'performance_bonus',
      sourceId: accrual.id,
      createdByUserId: actorSub(user),
    });
    await this.prisma.athleteContractFinanceLink.update({
      where: { id: link.id },
      data: { financeiroLancamentoId: projection.lancamento.id, referenceId: projection.lancamento.id },
    });
    return this.prisma.athleteContractBonusAccrual.update({
      where: { id: accrual.id },
      data: { status: 'obligation_created', financeLinkId: link.id },
    });
  }

  async approveObligationSide(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null, side: string) {
    const access = await this.access(user);
    const contract = await this.requireContract(playerId, contractId, allowed);
    if (side === 'legal') {
      assertAthleteContractAccess(access, 'canApproveLegalObligation');
      return this.prisma.athleteContract.update({
        where: { id: contract.id },
        data: { legalObligationApprovedAt: new Date() },
      });
    }
    if (side === 'finance') {
      assertAthleteContractAccess(access, 'canViewFinancial');
      return this.prisma.athleteContract.update({
        where: { id: contract.id },
        data: { financeObligationApprovedAt: new Date() },
      });
    }
    throw new BadRequestException('Aprovação inválida.');
  }

  async generateObligations(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canViewFinancial');
    const contract = await this.requireContract(playerId, contractId, allowed);
    if (!signedContractCanCreateObligation(contract.workflowStage)) {
      throw new BadRequestException('Só contrato assinado gera obrigação.');
    }
    const terms = (contract.termsSnapshot ?? {}) as {
      financialTerms?: {
        currency?: string;
        salaryMonthly?: number;
        imageRightsMonthly?: number;
        scholarshipMonthly?: number;
        signingBonusInstallments?: Array<{ dueDate: string; amount: number }>;
        economicPayableAmount?: number;
        intermediationPayableAmount?: number;
      };
    };
    const financial = terms.financialTerms ?? {};
    const currency = financial.currency ?? 'BRL';
    const payroll = await this.prisma.financeiroLancamento.findFirst({
      where: {
        tenantId: contract.tenantId,
        sourceModule: { in: ['rh', 'payroll', 'folha'] },
        OR: [{ sourceId: playerId }, { sourceId: { startsWith: `${playerId}:` } }],
      },
    });
    const items: Array<{ classification: string; amount: number; dueDate: string }> = [];
    if (financial.salaryMonthly && !shouldSkipSalaryObligation('salary', !!payroll)) {
      items.push({ classification: 'salary', amount: financial.salaryMonthly, dueDate: new Date().toISOString().slice(0, 10) });
    }
    if (financial.imageRightsMonthly) {
      items.push({ classification: 'image_rights', amount: financial.imageRightsMonthly, dueDate: new Date().toISOString().slice(0, 10) });
    }
    if (financial.scholarshipMonthly) {
      items.push({ classification: 'formation_scholarship', amount: financial.scholarshipMonthly, dueDate: new Date().toISOString().slice(0, 10) });
    }
    for (const installment of financial.signingBonusInstallments ?? []) {
      items.push({ classification: 'signing_bonus_installment', amount: installment.amount, dueDate: installment.dueDate });
    }
    const conditionalReady = !!(contract.legalObligationApprovedAt && contract.financeObligationApprovedAt);
    if (conditionalReady && financial.economicPayableAmount) {
      items.push({ classification: 'economic_rights_obligation', amount: financial.economicPayableAmount, dueDate: new Date().toISOString().slice(0, 10) });
    }
    if (conditionalReady && financial.intermediationPayableAmount) {
      items.push({ classification: 'intermediation_commission', amount: financial.intermediationPayableAmount, dueDate: new Date().toISOString().slice(0, 10) });
    }
    const created: Array<{ sourceId: string; created: boolean; lancamentoId: string }> = [];
    for (const item of items) {
      const sourceId = `${contract.id}:${item.classification}:${item.dueDate}`;
      const projection = await this.financeiro.createOrGetProjection({
        tenantId: contract.tenantId,
        tipo: 'pagar',
        descricao: `Obrigação contratual ${item.classification}`,
        valor: item.amount,
        dueDate: item.dueDate,
        status: 'pendente',
        currency,
        ownershipKind: 'projection',
        sourceModule: 'athlete_contracts',
        sourceType: item.classification,
        sourceId,
        createdByUserId: actorSub(user),
      });
      created.push({ sourceId, created: projection.created, lancamentoId: projection.lancamento.id });
    }
    return { created };
  }

  async listBonusRules(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canView');
    await this.requireContract(playerId, contractId, allowed);
    const rules = await this.prisma.athleteContractBonusRule.findMany({ where: { contractId }, orderBy: { createdAt: 'asc' } });
    if (access.canViewFinancial) return rules;
    return rules.map((rule) => ({
      id: rule.id,
      metric: rule.metric,
      competitionLabel: rule.competitionLabel,
      amount: null,
      currency: null,
      capAmount: null,
    }));
  }

  async verifyHistorical(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null, provenance: string) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    const contract = await this.requireContract(playerId, contractId, allowed);
    if (!contract.isLegacyImport) throw new BadRequestException('Somente registro histórico passa por esta confirmação.');
    if (signedTermsLocked(contract)) throw new BadRequestException('Este contrato já está confirmado.');
    const source = provenance.trim() || contract.provenance || '';
    if (source.length < 3) throw new BadRequestException('Informe a origem do documento assinado.');
    const frozen = freezeSnapshot({
      instrumentKind: contract.instrumentKind,
      startDate: contract.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
      financialTerms: contract.financialTerms,
      documentData: contract.documentData,
      templateVersionId: contract.templateVersionId,
    });
    return this.prisma.athleteContract.update({
      where: { id: contract.id },
      data: {
        provenance: source,
        signatureStatus: 'SIGNED',
        historicalVerificationStatus: 'verified',
        termsFrozenAt: new Date(),
        termsSnapshot: frozen.snapshot as Prisma.InputJsonValue,
        documentHash: frozen.hash,
        updatedByUserId: actorSub(user),
      },
    });
  }

  prepareEnvelope() {
    return refuseLiveEnvelope();
  }

  async ingestWebhook(rawBody: Buffer | undefined, signature: string | undefined, body: Record<string, unknown>) {
    const secret = process.env.DOCUSIGN_CONNECT_HMAC_SECRET?.trim() ?? '';
    if (!rawBody || !verifyDocuSignSignature(rawBody, secret, signature)) {
      throw new UnauthorizedException('Assinatura DocuSign não verificada.');
    }
    const envelopeId = String(body.envelopeId ?? '');
    const status = String(body.status ?? '');
    const generatedAt = String(body.generatedDateTime ?? '');
    if (!envelopeId || !status || !generatedAt) {
      throw new BadRequestException('Evento DocuSign incompleto.');
    }
    const eventId = signatureEventId('docusign', envelopeId, status, generatedAt);
    const payloadHash = signatureEventId('payload', envelopeId, status, generatedAt);
    try {
      await this.prisma.contractSignatureEvent.create({
        data: { provider: 'docusign', envelopeId, eventId, status, payloadHash },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return { duplicate: true };
      throw error;
    }
    if (status === 'completed' || status === 'signed') {
      await this.prisma.athleteContract.updateMany({
        where: {
          workflowStage: { in: ['sent_for_signature', 'partially_signed'] },
          signatures: { some: { envelopeReferenceId: envelopeId, provider: 'docusign' } },
        },
        data: { signatureStatus: 'SIGNED', workflowStage: 'fully_signed' },
      });
    }
    return { duplicate: false };
  }

  private async access(user: CognitoJwtPayload) {
    const role = user.role ?? 'user';
    const slugs = await this.modules.getSlugsForActor(user.sub, role);
    return resolveAthleteContractAccess(role, slugs);
  }

  private async requireContract(playerId: string, contractId: string, allowed: string[] | null) {
    const contract = await this.prisma.athleteContract.findFirst({ where: { id: contractId, playerId } });
    if (!contract) throw new NotFoundException('Contrato não encontrado.');
    this.tenantAccess.assertCanAccessTenant(allowed, contract.tenantId);
    return contract;
  }
}

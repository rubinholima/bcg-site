import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ModulesService } from '../modules/modules.service';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { actorSub, assertAthleteContractAccess, resolveAthleteContractAccess } from './athlete-contract-access.util';
import { ambiguousAmountPlaceholders, docxPlainText, fillDocxTemplate, listPlaceholders } from './contract-docx.util';
import {
  bonusFieldsFromRules,
  buildDocumentValues,
  installmentRepeats,
  missingDocumentValues,
  redactFinancialValues,
  type ContractDocumentInput,
} from './contract-document-data.util';
import { legalReviewFlags } from './contract-legal-review.util';
import { documentHash, signedTermsLocked } from './contract-workflow.util';
import { DRAFT_TEMPLATE_CATALOG, PENDING_TEMPLATE_CATALOG, readDraftTemplate } from './draft-template-catalog';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

@Injectable()
export class AthleteLegalTemplateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
    private readonly tenantAccess: TenantAccessService,
    private readonly s3: S3Service,
  ) {}

  catalog() {
    return { drafts: DRAFT_TEMPLATE_CATALOG, pending: PENDING_TEMPLATE_CATALOG };
  }

  async list(tenantId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canView');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const rows = await this.prisma.athleteLegalTemplate.findMany({
      where: {
        archivedAt: null,
        OR: [{ tenantId }, { scope: 'group' }],
      },
      include: { versions: { orderBy: { version: 'desc' } } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((row) => ({
      ...row,
      versions: row.versions.map((version) => ({
        ...version,
        variableFields: version.variableFields,
        signatureRoles: version.signatureRoles,
      })),
    }));
  }

  async importCatalog(tenantId: string, code: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const item = DRAFT_TEMPLATE_CATALOG.find((entry) => entry.code === code);
    if (!item) throw new NotFoundException('Modelo não encontrado.');
    const buffer = readDraftTemplate(item.file);
    return this.prisma.athleteLegalTemplate.create({
      data: {
        tenantId,
        instrumentKind: item.instrumentKind,
        name: item.name,
        approvalStatus: 'draft',
        scope: 'tenant',
        clubModel: item.clubModel,
        createdByUserId: actorSub(user),
        versions: {
          create: {
            version: 1,
            fileKey: `catalog:${item.file}`,
            mimeType: DOCX_MIME,
            originalFileName: item.file,
            variableFields: listPlaceholders(buffer),
            signatureRoles: defaultRoles(item.instrumentKind),
          },
        },
      },
      include: { versions: true },
    });
  }

  async uploadDocx(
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
      throw new BadRequestException('Envie um modelo DOCX com os marcadores do contrato.');
    }
    const template = await this.requireTemplate(tenantId, templateId);
    const version = template.versions[0];
    if (!version || version.approvedAt) throw new BadRequestException('Crie uma nova versão antes de substituir um modelo aprovado.');
    const stored = await this.s3.uploadAthleteContractDocx(file.buffer, template.id, file.originalname);
    return this.prisma.athleteLegalTemplateVersion.update({
      where: { id: version.id },
      data: {
        fileKey: stored.key,
        mimeType: DOCX_MIME,
        originalFileName: file.originalname,
        variableFields: listPlaceholders(file.buffer),
      },
    });
  }

  async updateFields(tenantId: string, templateId: string, user: CognitoJwtPayload, allowed: string[] | null, body: Record<string, unknown>) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const template = await this.requireTemplate(tenantId, templateId);
    const version = template.versions[0];
    if (!version || version.approvedAt || version.archivedAt) throw new BadRequestException('Versão aprovada não é editada. Crie outra versão.');
    return this.prisma.athleteLegalTemplateVersion.update({
      where: { id: version.id },
      data: {
        variableFields: Array.isArray(body.variableFields) ? (body.variableFields as Prisma.InputJsonValue) : undefined,
        signatureRoles: Array.isArray(body.signatureRoles) ? (body.signatureRoles as Prisma.InputJsonValue) : undefined,
      },
    });
  }

  async duplicate(tenantId: string, templateId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const template = await this.requireTemplate(tenantId, templateId);
    const version = template.versions[0];
    if (!version) throw new NotFoundException('Modelo não encontrado.');
    return this.prisma.athleteLegalTemplate.create({
      data: {
        tenantId,
        instrumentKind: template.instrumentKind,
        name: `${template.name} cópia`,
        approvalStatus: 'draft',
        scope: 'tenant',
        clubModel: template.clubModel,
        createdByUserId: actorSub(user),
        versions: {
          create: {
            version: 1,
            fileKey: version.fileKey,
            mimeType: version.mimeType,
            originalFileName: version.originalFileName,
            variableFields: version.variableFields ?? undefined,
            signatureRoles: version.signatureRoles ?? undefined,
          },
        },
      },
      include: { versions: true },
    });
  }

  async approve(tenantId: string, templateId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const template = await this.requireTemplate(tenantId, templateId);
    const version = template.versions[0];
    if (!version?.fileKey || version.mimeType !== DOCX_MIME) {
      throw new BadRequestException('A geração automática exige um DOCX. PDF estático não publica o modelo.');
    }
    const buffer = await this.readTemplateFile(version.fileKey);
    if (ambiguousAmountPlaceholders(listPlaceholders(buffer))) {
      throw new BadRequestException('Há valor sem campo canônico. O Jurídico precisa indicar salário, imagem, luvas, parcela, bonificação ou indenização.');
    }
    const now = new Date();
    await this.prisma.athleteLegalTemplateVersion.update({
      where: { id: version.id },
      data: { approvedAt: now, approvedByUserId: actorSub(user) },
    });
    return this.prisma.athleteLegalTemplate.update({
      where: { id: template.id },
      data: { approvalStatus: 'approved', archivedAt: null },
    });
  }

  async newVersion(tenantId: string, templateId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const template = await this.requireTemplate(tenantId, templateId);
    const current = template.versions[0];
    if (!current) throw new NotFoundException('Modelo não encontrado.');
    const created = await this.prisma.athleteLegalTemplateVersion.create({
      data: {
        templateId: template.id,
        version: current.version + 1,
        fileKey: current.fileKey,
        mimeType: current.mimeType,
        originalFileName: current.originalFileName,
        variableFields: current.variableFields ?? undefined,
        signatureRoles: current.signatureRoles ?? undefined,
      },
    });
    await this.prisma.athleteLegalTemplate.update({
      where: { id: template.id },
      data: { approvalStatus: 'draft' },
    });
    return created;
  }

  async archive(tenantId: string, templateId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    const template = await this.requireTemplate(tenantId, templateId);
    const now = new Date();
    await this.prisma.athleteLegalTemplateVersion.updateMany({
      where: { templateId: template.id, archivedAt: null },
      data: { archivedAt: now },
    });
    return this.prisma.athleteLegalTemplate.update({
      where: { id: template.id },
      data: { approvalStatus: 'archived', archivedAt: now },
    });
  }

  async setScope(tenantId: string, templateId: string, scope: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canApproveTemplate');
    if (scope === 'group' && user.role !== 'super_admin') {
      throw new BadRequestException('Modelo de grupo só é autorizado pelo super administrador.');
    }
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    if (scope !== 'tenant' && scope !== 'group') throw new BadRequestException('Escopo inválido.');
    const template = await this.requireTemplate(tenantId, templateId);
    return this.prisma.athleteLegalTemplate.update({ where: { id: template.id }, data: { scope } });
  }

  async preview(playerId: string, contractId: string, user: CognitoJwtPayload, allowed: string[] | null) {
    const access = await this.access(user);
    assertAthleteContractAccess(access, 'canView');
    const rendered = await this.render(playerId, contractId, allowed, access.canViewFinancial);
    return {
      filename: rendered.filename,
      buffer: rendered.buffer,
      missing: rendered.missing,
      flags: rendered.flags,
      ambiguousAmounts: rendered.ambiguousAmounts,
    };
  }

  async renderApproved(playerId: string, contractId: string, allowed: string[] | null, canViewFinancial: boolean) {
    const rendered = await this.render(playerId, contractId, allowed, canViewFinancial);
    if (!rendered.approved) throw new BadRequestException('O modelo ainda não foi aprovado pelo Jurídico.');
    if (rendered.ambiguousAmounts) throw new BadRequestException('Há valor sem campo canônico.');
    if (rendered.missing.length) throw new BadRequestException(`Faltam dados: ${rendered.missing.join(', ')}`);
    return rendered;
  }

  private async render(playerId: string, contractId: string, allowed: string[] | null, canViewFinancial: boolean) {
    const contract = await this.prisma.athleteContract.findFirst({
      where: { id: contractId, playerId },
      include: {
        templateVersion: { include: { template: true } },
        player: { include: { tenant: true, guardians: true } },
        bonusRules: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!contract?.templateVersion?.fileKey) throw new BadRequestException('Selecione um modelo DOCX.');
    this.tenantAccess.assertCanAccessTenant(allowed, contract.tenantId);
    if (signedTermsLocked(contract)) throw new BadRequestException('Contrato assinado não é regerado. Use um aditivo.');
    const buffer = await this.readTemplateFile(contract.templateVersion.fileKey);
    const input = documentInput(contract);
    const values = redactFinancialValues(buildDocumentValues(input), canViewFinancial);
    const placeholders = listPlaceholders(buffer);
    const missing = missingDocumentValues(placeholders, values);
    const filled = fillDocxTemplate(buffer, values, installmentRepeats(input));
    const flags = legalReviewFlags({
      instrumentKind: contract.instrumentKind,
      clubModel: contract.templateVersion.template.clubModel,
      athleteBirthDate: contract.player.birthDate,
      category: contract.player.category,
      financialTerms: (contract.financialTerms ?? null) as never,
    });
    return {
      approved: Boolean(contract.templateVersion.approvedAt) && contract.templateVersion.template.approvalStatus === 'approved',
      filename: contract.templateVersion.originalFileName || 'contrato.docx',
      buffer: filled,
      hash: documentHash(docxPlainText(filled)),
      missing,
      flags,
      ambiguousAmounts: ambiguousAmountPlaceholders(placeholders),
      values,
    };
  }

  private async readTemplateFile(fileKey: string): Promise<Buffer> {
    if (fileKey.startsWith('catalog:')) return readDraftTemplate(fileKey.slice('catalog:'.length));
    return this.s3.getObjectBuffer(fileKey);
  }

  private async requireTemplate(tenantId: string, templateId: string) {
    const template = await this.prisma.athleteLegalTemplate.findFirst({
      where: { id: templateId, OR: [{ tenantId }, { scope: 'group' }] },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    if (!template) throw new NotFoundException('Modelo não encontrado.');
    return template;
  }

  private async access(user: CognitoJwtPayload) {
    const role = user.role ?? 'user';
    return resolveAthleteContractAccess(role, await this.modules.getSlugsForActor(user.sub, role));
  }
}

function defaultRoles(kind: string) {
  const roles = ['athlete', 'club_representative', 'witness'];
  if (kind === 'sports_formation') roles.splice(1, 0, 'guardian');
  return roles;
}

function documentInput(contract: {
  instrumentKind: string | null;
  startDate: Date | null;
  endDate: Date | null;
  financialTerms: Prisma.JsonValue | null;
  documentData: Prisma.JsonValue | null;
  bonusRules?: Array<{
    metric: string;
    amount: Prisma.Decimal | number;
    currency?: string | null;
    competitionLabel?: string | null;
    paymentDeadlineDays?: number | null;
  }>;
  player: {
    name: string;
    birthDate: string | null;
    nationality: string | null;
    category: string | null;
    cbfRegistration: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    registrationProfile: Prisma.JsonValue | null;
    tenant: { legalName: string | null; name: string; taxId: string | null; legalAddress: string | null; address: string | null; contactName: string | null };
    guardians: Array<{ name: string; relationship: string; cpf: string | null }>;
  };
}): ContractDocumentInput {
  const profile = (contract.player.registrationProfile ?? {}) as {
    personal?: { cpf?: string; rg?: string; maritalStatus?: string };
    address?: { main?: { street?: string; city?: string } };
    sports?: { cbf?: string };
  };
  const terms = (contract.financialTerms ?? {}) as Record<string, unknown>;
  const extra = (contract.documentData ?? {}) as Record<string, unknown>;
  const bonus = bonusFieldsFromRules(
    (contract.bonusRules ?? []).map((rule) => ({
      metric: rule.metric,
      amount: Number(rule.amount),
      currency: rule.currency,
      competitionLabel: rule.competitionLabel,
      paymentDeadlineDays: rule.paymentDeadlineDays,
    })),
    terms,
  );
  const address = [profile.address?.main?.street, profile.address?.main?.city].filter(Boolean).join(', ');
  return {
    club: {
      legalName: contract.player.tenant.legalName || contract.player.tenant.name,
      taxId: contract.player.tenant.taxId,
      address: contract.player.tenant.legalAddress || contract.player.tenant.address,
      representative: stringValue(extra.clubRepresentative) || contract.player.tenant.contactName,
      qualification: stringValue(extra.clubQualification),
    },
    athlete: {
      fullName: contract.player.name,
      birthDate: contract.player.birthDate,
      nationality: contract.player.nationality,
      cpf: profile.personal?.cpf,
      rg: profile.personal?.rg,
      cbf: contract.player.cbfRegistration || profile.sports?.cbf,
      address,
      category: contract.player.category,
      email: contract.player.contactEmail,
      phone: contract.player.contactPhone,
      maritalStatus: stringValue(profile.personal?.maritalStatus),
      profession: stringValue(extra.profession),
    },
    guardians: contract.player.guardians,
    contract: {
      instrumentKind: contract.instrumentKind,
      startDate: contract.startDate?.toISOString().slice(0, 10),
      endDate: contract.endDate?.toISOString().slice(0, 10),
      signatureDate: stringValue(extra.signatureDate),
      signatureLocation: stringValue(extra.signatureLocation),
      currency: contract.instrumentKind === 'performance_bonus' ? bonus.currency || null : stringValue(terms.currency),
      goalBonus: bonus.goalBonus,
      assistBonus: bonus.assistBonus,
      qualificationBonus: bonus.qualificationBonus,
      qualificationSecondaryBonus: bonus.qualificationSecondaryBonus,
      titleBonus: bonus.titleBonus,
      qualificationCompetition: bonus.qualificationCompetition,
      qualificationCompetitionDetail: bonus.qualificationCompetitionDetail,
      qualificationSecondaryCompetition: bonus.qualificationSecondaryCompetition,
      qualificationSecondaryCompetitionDetail: bonus.qualificationSecondaryCompetitionDetail,
      titleCompetition: bonus.titleCompetition,
      paymentDeadlineDays: bonus.paymentDeadlineDays,
      monthlyAmount: numberValue(terms.salaryMonthly),
      imageRightsMonthly: numberValue(terms.imageRightsMonthly),
      scholarshipMonthly: numberValue(terms.scholarshipMonthly),
      totalAmount: numberValue(terms.totalAmount),
      signingBonusTotal: numberValue(terms.signingBonusTotal),
      installmentAmount: numberValue(terms.installmentAmount),
      performanceBonus: numberValue(terms.performanceBonus),
      indemnificationAmount: numberValue(terms.indemnificationAmount),
      compensatoryAmount: numberValue(terms.compensatoryAmount),
      formationCostMonthly: numberValue(terms.formationCostMonthly),
      scholarshipSub13Year1: numberValue(terms.scholarshipSub13Year1),
      scholarshipSub13Year2: numberValue(terms.scholarshipSub13Year2),
      scholarshipSub15Year1: numberValue(terms.scholarshipSub15Year1),
      scholarshipSub15Year2: numberValue(terms.scholarshipSub15Year2),
      scholarshipSub17Year1: numberValue(terms.scholarshipSub17Year1),
      scholarshipSub17Year2: numberValue(terms.scholarshipSub17Year2),
      scholarshipSub20: numberValue(terms.scholarshipSub20),
      counterpartyName: stringValue(extra.counterpartyName),
      conditions: stringValue(extra.conditions),
      installments: Array.isArray(terms.signingBonusInstallments)
        ? (terms.signingBonusInstallments as Array<{ dueDate?: string; amount?: number }>)
        : [],
    },
  };
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

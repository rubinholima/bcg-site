import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { OmieService } from '../../integrations/omie/omie.service';
import { FinanceAccountsService } from '../finance-accounts.service';
import { FinanceCategoriesService } from '../finance-categories.service';
import { FinanceAuditService } from '../finance-audit.service';
import {
  OMIE_MOVEMENT_PAGE_SIZE,
  OMIE_PAGES_PER_BATCH,
  classifyMirrorForCanonical,
  matchParticipantIdentity,
  normalizeOmieAccount,
  normalizeOmieCategory,
  normalizeOmieDepartment,
  normalizeOmieMovements,
  normalizeOmieParticipant,
  omieRetryDecision,
  redactOmieText,
  syncCoverage,
} from './finance-omie-readonly.util';

const RESOURCES = ['account', 'category', 'participant', 'department', 'project', 'movement'] as const;
type OmieResource = (typeof RESOURCES)[number];
const LOCK_MS = 15 * 60 * 1000;

@Injectable()
export class FinanceOmieCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly omie: OmieService,
    private readonly accounts: FinanceAccountsService,
    private readonly categories: FinanceCategoriesService,
    private readonly audit: FinanceAuditService,
  ) {}

  async coverage(tenantId: string) {
    return this.prisma.financeOmieSyncCheckpoint.findMany({
      where: { tenantId },
      orderBy: { resourceType: 'asc' },
    });
  }

  async listCatalog(tenantId: string, resource: string, page = 1) {
    this.assertResource(resource);
    const take = 50;
    const skip = (Math.max(1, page) - 1) * take;
    const [items, total] = await Promise.all([
      this.prisma.financeOmieCatalogItem.findMany({
        where: { tenantId, resourceType: resource },
        orderBy: { name: 'asc' },
        skip,
        take,
      }),
      this.prisma.financeOmieCatalogItem.count({ where: { tenantId, resourceType: resource } }),
    ]);
    const mappings = await this.prisma.financeOmieEntityMapping.findMany({
      where: { tenantId, omieKey: { in: items.map((item) => item.externalId) } },
    });
    return { items, total, page, mappings };
  }

  async listSettlements(tenantId: string, page = 1) {
    const take = 50;
    const skip = (Math.max(1, page) - 1) * take;
    const [items, total, incomplete] = await Promise.all([
      this.prisma.financeOmieSettlementMirror.findMany({
        where: { tenantId },
        orderBy: { settlementDate: 'desc' },
        skip,
        take,
      }),
      this.prisma.financeOmieSettlementMirror.count({ where: { tenantId } }),
      this.prisma.financeOmieSettlementMirror.count({ where: { tenantId, incomplete: true } }),
    ]);
    return { items, total, incomplete, page };
  }

  async syncResource(
    tenantId: string,
    resource: string,
    opts: { dateFrom?: string; dateTo?: string; resume?: boolean },
  ) {
    const kind = this.assertResource(resource);
    const current = await this.prisma.financeOmieSyncCheckpoint.findUnique({
      where: { tenantId_resourceType: { tenantId, resourceType: kind } },
    });
    if (current?.status === 'running' && Date.now() - current.updatedAt.getTime() < LOCK_MS) {
      throw new ConflictException('Já existe sincronização deste recurso Omie em andamento.');
    }
    const startPage = opts.resume && current?.nextPage ? current.nextPage : 1;
    await this.prisma.financeOmieSyncCheckpoint.upsert({
      where: { tenantId_resourceType: { tenantId, resourceType: kind } },
      create: { tenantId, resourceType: kind, status: 'running', nextPage: startPage },
      update: { status: 'running', lastError: null, nextPage: startPage },
    });

    let page = startPage;
    let pages = 0;
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let rejected = 0;
    let received = 0;
    let totalPages: number | null = null;
    let totalRecords: number | null = null;
    let lastPageFull = false;
    let failed = false;
    let lastError: string | null = null;
    const pageSize = kind === 'movement' ? OMIE_MOVEMENT_PAGE_SIZE : 50;

    while (pages < OMIE_PAGES_PER_BATCH) {
      const list = await this.readPage(tenantId, kind, page, pageSize, opts);
      if (!list.ok) {
        failed = true;
        lastError = redactOmieText(list.message ?? 'Falha ao ler a Omie.');
        break;
      }
      pages += 1;
      received += list.items.length;
      totalPages = list.totalPages ?? null;
      totalRecords = list.total;
      if (!list.items.length) {
        lastPageFull = false;
        break;
      }
      const saved = kind === 'movement'
        ? await this.saveMovements(tenantId, list.items)
        : await this.saveCatalog(tenantId, kind, list.items);
      created += saved.created;
      updated += saved.updated;
      unchanged += saved.unchanged;
      rejected += saved.rejected;
      lastPageFull = list.items.length >= pageSize;
      if (!lastPageFull || (totalPages != null && page >= totalPages)) {
        lastPageFull = false;
        break;
      }
      page += 1;
    }

    const coverage = syncCoverage({ startPage, pagesProcessed: pages, totalPages, lastPageFull, failed });
    const status = failed ? 'failed' : coverage.status;
    await this.prisma.financeOmieSyncCheckpoint.update({
      where: { tenantId_resourceType: { tenantId, resourceType: kind } },
      data: {
        status,
        nextPage: coverage.nextPage,
        totalPages,
        totalRecords,
        pagesProcessed: pages,
        recordsReceived: received,
        recordsCreated: created,
        recordsUpdated: updated,
        recordsUnchanged: unchanged,
        recordsRejected: rejected,
        lastError,
        dateFrom: opts.dateFrom ? new Date(opts.dateFrom) : null,
        dateTo: opts.dateTo ? new Date(opts.dateTo) : null,
      },
    });
    return { resource: kind, ...coverage, status, pages, received, created, updated, unchanged, rejected, lastError };
  }

  async linkMapping(
    tenantId: string,
    input: { mappingKind: string; omieKey: string; targetId: string; label?: string; replaceConfirmed?: boolean },
  ) {
    await this.assertTarget(tenantId, input.mappingKind, input.targetId);
    const existing = await this.prisma.financeOmieEntityMapping.findUnique({
      where: { tenantId_mappingKind_omieKey: { tenantId, mappingKind: input.mappingKind, omieKey: input.omieKey } },
    });
    if (existing?.confirmed && existing.targetId && existing.targetId !== input.targetId && !input.replaceConfirmed) {
      throw new ConflictException('Mapeamento confirmado. A troca precisa ser explícita.');
    }
    return this.prisma.financeOmieEntityMapping.upsert({
      where: { tenantId_mappingKind_omieKey: { tenantId, mappingKind: input.mappingKind, omieKey: input.omieKey } },
      create: {
        tenantId,
        mappingKind: input.mappingKind,
        omieKey: input.omieKey,
        omieLabel: input.label ?? null,
        targetId: input.targetId,
        targetType: input.mappingKind,
        confirmed: true,
      },
      update: {
        targetId: input.targetId,
        targetType: input.mappingKind,
        confirmed: true,
        omieLabel: input.label ?? existing?.omieLabel,
      },
    });
  }

  async createCanonicalFromCatalog(
    tenantId: string,
    input: { resource: string; externalId: string; role?: 'supplier' | 'customer'; currency?: string },
    actorUserId?: string | null,
  ) {
    const item = await this.prisma.financeOmieCatalogItem.findUnique({
      where: {
        tenantId_resourceType_externalId: { tenantId, resourceType: input.resource, externalId: input.externalId },
      },
    });
    if (!item) throw new BadRequestException('Item do catálogo Omie não encontrado.');
    if (input.resource === 'account') {
      const currency = item.currency ?? input.currency?.trim().toUpperCase();
      if (!currency) throw new BadRequestException('A Omie não informou a moeda. Informe a moeda para criar a conta.');
      const accountType = item.accountType === 'CX' ? 'CASH' : item.accountType === 'CR' ? 'CREDIT_CARD' : item.accountType === 'CC' || item.accountType === 'PG' ? 'BANK' : 'OTHER';
      const account = await this.accounts.create(tenantId, {
        name: item.name ?? 'Conta Omie',
        accountType,
        institution: item.institution ?? undefined,
        accountRef: item.maskedAccount ?? undefined,
        externalRef: item.externalId,
        currency,
      });
      await this.linkMapping(tenantId, { mappingKind: 'account', omieKey: item.externalId, targetId: account.id, label: item.name ?? undefined });
      return { created: true, targetId: account.id };
    }
    if (input.resource === 'category') {
      const existing = await this.prisma.financeCategory.findFirst({ where: { tenantId, code: item.externalId } });
      const category = existing ?? await this.categories.create(tenantId, { name: item.name ?? item.externalId, code: item.externalId });
      await this.linkMapping(tenantId, { mappingKind: 'category', omieKey: item.externalId, targetId: category.id, label: item.name ?? undefined });
      return { created: !existing, targetId: category.id };
    }
    if (input.resource === 'participant') {
      return this.createParticipant(tenantId, item.documentNumber, item.name, item.externalId, input.role);
    }
    if (input.resource === 'department') {
      const existing = await this.prisma.department.findFirst({ where: { tenantId, code: item.externalId } });
      const department = existing ?? await this.prisma.department.create({
        data: { tenantId, name: item.name ?? item.externalId, code: item.externalId },
      });
      await this.linkMapping(tenantId, { mappingKind: 'department', omieKey: item.externalId, targetId: department.id, label: item.name ?? undefined });
      return { created: !existing, targetId: department.id };
    }
    throw new BadRequestException('Este catálogo não cria registro canônico automaticamente.');
  }

  async preview(tenantId: string, page = 1) {
    const take = 50;
    const total = await this.prisma.financeOmieMirrorRecord.count({ where: { tenantId } });
    const mirrors = await this.prisma.financeOmieMirrorRecord.findMany({
      where: { tenantId },
      orderBy: { updatedAt: 'desc' },
      take: 2000,
      select: {
        omieExternalId: true,
        tituloTipo: true,
        financeiroLancamentoId: true,
        changeSummary: true,
        normalizedData: true,
      },
    });
    const mappings = await this.prisma.financeOmieEntityMapping.findMany({ where: { tenantId, confirmed: true } });
    const mapped = new Set(mappings.map((item) => `${item.mappingKind}:${item.omieKey}`));
    const classified = mirrors.map((mirror) => this.classify(mirror, mapped));
    const counts = classified.reduce<Record<string, number>>((acc, row) => {
      acc[row.classification] = (acc[row.classification] ?? 0) + 1;
      return acc;
    }, {});
    const start = (Math.max(1, page) - 1) * take;
    return { page, total, countsCover: mirrors.length, counts, rows: classified.slice(start, start + take) };
  }

  async confirmReady(tenantId: string, externalIds: string[], actorUserId?: string | null, actorName?: string | null) {
    const mappings = await this.prisma.financeOmieEntityMapping.findMany({ where: { tenantId, confirmed: true } });
    const mapped = new Set(mappings.map((item) => `${item.mappingKind}:${item.omieKey}`));
    const mirrors = await this.prisma.financeOmieMirrorRecord.findMany({
      where: { tenantId, omieExternalId: { in: externalIds } },
    });
    const readyIds = mirrors
      .filter((mirror) => this.classify(mirror, mapped).classification === 'ready')
      .map((mirror) => mirror.omieExternalId);
    const skipped = externalIds.filter((id) => !readyIds.includes(id));
    let created = 0;
    for (const externalId of readyIds) {
      const mirror = await this.prisma.financeOmieMirrorRecord.findUnique({
        where: { tenantId_omieExternalId: { tenantId, omieExternalId: externalId } },
      });
      if (!mirror || mirror.financeiroLancamentoId) continue;
      const already = await this.prisma.financeiroLancamento.findFirst({
        where: { tenantId, sourceModule: 'omie', sourceType: mirror.tituloTipo, sourceId: mirror.omieExternalId },
      });
      if (already) {
        await this.prisma.financeOmieMirrorRecord.update({
          where: { id: mirror.id },
          data: { financeiroLancamentoId: already.id, omieReconciliationState: 'LINKED' },
        });
        continue;
      }
      const data = mirror.normalizedData as Record<string, unknown>;
      const due = dateOnly(typeof data.dueDate === 'string' ? data.dueDate : null);
      const amount = typeof data.originalAmount === 'number' ? data.originalAmount : null;
      if (!due || amount == null) continue;
      const accountId = await this.targetId(tenantId, 'account', data.accountOmieId);
      const categoryId = await this.targetId(tenantId, 'category', data.categoryLabel);
      const supplierId = await this.targetId(tenantId, 'supplier', data.supplierOmieId);
      const customerId = await this.targetId(tenantId, 'customer', data.customerOmieId);
      const verified = data.settlementCompleteness === 'verified' && typeof data.paidAmount === 'number';
      const lancamento = await this.prisma.financeiroLancamento.create({
        data: {
          tenantId,
          tipo: mirror.tituloTipo === 'receber' ? 'receber' : 'pagar',
          status: verified ? 'pago' : 'pendente',
          ownershipKind: 'external',
          sourceModule: 'omie',
          sourceType: mirror.tituloTipo,
          sourceId: mirror.omieExternalId,
          descricao: text(data.counterpartyName) ?? text(data.documentNumber) ?? 'Título Omie',
          valor: money(amount),
          originalAmount: money(amount),
          dueDate: due,
          issueDate: dateOnly(text(data.issueDate)),
          competenceDate: dateOnly(text(data.competenceDate)),
          documentNumber: text(data.documentNumber),
          referencia: text(data.reference),
          financeAccountId: accountId,
          financeCategoryId: categoryId,
          supplierId,
          customerId,
          recordOrigin: 'omie',
          transactionKind: mirror.tituloTipo === 'receber' ? 'operating_income' : 'operating_expense',
          amountSettledTotal: verified ? money(data.paidAmount as number) : new Prisma.Decimal(0),
          settlementAmount: verified ? money(data.paidAmount as number) : null,
          settledAt: verified ? dateOnly(text(data.settlementDate)) : null,
          createdByUserId: actorUserId ?? null,
        },
      });
      if (verified && data.paidAmount != null && data.settlementDate) {
        await this.prisma.financeSettlement.create({
          data: {
            tenantId,
            financeiroLancamentoId: lancamento.id,
            idempotencyKey: `omie:${mirror.omieExternalId}`,
            settledAt: dateOnly(text(data.settlementDate)) ?? due,
            amountSettled: money(data.paidAmount as number),
            finalAmount: money(data.paidAmount as number),
            actualFinanceAccountId: accountId,
            performedByUserId: actorUserId ?? null,
            performedByName: actorName,
            referenceNotes: 'Liquidação verificada na leitura Omie.',
          },
        });
      }
      await this.prisma.financeOmieMirrorRecord.update({
        where: { id: mirror.id },
        data: { financeiroLancamentoId: lancamento.id, omieReconciliationState: 'LINKED' },
      });
      created += 1;
    }
    await this.audit.log({
      tenantId,
      eventType: 'finance_omie_canonical_confirm',
      actorUserId,
      actorName,
      metadata: { created, skipped: skipped.length },
    });
    return { created, skipped };
  }

  private async readPage(
    tenantId: string,
    resource: OmieResource,
    page: number,
    pageSize: number,
    opts: { dateFrom?: string; dateTo?: string },
  ) {
    let attempt = 0;
    for (;;) {
      const list = await this.omie.listFinanceRead(tenantId, resource, { pagina: page, registrosPorPagina: pageSize, ...opts });
      if (list.ok) return list;
      const decision = omieRetryDecision(list.message ?? '', attempt);
      if (!decision.retry) return list;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, decision.delayMs));
    }
  }

  private async saveCatalog(tenantId: string, resource: OmieResource, rows: Record<string, unknown>[]) {
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let rejected = 0;
    for (const row of rows) {
      const normalized = resource === 'account'
        ? normalizeOmieAccount(row)
        : resource === 'category'
          ? normalizeOmieCategory(row)
          : resource === 'participant'
            ? normalizeOmieParticipant(row)
            : resource === 'department'
              ? normalizeOmieDepartment(row)
              : normalizeProject(row);
      if (!normalized) {
        rejected += 1;
        continue;
      }
      const existing = await this.prisma.financeOmieCatalogItem.findUnique({
        where: { tenantId_resourceType_externalId: { tenantId, resourceType: resource, externalId: normalized.externalId } },
      });
      const data = {
        name: 'legalName' in normalized ? normalized.legalName ?? normalized.tradeName : 'name' in normalized ? normalized.name : null,
        parentExternalId: optionalText('parentExternalId' in normalized ? normalized.parentExternalId : null),
        classification: optionalText('classification' in normalized ? normalized.classification : 'roles' in normalized ? normalized.roles.filter((role): role is string => Boolean(role)).join(',') : null),
        documentNumber: 'documentNumber' in normalized ? normalized.documentNumber : null,
        active: 'active' in normalized ? normalized.active : null,
        maskedAccount: optionalText('maskedAccount' in normalized ? normalized.maskedAccount : null),
        institution: optionalText('institution' in normalized ? normalized.institution : null),
        accountType: optionalText('accountType' in normalized ? normalized.accountType : null),
        currency: optionalText('currency' in normalized ? normalized.currency : null),
        payload: sanitized(row),
        lastSyncedAt: new Date(),
      };
      if (!existing) {
        await this.prisma.financeOmieCatalogItem.create({ data: { tenantId, resourceType: resource, externalId: normalized.externalId, ...data } });
        created += 1;
      } else if (JSON.stringify(existing.payload) === JSON.stringify(data.payload)) {
        unchanged += 1;
      } else {
        await this.prisma.financeOmieCatalogItem.update({ where: { id: existing.id }, data });
        updated += 1;
      }
    }
    return { created, updated, unchanged, rejected };
  }

  private async saveMovements(tenantId: string, rows: Record<string, unknown>[]) {
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    const rejected = rows.length - normalizeOmieMovements(rows).length;
    for (const movement of normalizeOmieMovements(rows)) {
      const existing = await this.prisma.financeOmieSettlementMirror.findUnique({
        where: { tenantId_externalSettlementId: { tenantId, externalSettlementId: movement.externalSettlementId } },
      });
      const data = {
        relatedTitleExternalId: movement.relatedTitleExternalId,
        settlementDate: dateOnly(movement.settlementDate),
        principal: moneyOrNull(movement.principal),
        paidAmount: moneyOrNull(movement.paidAmount),
        interest: moneyOrNull(movement.interest),
        penalty: moneyOrNull(movement.penalty),
        discount: moneyOrNull(movement.discount),
        accountExternalId: movement.accountExternalId,
        status: movement.status,
        incomplete: movement.incomplete,
        payload: { departments: movement.departments } as Prisma.InputJsonValue,
        lastSyncedAt: new Date(),
      };
      if (!existing) {
        await this.prisma.financeOmieSettlementMirror.create({
          data: { tenantId, externalSettlementId: movement.externalSettlementId, ...data },
        });
        created += 1;
      } else if (existing.paidAmount?.toString() === data.paidAmount?.toString() && existing.incomplete === data.incomplete) {
        unchanged += 1;
      } else {
        await this.prisma.financeOmieSettlementMirror.update({ where: { id: existing.id }, data });
        updated += 1;
      }
    }
    return { created, updated, unchanged, rejected: Math.max(0, rejected) };
  }

  private async createParticipant(
    tenantId: string,
    documentNumber: string | null,
    name: string | null,
    externalId: string,
    role?: 'supplier' | 'customer',
  ) {
    const suppliers = documentNumber
      ? await this.prisma.supplier.findMany({ where: { tenantId, document: documentNumber }, select: { id: true } })
      : [];
    const customers = documentNumber
      ? await this.prisma.customer.findMany({ where: { tenantId, document: documentNumber }, select: { id: true } })
      : [];
    if (!role) throw new BadRequestException('Informe se o cadastro é fornecedor ou cliente.');
    const sameRole = role === 'supplier' ? suppliers : customers;
    const decision = matchParticipantIdentity({
      externalId,
      documentNumber,
      knownExternalIds: [],
      documents: documentNumber ? { [documentNumber]: sameRole.map((item) => item.id) } : {},
    });
    if (decision === 'ambiguous') throw new ConflictException('CPF/CNPJ corresponde a mais de um cadastro. A identidade fica pendente.');
    if (decision === 'document') {
      await this.linkMapping(tenantId, { mappingKind: role, omieKey: externalId, targetId: sameRole[0].id });
      return { created: false, targetId: sameRole[0].id };
    }
    if (role === 'supplier') {
      const supplier = await this.prisma.supplier.create({
        data: { tenantId, name: (name ?? 'Fornecedor Omie').toUpperCase(), document: documentNumber, tradeName: name },
      });
      await this.linkMapping(tenantId, { mappingKind: 'supplier', omieKey: externalId, targetId: supplier.id, label: name ?? undefined });
      return { created: true, targetId: supplier.id };
    }
    const customer = await this.prisma.customer.create({
      data: { tenantId, name: (name ?? 'Cliente Omie').toUpperCase(), document: documentNumber },
    });
    await this.linkMapping(tenantId, { mappingKind: 'customer', omieKey: externalId, targetId: customer.id, label: name ?? undefined });
    return { created: true, targetId: customer.id };
  }

  private classify(
    mirror: { omieExternalId: string; tituloTipo: string; financeiroLancamentoId: string | null; changeSummary: unknown; normalizedData: unknown },
    mapped: Set<string>,
  ) {
    const data = (mirror.normalizedData ?? {}) as Record<string, unknown>;
    const participantId = text(data.supplierOmieId ?? data.customerOmieId);
    const participantKind = data.supplierOmieId ? 'supplier' : 'customer';
    const completeness = data.settlementCompleteness === 'verified' || data.settlementCompleteness === 'incomplete'
      ? data.settlementCompleteness
      : 'none';
    const classification = data.originalAmount == null || !data.dueDate
      ? 'invalid'
      : classifyMirrorForCanonical({
        linked: Boolean(mirror.financeiroLancamentoId),
        conflict: Boolean(mirror.financeiroLancamentoId && mirror.changeSummary),
        ambiguous: false,
        accountMapped: Boolean(text(data.accountOmieId) && mapped.has(`account:${text(data.accountOmieId)}`)),
        categoryMapped: Boolean(text(data.categoryLabel) && mapped.has(`category:${text(data.categoryLabel)}`)),
        participantMapped: Boolean(participantId && mapped.has(`${participantKind}:${participantId}`)),
        sourceStatus: text(data.statusOmie),
        settlementCompleteness: completeness,
      });
    return {
      externalId: mirror.omieExternalId,
      tituloTipo: mirror.tituloTipo,
      classification,
      documentNumber: data.documentNumber ?? null,
      dueDate: data.dueDate ?? null,
      originalAmount: data.originalAmount ?? null,
      paidAmount: data.paidAmount ?? null,
    };
  }

  private async targetId(tenantId: string, mappingKind: string, omieKey: unknown) {
    const key = text(omieKey);
    if (!key) return null;
    const mapping = await this.prisma.financeOmieEntityMapping.findUnique({
      where: { tenantId_mappingKind_omieKey: { tenantId, mappingKind, omieKey: key } },
    });
    return mapping?.confirmed ? mapping.targetId : null;
  }

  private async assertTarget(tenantId: string, kind: string, targetId: string) {
    const found = kind === 'account'
      ? await this.prisma.financeAccount.findFirst({ where: { id: targetId, tenantId } })
      : kind === 'category'
        ? await this.prisma.financeCategory.findFirst({ where: { id: targetId, tenantId } })
        : kind === 'supplier'
          ? await this.prisma.supplier.findFirst({ where: { id: targetId, tenantId } })
          : kind === 'customer'
            ? await this.prisma.customer.findFirst({ where: { id: targetId, tenantId } })
            : kind === 'department'
              ? await this.prisma.department.findFirst({ where: { id: targetId, tenantId } })
              : null;
    if (!found) throw new BadRequestException('Destino canônico não pertence a esta empresa.');
  }

  private assertResource(resource: string): OmieResource {
    if (!RESOURCES.includes(resource as OmieResource)) throw new BadRequestException('Recurso Omie inválido.');
    return resource as OmieResource;
  }
}

function normalizeProject(row: Record<string, unknown>) {
  const externalId = text(row.codigo);
  if (!externalId) return null;
  return { externalId, name: text(row.nome) ?? externalId, active: row.inativo === 'S' ? false : row.inativo === 'N' ? true : null };
}

function sanitized(row: Record<string, unknown>): Prisma.InputJsonValue {
  const copy = { ...row };
  delete copy.numero_conta_corrente;
  return copy as Prisma.InputJsonValue;
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function text(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return value.trim();
}

function dateOnly(value: string | null): Date | null {
  if (!value) return null;
  const iso = value.includes('/') ? value.split('/').reverse().join('-') : value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return new Date(`${iso}T00:00:00.000Z`);
}

function money(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

function moneyOrNull(value: number | null): Prisma.Decimal | null {
  return value == null ? null : money(value);
}

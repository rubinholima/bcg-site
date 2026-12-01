import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { DEFAULT_REPORT_PRINT_CONFIG, wrapPrintRootDocument } from '@bcg/player-dossier-print';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { FinanceAuditService } from './finance-audit.service';
import { moneyDecimal, moneyToNumber } from './finance-money.util';
import { isoDateOnly } from './finance-operational.logic';
import {
  EXPORT_MAX_ROWS,
  agingBucket,
  applyScenario,
  assertReconciliationAmounts,
  assertRhHandoffSource,
  attributeSettlement,
  cashFlowSeries,
  classifyReconciliationCandidate,
  consolidateCompanies,
  dedupeForecast,
  eliminateIntercompany,
  fileHash,
  guardExportCell,
  outstandingAmount,
  previewStatement,
  rhStatusFeedback,
  rollupCostCenters,
  type CashEvent,
  type DateOrder,
} from './finance-management.logic';

const CARD_EVENTS = ['purchase', 'installment', 'refund', 'adjustment', 'fee', 'interest'];
const OPEN = ['pendente', 'parcial'];

export type ManagementFilters = {
  tenantIds: string[];
  dateFrom?: string;
  dateTo?: string;
  financeAccountId?: string;
  departmentId?: string;
  costCenterId?: string;
  financeCategoryId?: string;
  currency?: string;
  status?: string;
  origin?: string;
  includeForecast?: boolean;
  referenceDate?: string;
};

@Injectable()
export class FinanceManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
    private readonly s3: S3Service,
  ) {}

  async dashboard(filters: ManagementFilters) {
    const today = isoDateOnly(filters.referenceDate ?? new Date().toISOString());
    const [accounts, categories, omie, lastImport] = await Promise.all([
      this.prisma.financeAccount.count({ where: { tenantId: { in: filters.tenantIds }, active: true } }),
      this.prisma.financeCategory.count({ where: { tenantId: { in: filters.tenantIds }, active: true } }),
      this.prisma.financeOmieTenantSyncState.findMany({
        where: { tenantId: { in: filters.tenantIds } },
        select: { tenantId: true, lastSuccessfulSyncAt: true, lastSyncStatus: true },
      }),
      this.prisma.financeBankStatementBatch.findFirst({
        where: { tenantId: { in: filters.tenantIds } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, balanceStatus: true },
      }),
    ]);
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT "currency" AS currency,
        COALESCE(SUM(CASE WHEN "tipo" = 'pagar' AND "status" IN ('pendente','parcial') THEN GREATEST("valor" - "amountSettledTotal", 0) ELSE 0 END), 0) AS "openPay",
        COALESCE(SUM(CASE WHEN "tipo" = 'pagar' AND "status" IN ('pendente','parcial') AND "dueDate" < ${new Date(`${today}T00:00:00.000Z`)} THEN GREATEST("valor" - "amountSettledTotal", 0) ELSE 0 END), 0) AS "overduePay",
        COUNT(*) FILTER (WHERE "tipo" = 'pagar' AND "status" IN ('pendente','parcial') AND "dueDate"::date = ${today}::date) AS "dueTodayPay",
        COALESCE(SUM(CASE WHEN "tipo" = 'receber' AND "status" IN ('pendente','parcial') THEN GREATEST("valor" - "amountSettledTotal", 0) ELSE 0 END), 0) AS "openReceive",
        COALESCE(SUM(CASE WHEN "tipo" = 'receber' AND "status" IN ('pendente','parcial') AND "dueDate" < ${new Date(`${today}T00:00:00.000Z`)} THEN GREATEST("valor" - "amountSettledTotal", 0) ELSE 0 END), 0) AS "overdueReceive"
      FROM "FinanceiroLancamento"
      WHERE "tenantId" IN (${Prisma.join(filters.tenantIds)})
        AND "status" <> 'cancelado'
        AND "transactionKind" <> 'internal_transfer'
        ${filters.currency ? Prisma.sql`AND "currency" = ${filters.currency}` : Prisma.empty}
      GROUP BY "currency"
    `);
    const missingOpening = await this.prisma.financeAccount.count({
      where: { tenantId: { in: filters.tenantIds }, active: true, openingBalance: null, accountType: { in: ['BANK', 'CASH'] } },
    });
    return {
      configuration: accounts === 0 ? 'accounts' : categories === 0 ? 'categories' : 'ready',
      message: accounts === 0
        ? 'Nenhuma conta financeira configurada. As obrigações continuam visíveis. O saldo de caixa fica indisponível.'
        : categories === 0 ? 'Nenhuma categoria financeira configurada.' : null,
      referenceDate: today,
      indicators: rows.map((row) => ({
        currency: String(row.currency),
        openPay: moneyToNumber(moneyDecimal(String(row.openPay))),
        overduePay: moneyToNumber(moneyDecimal(String(row.overduePay))),
        dueTodayPay: Number(row.dueTodayPay ?? 0),
        openReceive: moneyToNumber(moneyDecimal(String(row.openReceive))),
        overdueReceive: moneyToNumber(moneyDecimal(String(row.overdueReceive))),
      })),
      freshness: {
        omie,
        lastBankImportAt: lastImport?.createdAt ?? null,
        verifiedBalanceAvailable: lastImport?.balanceStatus === 'ok',
        missingOpeningBalances: missingOpening,
      },
      charts: await this.chartSeries(filters, today),
      omieIncludedInTotals: false,
    };
  }

  async cashFlow(filters: ManagementFilters) {
    await this.assertBounded(filters);
    const today = isoDateOnly(filters.referenceDate ?? new Date().toISOString());
    const accounts = await this.prisma.financeAccount.findMany({
      where: {
        tenantId: { in: filters.tenantIds },
        active: true,
        ...(filters.financeAccountId ? { id: filters.financeAccountId } : { accountType: { in: ['BANK', 'CASH'] } }),
      },
      select: { id: true, currency: true, openingBalance: true, openingBalanceDate: true, openingBalanceSource: true },
    });
    const settlements = await this.prisma.financeSettlement.findMany({
      where: this.settlementWhere(filters),
      select: {
        settledAt: true,
        finalAmount: true,
        settlementKind: true,
        financeiroLancamento: { select: { tipo: true, currency: true, transactionKind: true } },
      },
    });
    const open = await this.prisma.financeiroLancamento.findMany({
      where: {
        ...this.lancamentoWhere(filters),
        status: { in: OPEN },
        OR: [{ cardEventKind: null }, { cardEventKind: { notIn: CARD_EVENTS } }],
      },
      select: { id: true, tipo: true, currency: true, dueDate: true, valor: true, amountSettledTotal: true, transactionKind: true },
    });
    const statements = await this.prisma.financeCardStatement.findMany({
      where: { tenantId: { in: filters.tenantIds }, status: { not: 'paid' } },
      include: {
        items: { select: { amount: true } },
        payments: { select: { amount: true } },
        financeAccount: { select: { currency: true } },
      },
    });
    const events: CashEvent[] = [];
    for (const settlement of settlements) {
      if (settlement.settlementKind === 'non_cash') continue;
      events.push({
        date: isoDateOnly(settlement.settledAt),
        currency: settlement.financeiroLancamento.currency,
        direction: settlement.financeiroLancamento.tipo === 'receber' ? 'in' : 'out',
        amount: settlement.finalAmount,
        kind: 'actual',
        source: 'settlement',
      });
    }
    for (const row of open) {
      if (row.transactionKind === 'internal_transfer') continue;
      const amount = outstandingAmount(row.valor, row.amountSettledTotal);
      if (amount.lessThanOrEqualTo(0)) continue;
      const date = isoDateOnly(row.dueDate);
      events.push({
        date,
        currency: row.currency,
        direction: row.tipo === 'receber' ? 'in' : 'out',
        amount,
        kind: 'projected',
        source: 'obligation',
        overdue: date < today,
      });
    }
    for (const statement of statements) {
      const items = statement.items.reduce((sum, item) => sum.plus(item.amount), moneyDecimal(0));
      const paid = statement.payments.reduce((sum, item) => sum.plus(item.amount), moneyDecimal(0));
      const left = outstandingAmount(items, paid);
      if (left.lessThanOrEqualTo(0) || !statement.dueDate) continue;
      events.push({
        date: isoDateOnly(statement.dueDate),
        currency: statement.financeAccount.currency,
        direction: 'out',
        amount: left,
        kind: 'projected',
        source: 'card_statement',
        overdue: isoDateOnly(statement.dueDate) < today,
      });
    }
    if (filters.includeForecast) {
      const templates = await this.prisma.financeRecurrenceTemplate.findMany({
        where: { tenantId: { in: filters.tenantIds }, status: 'active', nextOccurrenceDate: { not: null } },
        select: { id: true, amount: true, currency: true, tipo: true, nextOccurrenceDate: true },
      });
      const generated = await this.prisma.financeRecurrenceOccurrence.findMany({
        where: { tenantId: { in: filters.tenantIds }, financeiroLancamentoId: { not: null } },
        select: { occurrenceKey: true },
      });
      const pending = dedupeForecast(
        templates.map((template) => ({
          key: `${template.id}:${isoDateOnly(template.nextOccurrenceDate!)}`,
          amount: template.amount,
          template,
        })),
        generated.map((row) => row.occurrenceKey),
      );
      for (const row of pending) {
        events.push({
          date: isoDateOnly(row.template.nextOccurrenceDate!),
          currency: row.template.currency,
          direction: row.template.tipo === 'receber' ? 'in' : 'out',
          amount: row.amount,
          kind: 'forecast',
          source: 'recurrence_forecast',
        });
      }
    }
    const opening = this.openingFor(accounts, filters.currency);
    const verified = await this.prisma.financeBankStatementBatch.findFirst({
      where: { tenantId: { in: filters.tenantIds }, balanceStatus: 'ok', ...(filters.financeAccountId ? { financeAccountId: filters.financeAccountId } : {}) },
      orderBy: { createdAt: 'desc' },
      select: { closingBalance: true, createdAt: true },
    });
    return {
      simulated: false,
      series: cashFlowSeries({
        events,
        openingBalance: opening?.amount ?? null,
        openingSource: opening?.source ?? null,
        openingDate: opening?.date ?? null,
        verifiedClosing: verified?.closingBalance ?? null,
        verifiedClosingDate: verified ? isoDateOnly(verified.createdAt) : null,
      }),
    };
  }

  scenario(input: { rows: Array<{ id: string; date: string }>; shifts: Record<string, string>; includeForecast: boolean; forecast: Array<{ id: string; date: string }> }) {
    return {
      simulated: true,
      persisted: false,
      rows: applyScenario(input.rows, input.shifts, input.includeForecast, input.forecast),
    };
  }

  async consolidation(tenantIds: string[]) {
    const rows = await this.prisma.financeiroLancamento.findMany({
      where: { tenantId: { in: tenantIds }, status: { not: 'cancelado' }, transactionKind: { not: 'internal_transfer' } },
      select: { id: true, tenantId: true, currency: true, tipo: true, valor: true, amountSettledTotal: true, status: true },
      take: EXPORT_MAX_ROWS + 1,
    });
    if (rows.length > EXPORT_MAX_ROWS) throw new BadRequestException('Refine o período. A consolidação passou do limite explícito de linhas.');
    const open = rows.filter((row) => OPEN.includes(row.status));
    const comparison = consolidateCompanies(
      open.map((row) => ({ tenantId: row.tenantId, currency: row.currency, amount: outstandingAmount(row.valor, row.amountSettledTotal) })),
      tenantIds,
    );
    const links = await this.prisma.financeIntercompanyLink.findMany({
      where: { tenantId: { in: tenantIds }, active: true },
      select: { sourceLancamentoId: true, counterpartyLancamentoId: true, active: true },
    });
    const effect = eliminateIntercompany(
      open.map((row) => ({ id: row.id, tenantId: row.tenantId, currency: row.currency, amount: outstandingAmount(row.valor, row.amountSettledTotal) })),
      links,
    );
    return {
      companies: comparison.companies,
      eliminatedIds: effect.eliminatedIds,
      limitation: effect.limitation,
      statutory: false,
    };
  }

  async costCenterReport(filters: ManagementFilters) {
    const lines = await this.prisma.financeAllocationLine.findMany({
      where: {
        tenantId: { in: filters.tenantIds },
        ...(filters.costCenterId ? { costCenterId: filters.costCenterId } : {}),
        financeiroLancamento: this.lancamentoWhere(filters),
      },
      include: { costCenter: { select: { id: true, parentId: true, name: true, code: true } } },
      take: EXPORT_MAX_ROWS + 1,
    });
    if (lines.length > EXPORT_MAX_ROWS) throw new BadRequestException('Refine os filtros do centro de custo.');
    const centers = await this.prisma.financeCostCenter.findMany({
      where: { tenantId: { in: filters.tenantIds } },
      select: { id: true, parentId: true },
    });
    const direct = new Map<string, Prisma.Decimal>();
    for (const line of lines) {
      if (!line.costCenterId) continue;
      direct.set(line.costCenterId, (direct.get(line.costCenterId) ?? moneyDecimal(0)).plus(line.amount));
    }
    const rolled = rollupCostCenters(centers.map((center) => ({ id: center.id, parentId: center.parentId, amount: direct.get(center.id) ?? 0 })));
    const unallocated = await this.prisma.financeiroLancamento.count({
      where: { ...this.lancamentoWhere(filters), allocationLines: { none: {} }, transactionKind: { not: 'internal_transfer' } },
    });
    return { ...rolled, unallocatedCount: unallocated, currenciesSeparated: true };
  }

  async attributePartial(tenantId: string, lancamentoId: string, settledAmount: number) {
    const lanc = await this.prisma.financeiroLancamento.findFirst({
      where: { id: lancamentoId, tenantId },
      include: { allocationLines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!lanc) throw new NotFoundException('Lançamento não encontrado.');
    return attributeSettlement(lanc.valor, lanc.allocationLines.map((line) => ({ id: line.id, amount: line.amount })), settledAmount)
      .map((line) => ({ ...line, amount: moneyToNumber(line.amount) }));
  }

  async previewBank(input: {
    tenantId: string;
    financeAccountId: string;
    filename: string;
    buffer: Buffer;
    dateOrder?: DateOrder | null;
    mapping?: { date: string; description?: string; amount?: string; debit?: string; credit?: string; postingDate?: string; externalId?: string; fitId?: string; balance?: string; currency?: string };
    fileCurrency?: string | null;
    openingBalance?: string | null;
    closingBalance?: string | null;
  }) {
    const account = await this.ownedAccount(input.tenantId, input.financeAccountId);
    const existing = await this.prisma.financeBankMovement.findMany({
      where: { tenantId: input.tenantId, financeAccountId: account.id },
      select: { sourceKey: true, softFingerprint: true },
    });
    const preview = previewStatement({
      filename: input.filename,
      buffer: input.buffer,
      accountCurrency: account.currency,
      fileCurrency: input.fileCurrency,
      dateOrder: input.dateOrder,
      mapping: input.mapping,
      existingSourceKeys: existing.map((row) => row.sourceKey),
      existingFingerprints: existing.map((row) => row.softFingerprint),
      openingBalance: input.openingBalance,
      closingBalance: input.closingBalance,
    });
    return {
      ...preview,
      credits: moneyToNumber(preview.credits),
      debits: moneyToNumber(preview.debits),
      openingBalance: preview.openingBalance ? moneyToNumber(preview.openingBalance) : null,
      closingBalance: preview.closingBalance ? moneyToNumber(preview.closingBalance) : null,
      valid: preview.valid.map((row) => ({ ...row, amount: moneyToNumber(row.amount), signed: moneyToNumber(row.signed) })),
      createsCanonicalEntries: false,
    };
  }

  async confirmBank(input: Parameters<FinanceManagementService['previewBank']>[0], actorUserId?: string | null) {
    const preview = await this.previewBank(input);
    const account = await this.ownedAccount(input.tenantId, input.financeAccountId);
    const uploaded = await this.s3.uploadFinancePrivateFile(input.buffer, input.tenantId, input.filename);
    const hash = fileHash(input.buffer);
    const parsed = previewStatement({
      filename: input.filename,
      buffer: input.buffer,
      accountCurrency: account.currency,
      fileCurrency: input.fileCurrency,
      dateOrder: input.dateOrder,
      mapping: input.mapping,
      openingBalance: input.openingBalance,
      closingBalance: input.closingBalance,
    });
    const existingKeys = new Set((await this.prisma.financeBankMovement.findMany({
      where: { tenantId: input.tenantId, financeAccountId: account.id, sourceKey: { in: parsed.valid.map((row) => row.sourceKey) } },
      select: { sourceKey: true },
    })).map((row) => row.sourceKey));
    const batch = await this.prisma.financeBankStatementBatch.create({
      data: {
        tenantId: input.tenantId,
        financeAccountId: account.id,
        sourceFormat: parsed.format,
        fileName: input.filename,
        fileKey: uploaded.key,
        fileHash: hash,
        currency: account.currency,
        rowCount: parsed.valid.length + parsed.invalid.length,
        validCount: parsed.valid.length,
        invalidCount: parsed.invalid.length,
        duplicateCount: parsed.valid.filter((row) => existingKeys.has(row.sourceKey)).length,
        openingBalance: parsed.openingBalance,
        closingBalance: parsed.closingBalance,
        balanceStatus: parsed.balanceStatus,
        importedByUserId: actorUserId ?? null,
      },
    });
    const fresh = parsed.valid.filter((row) => !existingKeys.has(row.sourceKey));
    if (fresh.length) {
      await this.prisma.financeBankMovement.createMany({
        data: fresh.map((row) => ({
          tenantId: input.tenantId,
          batchId: batch.id,
          financeAccountId: account.id,
          sourceKey: row.sourceKey,
          externalId: row.externalId,
          fitId: row.fitId,
          softFingerprint: row.softFingerprint,
          txnDate: new Date(`${row.date}T00:00:00.000Z`),
          description: row.description,
          direction: row.direction,
          amount: row.amount,
          currency: account.currency,
          runningBalance: row.balance,
          sourceRow: row.raw,
          reviewStatus: preview.possibleDuplicates.includes(row.sourceKey) ? 'possible_duplicate' : 'clear',
        })),
      });
    }
    await this.audit.log({
      tenantId: input.tenantId,
      eventType: 'bank_statement_imported',
      actorUserId: actorUserId ?? null,
      metadata: { batchId: batch.id, valid: fresh.length, duplicates: batch.duplicateCount, balanceStatus: parsed.balanceStatus },
    });
    return { batchId: batch.id, imported: fresh.length, duplicates: batch.duplicateCount, balanceStatus: parsed.balanceStatus };
  }

  async reconciliationWorkspace(tenantId: string, financeAccountId: string) {
    const [movements, settlements] = await Promise.all([
      this.prisma.financeBankMovement.findMany({
        where: { tenantId, financeAccountId },
        orderBy: { txnDate: 'desc' },
        take: 100,
        include: { reconciliations: { where: { status: 'confirmed' }, select: { id: true, amount: true, settlementId: true } } },
      }),
      this.prisma.financeSettlement.findMany({
        where: {
          tenantId,
          settlementKind: 'monetary',
          reversedAt: null,
          actualFinanceAccountId: financeAccountId,
        },
        orderBy: { settledAt: 'desc' },
        take: 100,
        include: {
          financeiroLancamento: { select: { id: true, descricao: true, tipo: true, currency: true, cardEventKind: true } },
          bankReconciliations: { where: { status: 'confirmed' }, select: { amount: true } },
        },
      }),
    ]);
    const suggestions = movements.slice(0, 40).flatMap((movement) => {
      const used = movement.reconciliations.reduce((sum, row) => sum.plus(row.amount), moneyDecimal(0));
      const remaining = outstandingAmount(movement.amount, used);
      return settlements.slice(0, 40).map((settlement) => {
        const settledUsed = settlement.bankReconciliations.reduce((sum, row) => sum.plus(row.amount), moneyDecimal(0));
        const settlementLeft = outstandingAmount(settlement.finalAmount, settledUsed);
        const level = classifyReconciliationCandidate({
          sameAccount: true,
          sameCurrency: settlement.financeiroLancamento.currency === movement.currency,
          sameDirection: (movement.direction === 'debit' && settlement.financeiroLancamento.tipo === 'pagar') || (movement.direction === 'credit' && settlement.financeiroLancamento.tipo === 'receber'),
          exactAmount: remaining.equals(settlementLeft) && remaining.greaterThan(0),
          exactDate: isoDateOnly(movement.txnDate) === isoDateOnly(settlement.settledAt),
          verifiedReference: Boolean(movement.fitId && settlement.referenceNotes && settlement.referenceNotes.includes(movement.fitId)),
          settlementKind: 'monetary',
          cardPurchase: CARD_EVENTS.includes(settlement.financeiroLancamento.cardEventKind ?? ''),
        });
        return level === 'none' || level === 'excluded' ? null : {
          movementId: movement.id,
          settlementId: settlement.id,
          level,
          amount: moneyToNumber(remaining.lessThan(settlementLeft) ? remaining : settlementLeft),
        };
      }).filter(Boolean);
    });
    return {
      movements: movements.map((row) => {
        const used = row.reconciliations.reduce((sum, item) => sum.plus(item.amount), moneyDecimal(0));
        return { id: row.id, date: isoDateOnly(row.txnDate), description: row.description, direction: row.direction, amount: moneyToNumber(row.amount), remaining: moneyToNumber(outstandingAmount(row.amount, used)), reviewStatus: row.reviewStatus, reconciliations: row.reconciliations.map((item) => ({ id: item.id, amount: moneyToNumber(item.amount), settlementId: item.settlementId })) };
      }),
      settlements: settlements.map((row) => {
        const used = row.bankReconciliations.reduce((sum, item) => sum.plus(item.amount), moneyDecimal(0));
        return { id: row.id, lancamentoId: row.financeiroLancamento.id, description: row.financeiroLancamento.descricao, amount: moneyToNumber(row.finalAmount), remaining: moneyToNumber(outstandingAmount(row.finalAmount, used)) };
      }),
      suggestions,
      automaticConfirmation: false,
    };
  }

  async confirmReconciliation(tenantId: string, movementId: string, allocations: Array<{ settlementId: string; amount: number }>, actorUserId?: string | null, reason?: string) {
    const movement = await this.prisma.financeBankMovement.findFirst({
      where: { id: movementId, tenantId },
      include: { reconciliations: { where: { status: 'confirmed' } } },
    });
    if (!movement) throw new NotFoundException('Movimento bancário não encontrado.');
    const settlements = await this.prisma.financeSettlement.findMany({
      where: { tenantId, id: { in: allocations.map((line) => line.settlementId) }, settlementKind: 'monetary', reversedAt: null },
      include: { financeiroLancamento: true, bankReconciliations: { where: { status: 'confirmed' } } },
    });
    if (settlements.length !== allocations.length) throw new BadRequestException('Baixa monetária elegível não encontrada.');
    for (const line of allocations) {
      const settlement = settlements.find((row) => row.id === line.settlementId);
      if (!settlement) throw new BadRequestException('Baixa monetária elegível não encontrada.');
      const left = outstandingAmount(settlement.finalAmount, settlement.bankReconciliations.reduce((sum, row) => sum.plus(row.amount), moneyDecimal(0)));
      if (moneyDecimal(line.amount).greaterThan(left)) throw new BadRequestException('Baixa já conciliada além do saldo.');
    }
    const used = movement.reconciliations.reduce((sum, row) => sum.plus(row.amount), moneyDecimal(0));
    assertReconciliationAmounts({
      movementRemaining: outstandingAmount(movement.amount, used),
      settlementRemaining: settlements.reduce((sum, settlement) => sum.plus(outstandingAmount(settlement.finalAmount, settlement.bankReconciliations.reduce((inner, row) => inner.plus(row.amount), moneyDecimal(0)))), moneyDecimal(0)),
      allocations,
    });
    for (const settlement of settlements) {
      if (settlement.actualFinanceAccountId !== movement.financeAccountId) throw new BadRequestException('Conta da baixa difere do movimento.');
      if (settlement.financeiroLancamento.currency !== movement.currency) throw new BadRequestException('Moeda da baixa difere do movimento.');
      if (CARD_EVENTS.includes(settlement.financeiroLancamento.cardEventKind ?? '') && settlement.financeiroLancamento.cardEventKind !== null) {
        throw new BadRequestException('Compra de cartão não é saída bancária imediata.');
      }
    }
    await this.prisma.$transaction(allocations.map((line) => this.prisma.financeBankReconciliation.create({
      data: {
        tenantId,
        movementId,
        settlementId: line.settlementId,
        amount: moneyDecimal(line.amount),
        reason: reason?.trim() || null,
        confirmedByUserId: actorUserId ?? null,
      },
    })));
    await this.audit.log({
      tenantId,
      eventType: 'bank_reconciliation_confirmed',
      actorUserId: actorUserId ?? null,
      metadata: { movementId, allocations, paymentCreated: false },
    });
    return { ok: true, paymentCreated: false };
  }

  async reverseReconciliation(tenantId: string, reconciliationId: string, reason: string, actorUserId?: string | null) {
    if (!reason.trim()) throw new BadRequestException('Informe o motivo do estorno da conciliação.');
    const row = await this.prisma.financeBankReconciliation.findFirst({ where: { id: reconciliationId, tenantId, status: 'confirmed' } });
    if (!row) throw new NotFoundException('Conciliação não encontrada.');
    await this.prisma.financeBankReconciliation.update({
      where: { id: row.id },
      data: { status: 'reversed', reversedAt: new Date(), reversedByUserId: actorUserId ?? null, reversalReason: reason.trim() },
    });
    await this.audit.log({
      tenantId,
      eventType: 'bank_reconciliation_reversed',
      actorUserId: actorUserId ?? null,
      metadata: { reconciliationId, settlementPreserved: true },
    });
    return { ok: true, settlementPreserved: true };
  }

  async prepareFromMovement(tenantId: string, movementId: string, kind: 'expense' | 'receipt' | 'fee', actorUserId?: string | null) {
    const movement = await this.prisma.financeBankMovement.findFirst({ where: { id: movementId, tenantId } });
    if (!movement) throw new NotFoundException('Movimento bancário não encontrado.');
    const sourceId = movement.id;
    const existing = await this.prisma.financeiroLancamento.findFirst({
      where: { tenantId, sourceModule: 'financeiro', sourceType: 'bank_movement', sourceId },
    });
    if (existing) return { lancamentoId: existing.id, created: false };
    const created = await this.prisma.financeiroLancamento.create({
      data: {
        tenantId,
        tipo: kind === 'receipt' ? 'receber' : 'pagar',
        status: 'pendente',
        descricao: movement.description,
        valor: movement.amount,
        originalAmount: movement.amount,
        currency: movement.currency,
        dueDate: movement.txnDate,
        financeAccountId: movement.financeAccountId,
        recordOrigin: 'manual_cup360',
        transactionKind: 'operating_expense',
        sourceModule: 'financeiro',
        sourceType: 'bank_movement',
        sourceId,
        createdByUserId: actorUserId ?? null,
      },
    });
    await this.audit.log({
      tenantId,
      financeiroLancamentoId: created.id,
      eventType: 'bank_movement_prepared',
      actorUserId: actorUserId ?? null,
      metadata: { movementId, settlementCreated: false },
    });
    return { lancamentoId: created.id, created: true, settlementCreated: false };
  }

  async submitRhHandoff(input: {
    tenantId: string;
    sourceModule: string;
    sourceType: string;
    sourceId: string;
    sourceVersion?: string;
    sourceStatus: string;
    approvedAmount: number;
    amount: number;
    currency?: string;
    dueDate: string;
    competenceDate?: string | null;
    beneficiaryLabel: string;
    financeCategoryId?: string | null;
    costCenterId?: string | null;
  }, actorUserId?: string | null) {
    const amount = assertRhHandoffSource({ status: input.sourceStatus, amount: input.amount, approvedAmount: input.approvedAmount });
    const row = await this.prisma.financeRhHandoff.create({
      data: {
        tenantId: input.tenantId,
        sourceModule: input.sourceModule,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceVersion: input.sourceVersion || '1',
        amount,
        currency: input.currency || 'BRL',
        dueDate: new Date(`${isoDateOnly(input.dueDate)}T00:00:00.000Z`),
        competenceDate: input.competenceDate ? new Date(`${isoDateOnly(input.competenceDate)}T00:00:00.000Z`) : null,
        beneficiaryLabel: input.beneficiaryLabel.trim(),
        financeCategoryId: input.financeCategoryId || null,
        costCenterId: input.costCenterId || null,
        submittedByUserId: actorUserId ?? null,
      },
    });
    await this.audit.log({
      tenantId: input.tenantId,
      eventType: 'rh_handoff_submitted',
      actorUserId: actorUserId ?? null,
      metadata: { handoffId: row.id, sourceId: input.sourceId, sourceVersion: row.sourceVersion },
    });
    return { id: row.id, ...rhStatusFeedback({ status: row.status, amount: row.amount, currency: row.currency, dueDate: isoDateOnly(row.dueDate), lancamentoStatus: null }) };
  }

  async reviewRhHandoff(tenantId: string, id: string, decision: 'accept' | 'return', actorUserId?: string | null, reason?: string, costCenterId?: string | null) {
    const row = await this.prisma.financeRhHandoff.findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Handoff não encontrado.');
    if (row.status === 'accepted') throw new BadRequestException('Handoff já aceito. A obrigação existente não será reescrita.');
    if (decision === 'return') {
      if (!reason?.trim()) throw new BadRequestException('Informe o motivo da devolução.');
      await this.prisma.financeRhHandoff.update({ where: { id }, data: { status: 'returned', returnReason: reason.trim(), reviewedByUserId: actorUserId ?? null } });
      await this.audit.log({ tenantId, eventType: 'rh_handoff_returned', actorUserId, metadata: { handoffId: id } });
      return { status: 'returned' };
    }
    const sourceId = `${row.sourceModule}:${row.sourceType}:${row.sourceId}:${row.sourceVersion}`;
    const existing = await this.prisma.financeiroLancamento.findFirst({
      where: { tenantId, sourceModule: 'rh_handoff', sourceType: 'finance_rh_handoff', sourceId },
    });
    const lanc = existing ?? await this.prisma.financeiroLancamento.create({
      data: {
        tenantId,
        tipo: 'pagar',
        status: 'pendente',
        descricao: row.beneficiaryLabel,
        valor: row.amount,
        originalAmount: row.amount,
        currency: row.currency,
        dueDate: row.dueDate,
        competenceDate: row.competenceDate,
        financeCategoryId: row.financeCategoryId,
        recordOrigin: 'cup360_module',
        transactionKind: 'operating_expense',
        sourceModule: 'rh_handoff',
        sourceType: 'finance_rh_handoff',
        sourceId,
        createdByUserId: actorUserId ?? null,
      },
    });
    if (costCenterId && !existing) {
      await this.prisma.financeAllocationLine.create({
        data: { tenantId, financeiroLancamentoId: lanc.id, costCenterId, amount: row.amount, allocationMode: 'amount' },
      });
    }
    await this.prisma.financeRhHandoff.update({
      where: { id },
      data: { status: 'accepted', financeiroLancamentoId: lanc.id, reviewedByUserId: actorUserId ?? null, ...(costCenterId ? { costCenterId } : {}) },
    });
    await this.audit.log({
      tenantId,
      financeiroLancamentoId: lanc.id,
      eventType: 'rh_handoff_accepted',
      actorUserId,
      metadata: { handoffId: id, paid: false },
    });
    return { status: 'accepted', lancamentoId: lanc.id, paid: false };
  }

  async rhFeedback(tenantId: string, id: string) {
    const row = await this.prisma.financeRhHandoff.findFirst({ where: { id, tenantId } });
    if (!row) throw new NotFoundException('Handoff não encontrado.');
    const lanc = row.financeiroLancamentoId
      ? await this.prisma.financeiroLancamento.findFirst({ where: { id: row.financeiroLancamentoId, tenantId }, select: { status: true } })
      : null;
    return rhStatusFeedback({
      status: row.status,
      amount: row.amount,
      currency: row.currency,
      dueDate: isoDateOnly(row.dueDate),
      lancamentoStatus: lanc?.status ?? null,
    });
  }

  async export(filters: ManagementFilters, format: 'csv' | 'xlsx' | 'html', title: string) {
    const report = await this.costCenterReport(filters);
    const rows = Object.entries(report.direct).map(([id, amount]) => ({ id, amount: String(amount) }));
    if (rows.length > EXPORT_MAX_ROWS) throw new BadRequestException('Exportação interrompida: limite explícito atingido.');
    const safe = rows.map((row) => ({ Centro: guardExportCell(row.id), Valor: row.amount }));
    if (format === 'csv') {
      const header = 'Centro;Valor';
      const body = safe.map((row) => `${row.Centro};${row.Valor}`).join('\n');
      return { contentType: 'text/csv; charset=utf-8', body: `\uFEFF${header}\n${body}`, filename: 'centros-de-custo.csv' };
    }
    if (format === 'xlsx') {
      const sheet = XLSX.utils.json_to_sheet(safe);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Relatorio');
      return { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer, filename: 'centros-de-custo.xlsx' };
    }
    const html = wrapPrintRootDocument({
      title,
      styles: '',
      headerHtml: `<h1>${title}</h1>`,
      metaHtml: `<p>${filters.dateFrom ?? ''} ${filters.dateTo ?? ''} · ${filters.currency ?? 'moeda da origem'}</p>`,
      bodyHtml: `<table><thead><tr><th>Centro</th><th>Valor</th></tr></thead><tbody>${safe.map((row) => `<tr><td>${row.Centro}</td><td>${row.Valor}</td></tr>`).join('')}</tbody></table><p>Total da empresa: ${report.companyTotal}</p>`,
      footerHtml: '<p>Relatório operacional. Não é demonstração contábil formal.</p>',
      config: { ...DEFAULT_REPORT_PRINT_CONFIG, orientation: 'landscape' },
    });
    return { contentType: 'text/html; charset=utf-8', body: html, filename: 'centros-de-custo.html' };
  }

  async setOpeningBalance(tenantId: string, financeAccountId: string, amount: number, date: string, actorUserId?: string | null) {
    const account = await this.ownedAccount(tenantId, financeAccountId);
    await this.prisma.financeAccount.update({
      where: { id: account.id },
      data: { openingBalance: moneyDecimal(amount), openingBalanceDate: new Date(`${isoDateOnly(date)}T00:00:00.000Z`), openingBalanceSource: 'manual' },
    });
    await this.audit.log({ tenantId, eventType: 'opening_balance_set', actorUserId, metadata: { financeAccountId, source: 'manual' } });
    return { source: 'manual', date: isoDateOnly(date) };
  }

  private async chartSeries(filters: ManagementFilters, today: string) {
    const grouped = await this.prisma.financeiroLancamento.groupBy({
      by: ['financeCategoryId', 'currency', 'tipo'],
      where: this.lancamentoWhere(filters),
      _sum: { valor: true },
      orderBy: { financeCategoryId: 'asc' },
      take: 12,
    });
    const agingRows = await this.prisma.financeiroLancamento.findMany({
      where: { ...this.lancamentoWhere(filters), status: { in: OPEN } },
      select: { dueDate: true, tipo: true, currency: true, valor: true, amountSettledTotal: true },
      take: EXPORT_MAX_ROWS,
    });
    const aging: Record<string, number> = {};
    for (const row of agingRows) {
      const bucket = `${row.tipo}:${agingBucket(isoDateOnly(row.dueDate), today)}`;
      aging[bucket] = (aging[bucket] ?? 0) + moneyToNumber(outstandingAmount(row.valor, row.amountSettledTotal));
    }
    return {
      categories: grouped.map((row) => ({ categoryId: row.financeCategoryId, currency: row.currency, tipo: row.tipo, amount: moneyToNumber(row._sum.valor ?? moneyDecimal(0)) })),
      aging,
    };
  }

  private openingFor(accounts: Array<{ currency: string; openingBalance: Prisma.Decimal | null; openingBalanceDate: Date | null; openingBalanceSource: string | null }>, currency?: string) {
    const scoped = accounts.filter((account) => !currency || account.currency === currency);
    if (!scoped.length || scoped.some((account) => account.openingBalance == null)) return null;
    const amount = scoped.reduce((sum, account) => sum.plus(account.openingBalance ?? 0), moneyDecimal(0));
    return { amount, source: 'manual' as const, date: scoped[0].openingBalanceDate ? isoDateOnly(scoped[0].openingBalanceDate) : null };
  }

  private lancamentoWhere(filters: ManagementFilters): Prisma.FinanceiroLancamentoWhereInput {
    const from = filters.dateFrom ? new Date(`${isoDateOnly(filters.dateFrom)}T00:00:00.000Z`) : undefined;
    const to = filters.dateTo ? new Date(`${isoDateOnly(filters.dateTo)}T23:59:59.999Z`) : undefined;
    return {
      tenantId: { in: filters.tenantIds },
      status: filters.status ? filters.status : { not: 'cancelado' },
      ...(filters.currency ? { currency: filters.currency } : {}),
      ...(filters.financeAccountId ? { financeAccountId: filters.financeAccountId } : {}),
      ...(filters.financeCategoryId ? { financeCategoryId: filters.financeCategoryId } : {}),
      ...(filters.origin ? { recordOrigin: filters.origin } : {}),
      ...(filters.costCenterId ? { allocationLines: { some: { costCenterId: filters.costCenterId } } } : {}),
      ...(filters.departmentId ? { allocationLines: { some: { OR: [{ departmentId: filters.departmentId }, { costCenter: { departmentId: filters.departmentId } }] } } } : {}),
      ...(from || to ? { dueDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    };
  }

  private settlementWhere(filters: ManagementFilters): Prisma.FinanceSettlementWhereInput {
    const from = filters.dateFrom ? new Date(`${isoDateOnly(filters.dateFrom)}T00:00:00.000Z`) : undefined;
    const to = filters.dateTo ? new Date(`${isoDateOnly(filters.dateTo)}T23:59:59.999Z`) : undefined;
    return {
      tenantId: { in: filters.tenantIds },
      settlementKind: 'monetary',
      reversedAt: null,
      actualFinanceAccountId: filters.financeAccountId ? filters.financeAccountId : { not: null },
      ...(from || to ? { settledAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    };
  }

  private async ownedAccount(tenantId: string, financeAccountId: string) {
    const account = await this.prisma.financeAccount.findFirst({ where: { id: financeAccountId, tenantId, active: true } });
    if (!account) throw new NotFoundException('Conta financeira não encontrada nesta empresa.');
    return account;
  }

  private async assertBounded(filters: ManagementFilters) {
    const count = await this.prisma.financeiroLancamento.count({ where: this.lancamentoWhere(filters) });
    if (count > EXPORT_MAX_ROWS) throw new BadRequestException('Refine os filtros. O período passou do limite explícito de linhas.');
  }
}

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { DEFAULT_REPORT_PRINT_CONFIG, wrapPrintRootDocument } from '@bcg/player-dossier-print';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceAuditService } from './finance-audit.service';
import { FinanceManagementService, type ManagementFilters } from './finance-management.service';
import { moneyDecimal, moneyToNumber } from './finance-money.util';
import { isoDateOnly } from './finance-operational.logic';
import { sumPayrollClosingFinancialTotal } from '../rh/payroll-finance-projection.util';
import { agingBucket, EXPORT_MAX_ROWS, guardExportCell, outstandingAmount, statementColumnHeaders } from './finance-management.logic';
import { type CashGrain, type CashPoint, exportLimitMessage, FINANCE_REPORT_CATALOG, groupCash, reportByKey, simulateDates } from './finance-completion.logic';

const OPEN = ['pendente', 'parcial'];
const CARD_EVENTS = ['purchase', 'installment', 'refund', 'adjustment', 'fee', 'interest'];
const PAGE = 50;

@Injectable()
export class FinanceCompletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
    private readonly management: FinanceManagementService,
  ) {}

  async operationalDashboard(filters: ManagementFilters) {
    const today = isoDateOnly(filters.referenceDate ?? new Date().toISOString());
    const base = this.where(filters);
    const open = { ...base, status: { in: OPEN } };
    const [panel, pay, receive, documents, approvals, conflicts, movements, nonCash, transfers, cards, accounts, openingMissing, lastImport] = await Promise.all([
      this.management.dashboard(filters),
      this.prisma.financeiroLancamento.findMany({ where: { ...open, tipo: 'pagar', transactionKind: { not: 'internal_transfer' } }, select: { valor: true, amountSettledTotal: true, dueDate: true, currency: true, financeCategoryId: true, tenantId: true, financeAccountId: true }, take: EXPORT_MAX_ROWS + 1 }),
      this.prisma.financeiroLancamento.findMany({ where: { ...open, tipo: 'receber', transactionKind: { not: 'internal_transfer' } }, select: { valor: true, amountSettledTotal: true, dueDate: true, currency: true }, take: EXPORT_MAX_ROWS + 1 }),
      this.prisma.financeiroLancamento.count({ where: { ...base, documents: { none: {} }, status: { not: 'cancelado' } } }),
      this.prisma.financeiroLancamento.count({ where: { ...open, approvedAt: null } }),
      this.prisma.financeOmieMirrorRecord.count({ where: { tenantId: { in: filters.tenantIds }, OR: [{ omieReconciliationState: 'DIFFERENCE' }, { matchLevel: 'CONFLICT' }] } }),
      this.prisma.financeBankMovement.count({ where: { tenantId: { in: filters.tenantIds }, reconciliations: { none: { status: 'confirmed' } } } }),
      this.prisma.financeSettlement.aggregate({ where: { tenantId: { in: filters.tenantIds }, settlementKind: 'non_cash', reversedAt: null, ...(filters.currency ? { financeiroLancamento: { currency: filters.currency } } : {}) }, _sum: { finalAmount: true }, _count: true }),
      this.prisma.financeiroLancamento.aggregate({ where: { ...base, transactionKind: 'internal_transfer' }, _sum: { valor: true }, _count: true }),
      this.prisma.financeCardStatement.count({ where: { tenantId: { in: filters.tenantIds }, status: { not: 'paid' } } }),
      this.prisma.financeAccount.count({ where: { tenantId: { in: filters.tenantIds }, active: true } }),
      this.prisma.financeAccount.count({ where: { tenantId: { in: filters.tenantIds }, active: true, accountType: { in: ['BANK', 'CASH'] }, openingBalance: null } }),
      this.prisma.financeBankStatementBatch.findFirst({ where: { tenantId: { in: filters.tenantIds } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true, balanceStatus: true } }),
    ]);
    const capped = pay.length > EXPORT_MAX_ROWS || receive.length > EXPORT_MAX_ROWS;
    const payRows = pay.slice(0, EXPORT_MAX_ROWS);
    const receiveRows = receive.slice(0, EXPORT_MAX_ROWS);
    const sumOpen = (rows: Array<{ currency: string; dueDate: Date; valor: Prisma.Decimal; amountSettledTotal: Prisma.Decimal }>, pred: (date: string) => boolean) => {
      const by = new Map<string, { amount: Prisma.Decimal; count: number }>();
      for (const row of rows) {
        const date = isoDateOnly(row.dueDate);
        if (!pred(date)) continue;
        const current = by.get(row.currency) ?? { amount: moneyDecimal(0), count: 0 };
        current.amount = current.amount.plus(outstandingAmount(row.valor, row.amountSettledTotal));
        current.count += 1;
        by.set(row.currency, current);
      }
      return by;
    };
    const currencies = new Set<string>([...payRows.map((row) => row.currency), ...receiveRows.map((row) => row.currency)]);
    const moneyScope = filters.currency ? { currency: filters.currency } : null;
    const actualPay = moneyScope
      ? await this.prisma.financeSettlement.aggregate({ where: { tenantId: { in: filters.tenantIds }, settlementKind: 'monetary', reversedAt: null, financeiroLancamento: { tipo: 'pagar', ...moneyScope } }, _sum: { finalAmount: true }, _count: true })
      : null;
    const actualReceive = moneyScope
      ? await this.prisma.financeSettlement.aggregate({ where: { tenantId: { in: filters.tenantIds }, settlementKind: 'monetary', reversedAt: null, financeiroLancamento: { tipo: 'receber', ...moneyScope } }, _sum: { finalAmount: true }, _count: true })
      : null;
    const actualPayCount = actualPay?._count ?? await this.prisma.financeSettlement.count({ where: { tenantId: { in: filters.tenantIds }, settlementKind: 'monetary', reversedAt: null, financeiroLancamento: { tipo: 'pagar' } } });
    const actualReceiveCount = actualReceive?._count ?? await this.prisma.financeSettlement.count({ where: { tenantId: { in: filters.tenantIds }, settlementKind: 'monetary', reversedAt: null, financeiroLancamento: { tipo: 'receber' } } });
    const openPay = sumOpen(payRows, () => true);
    const overduePay = sumOpen(payRows, (date) => date < today);
    const dueTodayPay = sumOpen(payRows, (date) => date === today);
    const upcomingPay = sumOpen(payRows, (date) => date > today);
    const openReceive = sumOpen(receiveRows, () => true);
    const overdueReceive = sumOpen(receiveRows, (date) => date < today);
    const expectedReceive = sumOpen(receiveRows, (date) => date >= today);
    const indicators = [...currencies].sort().flatMap((currency) => [
      this.indicator('open_pay', 'Contas a pagar em aberto', currency, openPay),
      this.indicator('overdue_pay', 'Contas a pagar vencidas', currency, overduePay),
      this.indicator('due_today_pay', 'Contas a pagar de hoje', currency, dueTodayPay),
      this.indicator('upcoming_pay', 'Pagamentos a vencer', currency, upcomingPay),
      this.indicator('open_receive', 'Contas a receber em aberto', currency, openReceive),
      this.indicator('overdue_receive', 'Contas a receber vencidas', currency, overdueReceive),
      this.indicator('expected_receipts', 'Recebimentos previstos', currency, expectedReceive),
    ]).filter((row) => row.count > 0 || row.amount !== 0);
    const reconciled = await this.prisma.financeBankMovement.count({ where: { tenantId: { in: filters.tenantIds }, reconciliations: { some: { status: 'confirmed' } } } });
    const categoryIds = [...new Set(payRows.map((row) => row.financeCategoryId).filter(Boolean))] as string[];
    const categories = categoryIds.length ? await this.prisma.financeCategory.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true } }) : [];
    const categoryName = new Map(categories.map((row) => [row.id, row.name]));
    return {
      ...panel,
      omieIncludedInTotals: false,
      capped,
      indicators: [
        ...indicators,
        { key: 'actual_payments', label: 'Pagamentos realizados', currency: filters.currency ?? null, amount: actualPay ? moneyToNumber(actualPay._sum.finalAmount ?? moneyDecimal(0)) : null, count: actualPayCount },
        { key: 'actual_receipts', label: 'Recebimentos realizados', currency: filters.currency ?? null, amount: actualReceive ? moneyToNumber(actualReceive._sum.finalAmount ?? moneyDecimal(0)) : null, count: actualReceiveCount },
        { key: 'non_cash', label: 'Baixas não caixa', currency: filters.currency ?? null, amount: filters.currency ? moneyToNumber(nonCash._sum.finalAmount ?? moneyDecimal(0)) : null, count: nonCash._count },
        { key: 'transfers', label: 'Transferências internas', currency: filters.currency ?? null, amount: filters.currency ? moneyToNumber(transfers._sum.valor ?? moneyDecimal(0)) : null, count: transfers._count },
        { key: 'card_obligations', label: 'Obrigações de cartão', currency: filters.currency ?? 'mista', amount: null, count: cards },
        { key: 'unreconciled_movements', label: 'Movimentos sem conciliação', currency: null, amount: null, count: movements },
        { key: 'missing_documents', label: 'Sem documento', currency: null, amount: null, count: documents },
        { key: 'pending_approvals', label: 'Sem aprovação registrada', currency: null, amount: null, count: approvals },
        { key: 'source_conflicts', label: 'Conflitos do espelho Omie', currency: null, amount: null, count: conflicts },
      ],
      charts: {
        incomeExpense: this.byCurrency(receiveRows, payRows),
        payableAging: this.aging(payRows, today),
        receivableAging: this.aging(receiveRows, today),
        expensesByCategory: this.categoryChart(payRows, categoryName),
        companyComparison: this.companyChart(payRows),
        reconciliationCoverage: [{ reconciled, unreconciled: movements }],
      },
      freshness: {
        ...(panel.freshness ?? {}),
        accountsConfigured: accounts,
        missingOpeningBalances: openingMissing,
        verifiedBalanceAvailable: lastImport?.balanceStatus === 'ok',
        lastBankImportAt: lastImport?.createdAt ?? null,
        cashBalance: accounts === 0 || openingMissing > 0 ? 'indisponível' : 'parcial',
      },
    };
  }

  async drill(filters: ManagementFilters, indicator: string, page = 1) {
    const where = this.drillWhere(filters, indicator);
    const skip = (Math.max(1, page) - 1) * PAGE;
    if (indicator === 'non_cash' || indicator === 'actual_payments' || indicator === 'actual_receipts') {
      const settlementWhere = {
        tenantId: { in: filters.tenantIds },
        reversedAt: null,
        settlementKind: indicator === 'non_cash' ? 'non_cash' : 'monetary',
        ...(indicator === 'actual_payments' ? { financeiroLancamento: { tipo: 'pagar' } } : {}),
        ...(indicator === 'actual_receipts' ? { financeiroLancamento: { tipo: 'receber' } } : {}),
      };
      const [count, rows] = await Promise.all([
        this.prisma.financeSettlement.count({ where: settlementWhere }),
        this.prisma.financeSettlement.findMany({ where: settlementWhere, skip, take: PAGE, include: { financeiroLancamento: { select: { id: true, descricao: true, currency: true } } } }),
      ]);
      return { indicator, count, page, pageSize: PAGE, records: rows.map((row) => ({ id: row.financeiroLancamento.id, description: row.financeiroLancamento.descricao, amount: moneyToNumber(row.finalAmount), currency: row.financeiroLancamento.currency, date: isoDateOnly(row.settledAt) })) };
    }
    if (indicator === 'unreconciled_movements') {
      const movementWhere = { tenantId: { in: filters.tenantIds }, reconciliations: { none: { status: 'confirmed' as const } } };
      const [count, rows] = await Promise.all([
        this.prisma.financeBankMovement.count({ where: movementWhere }),
        this.prisma.financeBankMovement.findMany({ where: movementWhere, skip, take: PAGE }),
      ]);
      return { indicator, count, page, pageSize: PAGE, records: rows.map((row) => ({ id: row.id, description: row.description, amount: moneyToNumber(row.amount), currency: row.currency, date: isoDateOnly(row.txnDate), href: '/dashboard/adm/financeiro/conciliacao-bancaria' })) };
    }
    const [count, rows] = await Promise.all([
      this.prisma.financeiroLancamento.count({ where }),
      this.prisma.financeiroLancamento.findMany({ where, skip, take: PAGE, orderBy: { dueDate: 'asc' }, select: { id: true, descricao: true, valor: true, amountSettledTotal: true, currency: true, dueDate: true, status: true, tipo: true } }),
    ]);
    return {
      indicator,
      count,
      page,
      pageSize: PAGE,
      records: rows.map((row) => ({ id: row.id, description: row.descricao, amount: moneyToNumber(outstandingAmount(row.valor, row.amountSettledTotal)), currency: row.currency, date: isoDateOnly(row.dueDate), status: row.status, tipo: row.tipo, href: `/dashboard/adm/financeiro/lancamentos/${row.id}` })),
    };
  }

  async cashView(filters: ManagementFilters, grain: CashGrain) {
    const flow = await this.management.cashFlow(filters);
    const points = await this.points(filters);
    return { ...flow, grain, buckets: groupCash(points, grain), points };
  }

  async simulate(filters: ManagementFilters, shifts: Record<string, string>, grain: CashGrain, includeForecast: boolean) {
    const points = await this.points({ ...filters, includeForecast });
    const movable = points.filter((point) => point.id && point.kind !== 'actual').map((point) => ({ id: point.id!, date: point.date, amount: point.amount, currency: point.currency, direction: point.direction, kind: point.kind, label: point.label }));
    const scenario = simulateDates(movable, shifts);
    const fixed = points.filter((point) => point.kind === 'actual');
    return {
      simulated: true,
      persisted: false,
      grain,
      original: groupCash([...fixed, ...scenario.original.map((row) => ({ ...row, kind: row.kind }))], grain),
      simulatedBuckets: groupCash([...fixed, ...scenario.simulated.map((row) => ({ ...row, kind: row.kind }))], grain),
      obligations: scenario.original,
    };
  }

  async consolidationDetail(tenantIds: string[], tenantId: string, currency?: string) {
    if (!tenantIds.includes(tenantId)) throw new BadRequestException('Empresa fora do escopo autorizado.');
    const rows = await this.prisma.financeiroLancamento.findMany({
      where: { tenantId, status: { in: OPEN }, transactionKind: { not: 'internal_transfer' }, ...(currency ? { currency } : {}) },
      select: { id: true, descricao: true, tipo: true, currency: true, valor: true, amountSettledTotal: true, dueDate: true },
      take: PAGE,
    });
    return { tenantId, currency: currency ?? null, records: rows.map((row) => ({ id: row.id, description: row.descricao, tipo: row.tipo, currency: row.currency, amount: moneyToNumber(outstandingAmount(row.valor, row.amountSettledTotal)), date: isoDateOnly(row.dueDate), href: `/dashboard/adm/financeiro/lancamentos/${row.id}` })) };
  }

  async costCenterTree(filters: ManagementFilters) {
    const report = await this.management.costCenterReport(filters);
    const centers = await this.prisma.financeCostCenter.findMany({
      where: { tenantId: { in: filters.tenantIds }, ...(filters.costCenterId ? { OR: [{ id: filters.costCenterId }, { parentId: filters.costCenterId }] } : {}) },
      select: { id: true, parentId: true, name: true, code: true, department: { select: { name: true } } },
      orderBy: { code: 'asc' },
    });
    return {
      ...report,
      rows: centers.map((center) => ({
        id: center.id,
        parentId: center.parentId,
        name: center.name,
        code: center.code,
        department: center.department?.name ?? null,
        direct: report.direct[center.id] ?? 0,
        rollup: report.rollup[center.id] ?? 0,
      })),
    };
  }

  async allocationLines(filters: ManagementFilters, costCenterId: string) {
    const lines = await this.prisma.financeAllocationLine.findMany({
      where: { tenantId: { in: filters.tenantIds }, costCenterId, financeiroLancamento: this.where(filters) },
      include: { financeiroLancamento: { select: { id: true, descricao: true, currency: true, valor: true } } },
      take: PAGE,
    });
    return lines.map((line) => ({
      id: line.id,
      amount: moneyToNumber(line.amount),
      mode: line.allocationMode,
      percent: line.percent ? moneyToNumber(line.percent) : null,
      lancamentoId: line.financeiroLancamento.id,
      description: line.financeiroLancamento.descricao,
      currency: line.financeiroLancamento.currency,
      href: `/dashboard/adm/financeiro/lancamentos/${line.financeiroLancamento.id}`,
    }));
  }

  statementHeaders(filename: string, buffer: Buffer) {
    return { format: filename.toLowerCase().endsWith('.ofx') ? 'ofx' : filename.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx', headers: statementColumnHeaders(filename, buffer) };
  }

  async rejectCandidate(tenantId: string, movementId: string, settlementId: string, reason: string, actorUserId?: string | null) {
    if (!reason.trim()) throw new BadRequestException('Informe o motivo da rejeição.');
    await this.audit.log({ tenantId, eventType: 'reconciliation_candidate_rejected', actorUserId: actorUserId ?? null, metadata: { movementId, settlementId, reason: reason.trim() } });
    return { rejected: true, persisted: true };
  }

  async rejectedPairs(tenantId: string) {
    const events = await this.prisma.financeAuditEvent.findMany({
      where: { tenantId, eventType: 'reconciliation_candidate_rejected' },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { metadata: true, createdAt: true },
    });
    return events.map((event) => ({ ...(event.metadata as { movementId?: string; settlementId?: string; reason?: string }), at: event.createdAt }));
  }

  async payrollSources(tenantIds: string[]) {
    const closings = await this.prisma.rhPayrollClosing.findMany({
      where: { tenantId: { in: tenantIds }, status: { in: ['aprovado_rh', 'encaminhado_financeiro', 'correcao_necessaria'] } },
      include: { employeeSnapshots: { select: { employmentId: true, snapshot: true } }, adjustments: { select: { employmentId: true, amount: true } }, tenant: { select: { name: true, legalName: true } } },
      orderBy: { referenceMonth: 'desc' },
      take: 100,
    });
    const handoffs = await this.prisma.financeRhHandoff.findMany({ where: { tenantId: { in: tenantIds }, sourceType: 'payroll_closing' } });
    return closings.map((closing) => {
      const handoff = handoffs.find((row) => row.sourceId === closing.id);
      return {
        id: closing.id,
        company: closing.tenant.legalName || closing.tenant.name,
        competence: isoDateOnly(closing.referenceMonth).slice(0, 7),
        status: closing.status,
        eligible: closing.status === 'aprovado_rh' && !closing.financeLancamentoId && handoff?.status !== 'accepted',
        approvedAmount: sumPayrollClosingFinancialTotal(closing.employeeSnapshots, closing.adjustments),
        currency: 'BRL',
        dueDate: closing.paymentDueDate ? isoDateOnly(closing.paymentDueDate) : null,
        employees: closing.employeeSnapshots.length,
        handoffStatus: handoff?.status ?? null,
        handoffId: handoff?.id ?? null,
        lancamentoId: closing.financeLancamentoId ?? handoff?.financeiroLancamentoId ?? null,
        sourceChanged: Boolean(handoff && closing.updatedAt > handoff.updatedAt && handoff.status === 'accepted'),
      };
    });
  }

  async submitPayroll(tenantId: string, payrollClosingId: string, actorUserId?: string | null) {
    const closing = await this.prisma.rhPayrollClosing.findFirst({
      where: { id: payrollClosingId, tenantId },
      include: { employeeSnapshots: { select: { employmentId: true, snapshot: true } }, adjustments: { select: { employmentId: true, amount: true } }, tenant: { select: { legalName: true, name: true } } },
    });
    if (!closing) throw new NotFoundException('Fechamento de folha não encontrado.');
    if (closing.status !== 'aprovado_rh') throw new BadRequestException('Somente folha aprovada pelo RH pode ser enviada.');
    if (closing.financeLancamentoId) throw new BadRequestException('Esta folha já possui obrigação financeira.');
    if (!closing.paymentDueDate) throw new BadRequestException('A folha aprovada não tem vencimento informado.');
    const amount = sumPayrollClosingFinancialTotal(closing.employeeSnapshots, closing.adjustments);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('A folha aprovada não tem valor financeiro válido.');
    const existing = await this.prisma.financeRhHandoff.findFirst({ where: { tenantId, sourceModule: 'rh_payroll', sourceType: 'payroll_closing', sourceId: closing.id, sourceVersion: '1' } });
    if (existing?.status === 'accepted') throw new BadRequestException('O handoff desta folha já foi aceito.');
    const data = {
      amount: moneyDecimal(amount),
      currency: 'BRL',
      dueDate: closing.paymentDueDate,
      competenceDate: closing.referenceMonth,
      beneficiaryLabel: `Folha ${isoDateOnly(closing.referenceMonth).slice(0, 7)} · ${closing.tenant.legalName || closing.tenant.name}`,
      status: 'pending_review',
      submittedByUserId: actorUserId ?? null,
    };
    const row = existing
      ? await this.prisma.financeRhHandoff.update({ where: { id: existing.id }, data })
      : await this.prisma.financeRhHandoff.create({ data: { tenantId, sourceModule: 'rh_payroll', sourceType: 'payroll_closing', sourceId: closing.id, sourceVersion: '1', ...data } });
    await this.audit.log({ tenantId, eventType: 'rh_handoff_submitted', actorUserId: actorUserId ?? null, metadata: { handoffId: row.id, sourceId: closing.id, authoritative: true } });
    return { id: row.id, status: row.status, amount, currency: 'BRL' };
  }

  async handoffQueue(tenantIds: string[], status?: string) {
    const rows = await this.prisma.financeRhHandoff.findMany({
      where: { tenantId: { in: tenantIds }, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      beneficiary: row.beneficiaryLabel,
      amount: moneyToNumber(row.amount),
      currency: row.currency,
      competence: row.competenceDate ? isoDateOnly(row.competenceDate).slice(0, 7) : null,
      dueDate: isoDateOnly(row.dueDate),
      status: row.status,
      returnReason: row.returnReason,
      lancamentoId: row.financeiroLancamentoId,
      href: row.financeiroLancamentoId ? `/dashboard/adm/financeiro/lancamentos/${row.financeiroLancamentoId}` : null,
    }));
  }

  reportCatalog() {
    return { reports: FINANCE_REPORT_CATALOG, pdf: 'print-to-pdf', binaryPdf: false };
  }

  async reportPreview(filters: ManagementFilters, key: string, page = 1) {
    const report = reportByKey(key);
    if (!report) throw new NotFoundException('Relatório não encontrado.');
    const rows = await this.reportRows(filters, key);
    const start = (Math.max(1, page) - 1) * PAGE;
    const slice = rows.slice(start, start + PAGE);
    const totals = this.totalsByCurrency(rows);
    return { key, title: report.title, group: report.group, count: rows.length, page, pageSize: PAGE, totals, records: slice, capped: rows.length > EXPORT_MAX_ROWS };
  }

  async reportExport(filters: ManagementFilters, key: string, format: 'csv' | 'xlsx' | 'html') {
    const report = reportByKey(key);
    if (!report) throw new NotFoundException('Relatório não encontrado.');
    const rows = await this.reportRows(filters, key);
    if (rows.length > EXPORT_MAX_ROWS) throw new BadRequestException(exportLimitMessage(rows.length, EXPORT_MAX_ROWS));
    const safe = rows.map((row) => ({
      Data: row.date,
      Descricao: guardExportCell(row.description),
      Moeda: row.currency,
      Valor: row.amount,
      Situacao: guardExportCell(row.status ?? ''),
    }));
    if (format === 'csv') {
      const body = ['Data;Descricao;Moeda;Valor;Situacao', ...safe.map((row) => `${row.Data};${row.Descricao};${row.Moeda};${row.Valor};${row.Situacao}`)].join('\n');
      return { contentType: 'text/csv; charset=utf-8', filename: `${key}.csv`, body: `\uFEFF${body}` };
    }
    if (format === 'xlsx') {
      const sheet = XLSX.utils.json_to_sheet(safe);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Relatorio');
      return { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: `${key}.xlsx`, body: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer };
    }
    const html = wrapPrintRootDocument({
      title: report.title,
      styles: '',
      headerHtml: `<h1>${report.title}</h1>`,
      metaHtml: `<p>${filters.dateFrom ?? ''} ${filters.dateTo ?? ''} · ${filters.currency ?? 'moedas separadas'}</p>`,
      bodyHtml: `<table><thead><tr><th>Data</th><th>Descrição</th><th>Moeda</th><th>Valor</th></tr></thead><tbody>${safe.map((row) => `<tr><td>${row.Data}</td><td>${row.Descricao}</td><td>${row.Moeda}</td><td>${row.Valor}</td></tr>`).join('')}</tbody></table>`,
      footerHtml: '<p>Relatório operacional para impressão do navegador. Não é PDF binário nem demonstração contábil formal.</p>',
      config: { ...DEFAULT_REPORT_PRINT_CONFIG, orientation: 'landscape' },
    });
    return { contentType: 'text/html; charset=utf-8', filename: `${key}.html`, body: html };
  }

  async filterOptions(tenantIds: string[]) {
    const [departments, costCenters, categories] = await Promise.all([
      this.prisma.department.findMany({ where: { tenantId: { in: tenantIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 200 }),
      this.prisma.financeCostCenter.findMany({ where: { tenantId: { in: tenantIds }, active: true }, select: { id: true, name: true, code: true }, orderBy: { code: 'asc' }, take: 200 }),
      this.prisma.financeCategory.findMany({ where: { tenantId: { in: tenantIds }, active: true }, select: { id: true, name: true, parentId: true }, orderBy: { name: 'asc' }, take: 300 }),
    ]);
    return { departments, costCenters, categories };
  }

  async searchUsers(tenantIds: string[], query: string) {
    const q = query.trim();
    const rows = await this.prisma.user.findMany({
      where: {
        blocked: false,
        OR: [{ role: 'super_admin' }, { userTenants: { some: { tenantId: { in: tenantIds } } } }],
        ...(q ? { AND: [{ OR: [{ name: { contains: q, mode: 'insensitive' } }, { username: { contains: q, mode: 'insensitive' } }] }] } : {}),
      },
      select: { id: true, name: true, username: true },
      take: 20,
      orderBy: { name: 'asc' },
    });
    return rows.map((row) => ({ id: row.id, label: row.name?.trim() || row.username }));
  }

  private async points(filters: ManagementFilters): Promise<CashPoint[]> {
    const today = isoDateOnly(filters.referenceDate ?? new Date().toISOString());
    const settlements = await this.prisma.financeSettlement.findMany({
      where: { tenantId: { in: filters.tenantIds }, settlementKind: 'monetary', reversedAt: null, actualFinanceAccountId: filters.financeAccountId ? filters.financeAccountId : { not: null }, financeiroLancamento: this.where(filters) },
      select: { id: true, settledAt: true, finalAmount: true, financeiroLancamento: { select: { tipo: true, currency: true, descricao: true } } },
      take: EXPORT_MAX_ROWS,
    });
    const open = await this.prisma.financeiroLancamento.findMany({
      where: { ...this.where(filters), status: { in: OPEN }, OR: [{ cardEventKind: null }, { cardEventKind: { notIn: CARD_EVENTS } }], transactionKind: { not: 'internal_transfer' } },
      select: { id: true, tipo: true, currency: true, dueDate: true, valor: true, amountSettledTotal: true, descricao: true },
      take: EXPORT_MAX_ROWS,
    });
    const points: CashPoint[] = [
      ...settlements.map((row) => ({ id: row.id, date: isoDateOnly(row.settledAt), currency: row.financeiroLancamento.currency, direction: row.financeiroLancamento.tipo === 'receber' ? 'in' as const : 'out' as const, amount: moneyToNumber(row.finalAmount), kind: 'actual' as const, label: row.financeiroLancamento.descricao })),
      ...open.map((row) => ({ id: row.id, date: isoDateOnly(row.dueDate), currency: row.currency, direction: row.tipo === 'receber' ? 'in' as const : 'out' as const, amount: moneyToNumber(outstandingAmount(row.valor, row.amountSettledTotal)), kind: 'projected' as const, label: row.descricao, overdue: isoDateOnly(row.dueDate) < today })),
    ];
    return points.filter((point) => point.amount > 0);
  }

  private async reportRows(filters: ManagementFilters, key: string) {
    const where = this.where(filters);
    if (key === 'bank_movements' || key === 'reconciliation_exceptions') {
      const rows = await this.prisma.financeBankMovement.findMany({ where: { tenantId: { in: filters.tenantIds }, ...(key === 'reconciliation_exceptions' ? { reviewStatus: { in: ['possible_duplicate', 'needs_review'] } } : {}) }, take: EXPORT_MAX_ROWS + 1 });
      return rows.map((row) => ({ id: row.id, date: isoDateOnly(row.txnDate), description: row.description, amount: moneyToNumber(row.amount), currency: row.currency, status: row.reviewStatus }));
    }
    if (key === 'reconciliation') {
      const rows = await this.prisma.financeBankReconciliation.findMany({ where: { tenantId: { in: filters.tenantIds }, status: 'confirmed' }, include: { movement: true }, take: EXPORT_MAX_ROWS + 1 });
      return rows.map((row) => ({ id: row.id, date: isoDateOnly(row.confirmedAt), description: row.movement.description, amount: moneyToNumber(row.amount), currency: row.movement.currency, status: row.status }));
    }
    if (key === 'non_cash' || key === 'payments' || key === 'receipts' || key === 'actual_cash') {
      const rows = await this.prisma.financeSettlement.findMany({
        where: { tenantId: { in: filters.tenantIds }, reversedAt: null, settlementKind: key === 'non_cash' ? 'non_cash' : 'monetary', financeiroLancamento: { ...(key === 'payments' ? { tipo: 'pagar' } : {}), ...(key === 'receipts' ? { tipo: 'receber' } : {}) } },
        include: { financeiroLancamento: true },
        take: EXPORT_MAX_ROWS + 1,
      });
      return rows.map((row) => ({ id: row.id, date: isoDateOnly(row.settledAt), description: row.financeiroLancamento.descricao, amount: moneyToNumber(row.finalAmount), currency: row.financeiroLancamento.currency, status: row.settlementKind }));
    }
    if (key === 'rh') {
      const rows = await this.prisma.financeRhHandoff.findMany({ where: { tenantId: { in: filters.tenantIds } }, take: EXPORT_MAX_ROWS + 1 });
      return rows.map((row) => ({ id: row.id, date: isoDateOnly(row.dueDate), description: row.beneficiaryLabel, amount: moneyToNumber(row.amount), currency: row.currency, status: row.status }));
    }
    if (key === 'recurrence') {
      const rows = await this.prisma.financeRecurrenceTemplate.findMany({ where: { tenantId: { in: filters.tenantIds }, status: 'active' }, take: EXPORT_MAX_ROWS + 1 });
      return rows.map((row) => ({ id: row.id, date: row.nextOccurrenceDate ? isoDateOnly(row.nextOccurrenceDate) : '', description: row.descricao, amount: moneyToNumber(row.amount), currency: row.currency, status: row.status }));
    }
    if (key === 'source_conflicts') {
      const rows = await this.prisma.financeOmieMirrorRecord.findMany({ where: { tenantId: { in: filters.tenantIds }, OR: [{ omieReconciliationState: 'DIFFERENCE' }, { matchLevel: 'CONFLICT' }] }, take: EXPORT_MAX_ROWS + 1 });
      return rows.map((row) => ({ id: row.id, date: isoDateOnly(row.lastSyncedAt), description: row.omieExternalId, amount: null as unknown as number, currency: '', status: row.matchLevel ?? row.omieReconciliationState }));
    }
    const scoped = {
      ...where,
      ...(key === 'payables' || key === 'payable_aging' ? { tipo: 'pagar', status: { in: OPEN } } : {}),
      ...(key === 'receivables' || key === 'receivable_aging' ? { tipo: 'receber', status: { in: OPEN }, transactionKind: { not: 'internal_transfer' } } : {}),
      ...(key === 'projected_cash' ? { status: { in: OPEN }, transactionKind: { not: 'internal_transfer' } } : {}),
      ...(key === 'transfers' ? { transactionKind: 'internal_transfer' } : {}),
      ...(key === 'cards' ? { cardEventKind: { not: null } } : {}),
      ...(key === 'documents' ? { documents: { none: {} } } : {}),
      ...(key === 'income_expense' || key === 'company_comparison' || key === 'consolidation' ? { transactionKind: { not: 'internal_transfer' } } : {}),
    };
    const rows = await this.prisma.financeiroLancamento.findMany({ where: scoped, take: EXPORT_MAX_ROWS + 1, orderBy: { dueDate: 'asc' } });
    return rows.map((row) => ({ id: row.id, date: isoDateOnly(row.dueDate), description: row.descricao, amount: moneyToNumber(key.includes('aging') || key === 'payables' || key === 'receivables' || key === 'projected_cash' ? outstandingAmount(row.valor, row.amountSettledTotal) : row.valor), currency: row.currency, status: key.includes('aging') ? agingBucket(isoDateOnly(row.dueDate), isoDateOnly(new Date().toISOString())) : row.status }));
  }

  private totalsByCurrency(rows: Array<{ currency: string; amount: number }>) {
    const totals = new Map<string, Prisma.Decimal>();
    for (const row of rows) {
      if (!row.currency || row.amount == null) continue;
      totals.set(row.currency, (totals.get(row.currency) ?? moneyDecimal(0)).plus(row.amount));
    }
    return [...totals.entries()].map(([currency, amount]) => ({ currency, amount: moneyToNumber(amount) }));
  }

  private where(filters: ManagementFilters): Prisma.FinanceiroLancamentoWhereInput {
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

  private drillWhere(filters: ManagementFilters, indicator: string): Prisma.FinanceiroLancamentoWhereInput {
    const today = new Date(`${isoDateOnly(filters.referenceDate ?? new Date().toISOString())}T00:00:00.000Z`);
    const tomorrow = new Date(today);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const base = this.where(filters);
    if (indicator === 'transfers') return { ...base, transactionKind: 'internal_transfer' };
    if (indicator === 'missing_documents') return { ...base, documents: { none: {} } };
    if (indicator === 'pending_approvals') return { ...base, status: { in: OPEN }, approvedAt: null };
    if (indicator === 'card_obligations') return { ...base, cardEventKind: { in: CARD_EVENTS } };
    const tipo = indicator.includes('receive') || indicator.includes('receipt') ? 'receber' : 'pagar';
    return {
      ...base,
      tipo,
      status: { in: OPEN },
      transactionKind: { not: 'internal_transfer' },
      ...(indicator.startsWith('overdue') ? { dueDate: { lt: today } } : {}),
      ...(indicator === 'due_today_pay' ? { dueDate: { gte: today, lt: tomorrow } } : {}),
      ...(indicator === 'upcoming_pay' || indicator === 'expected_receipts' ? { dueDate: { gte: tomorrow } } : {}),
    };
  }

  private indicator(key: string, label: string, currency: string, source: Map<string, { amount: Prisma.Decimal; count: number }>) {
    const row = source.get(currency);
    return { key, label, currency, amount: moneyToNumber(row?.amount ?? moneyDecimal(0)), count: row?.count ?? 0 };
  }

  private byCurrency(receive: Array<{ currency: string; valor: Prisma.Decimal; amountSettledTotal: Prisma.Decimal }>, pay: Array<{ currency: string; valor: Prisma.Decimal; amountSettledTotal: Prisma.Decimal }>) {
    const currencies = new Set([...receive.map((row) => row.currency), ...pay.map((row) => row.currency)]);
    return [...currencies].map((currency) => ({
      currency,
      income: moneyToNumber(receive.filter((row) => row.currency === currency).reduce((sum, row) => sum.plus(outstandingAmount(row.valor, row.amountSettledTotal)), moneyDecimal(0))),
      expense: moneyToNumber(pay.filter((row) => row.currency === currency).reduce((sum, row) => sum.plus(outstandingAmount(row.valor, row.amountSettledTotal)), moneyDecimal(0))),
    }));
  }

  private aging(rows: Array<{ currency: string; dueDate: Date; valor: Prisma.Decimal; amountSettledTotal: Prisma.Decimal }>, today: string) {
    const buckets = new Map<string, Prisma.Decimal>();
    for (const row of rows) {
      const key = `${row.currency}:${agingBucket(isoDateOnly(row.dueDate), today)}`;
      buckets.set(key, (buckets.get(key) ?? moneyDecimal(0)).plus(outstandingAmount(row.valor, row.amountSettledTotal)));
    }
    return [...buckets.entries()].map(([key, amount]) => ({ bucket: key, amount: moneyToNumber(amount) }));
  }

  private categoryChart(rows: Array<{ currency: string; financeCategoryId: string | null; valor: Prisma.Decimal; amountSettledTotal: Prisma.Decimal }>, names: Map<string, string>) {
    const buckets = new Map<string, Prisma.Decimal>();
    for (const row of rows) {
      const key = `${row.currency}:${names.get(row.financeCategoryId ?? '') ?? 'Sem categoria'}`;
      buckets.set(key, (buckets.get(key) ?? moneyDecimal(0)).plus(outstandingAmount(row.valor, row.amountSettledTotal)));
    }
    return [...buckets.entries()].map(([key, amount]) => ({ category: key, amount: moneyToNumber(amount) }));
  }

  private companyChart(rows: Array<{ tenantId: string; currency: string; valor: Prisma.Decimal; amountSettledTotal: Prisma.Decimal }>) {
    const buckets = new Map<string, Prisma.Decimal>();
    for (const row of rows) {
      const key = `${row.tenantId}:${row.currency}`;
      buckets.set(key, (buckets.get(key) ?? moneyDecimal(0)).plus(outstandingAmount(row.valor, row.amountSettledTotal)));
    }
    return [...buckets.entries()].map(([key, amount]) => ({ company: key, amount: moneyToNumber(amount) }));
  }
}

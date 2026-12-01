import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isoDateOnly, queueReadiness, type QueueKind } from './finance-operational.logic';

const OPEN = ['pendente', 'parcial'] as const;

@Injectable()
export class FinanceWorkQueueService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(
    tenantId: string,
    today = new Date().toISOString().slice(0, 10),
    canView = true,
    filters?: {
      financeAccountId?: string;
      financeCategoryId?: string;
      costCenterId?: string;
      departmentId?: string;
      status?: string;
      search?: string;
      dueFrom?: string;
      dueTo?: string;
      sort?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
      responsibleUserId?: string;
      responsibility?: 'creator' | 'approver' | 'executor';
    },
  ) {
    const [accountCount, categoryCount, omie] = await Promise.all([
      this.prisma.financeAccount.count({ where: { tenantId, active: true } }),
      this.prisma.financeCategory.count({ where: { tenantId, active: true } }),
      this.prisma.financeOmieTenantSyncState.findUnique({ where: { tenantId } }),
    ]);
    const readiness = queueReadiness({
      tenantId,
      accountCount,
      categoryCount,
      canView,
      omieConfigured: Boolean(omie),
    });
    const dueFrom = filters?.dueFrom ? new Date(`${isoDateOnly(filters.dueFrom)}T00:00:00.000Z`) : undefined;
    const dueTo = filters?.dueTo ? new Date(`${isoDateOnly(filters.dueTo)}T23:59:59.999Z`) : undefined;
    const allocationFilters = [
      ...(filters?.costCenterId ? [{ costCenterId: filters.costCenterId }] : []),
      ...(filters?.departmentId
        ? [
            {
              OR: [
                { departmentId: filters.departmentId },
                { costCenter: { departmentId: filters.departmentId, tenantId } },
              ],
            },
          ]
        : []),
    ];
    const page = Number.isFinite(filters?.page) && (filters?.page ?? 1) > 0 ? Math.floor(filters!.page!) : 1;
    const pageSize = Math.min(50, Math.max(1, Math.floor(filters?.pageSize || 8)));
    const dayStart = new Date(`${today}T00:00:00.000Z`);
    const dayEnd = new Date(`${today}T23:59:59.999Z`);
    const base = {
      tenantId,
      ...(filters?.status ? { status: filters.status } : { status: { not: 'cancelado' } }),
      ...(filters?.financeAccountId ? { financeAccountId: filters.financeAccountId } : {}),
      ...(filters?.financeCategoryId ? { financeCategoryId: filters.financeCategoryId } : {}),
      ...(allocationFilters.length ? { AND: allocationFilters.map((some) => ({ allocationLines: { some } })) } : {}),
      ...(filters?.search ? { descricao: { contains: filters.search, mode: 'insensitive' as const } } : {}),
      ...(dueFrom || dueTo ? { dueDate: { ...(dueFrom ? { gte: dueFrom } : {}), ...(dueTo ? { lte: dueTo } : {}) } } : {}),
      ...(filters?.responsibleUserId && filters.responsibility === 'approver' ? { approvedByUserId: filters.responsibleUserId } : {}),
      ...(filters?.responsibleUserId && filters.responsibility !== 'approver' && filters.responsibility !== 'executor'
        ? { createdByUserId: filters.responsibleUserId }
        : {}),
      ...(filters?.responsibleUserId && filters.responsibility === 'executor'
        ? { settlements: { some: { performedByUserId: filters.responsibleUserId } } }
        : {}),
    };
    const openPay = { ...base, tipo: 'pagar', status: { in: [...OPEN] } };
    const openReceive = { ...base, tipo: 'receber', status: { in: [...OPEN] } };
    const specs: Array<[QueueKind, object]> = [
      ['payments_overdue', { ...openPay, dueDate: { lt: dayStart } }],
      ['payments_due_today', { ...openPay, dueDate: { gte: dayStart, lte: dayEnd } }],
      ['payments_upcoming', { ...openPay, dueDate: { gt: dayEnd } }],
      ['payments_partial', { ...base, tipo: 'pagar', status: 'parcial' }],
      ['payments_awaiting_execution', { ...openPay, approvedAt: null }],
      ['payments_missing_proof', { ...base, tipo: 'pagar', status: 'parcial', documents: { none: {} } }],
      ['receipts_overdue', { ...openReceive, dueDate: { lt: dayStart } }],
      ['receipts_due_today', { ...openReceive, dueDate: { gte: dayStart, lte: dayEnd } }],
      ['receipts_upcoming', { ...openReceive, dueDate: { gt: dayEnd } }],
      ['receipts_partial', { ...base, tipo: 'receber', status: 'parcial' }],
      ['missing_document', { ...base, documents: { none: {} } }],
      ['incomplete', { ...base, OR: [{ financeCategoryId: null }, { descricao: '' }] }],
      ['unreconciled', { ...base, status: 'pago', reconciliationStatus: 'not_reconciled' }],
      ['reconciliation_conflict', { ...base, reconciliationStatus: 'exception' }],
      ['draft', { ...base, status: 'rascunho' }],
      ['awaiting_approval', { ...base, approvedAt: null, status: { in: [...OPEN] } }],
    ];
    const counts = {} as Record<string, number>;
    const items: Record<string, Array<{ id: string; descricao: string; dueDate: string; tipo: string }>> = {};
    await Promise.all(specs.map(async ([kind, where]) => {
      const [count, pageRows] = await Promise.all([
        this.prisma.financeiroLancamento.count({ where }),
        this.prisma.financeiroLancamento.findMany({
          where,
          select: { id: true, descricao: true, dueDate: true, tipo: true },
          orderBy: { dueDate: filters?.sort === 'desc' ? 'desc' : 'asc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      counts[kind] = count;
      items[kind] = pageRows.map((row) => ({ id: row.id, descricao: row.descricao, dueDate: isoDateOnly(row.dueDate), tipo: row.tipo }));
    }));
    const [recurrenceOverdue, recurrenceDue, omieConflict, bankReview, rhPending, rhReturned, unallocated, missingBalance] = await Promise.all([
      this.prisma.financeRecurrenceTemplate.count({ where: { tenantId, status: 'active', nextOccurrenceDate: { lt: dayStart } } }),
      this.prisma.financeRecurrenceTemplate.count({ where: { tenantId, status: 'active', nextOccurrenceDate: { gte: dayStart } } }),
      this.prisma.financeOmieMirrorRecord.count({ where: { tenantId, OR: [{ omieReconciliationState: 'DIFFERENCE' }, { matchLevel: 'CONFLICT' }] } }),
      this.prisma.financeBankMovement.count({ where: { tenantId, reviewStatus: { in: ['possible_duplicate', 'needs_review'] } } }),
      this.prisma.financeRhHandoff.count({ where: { tenantId, status: 'pending_review' } }),
      this.prisma.financeRhHandoff.count({ where: { tenantId, status: 'returned' } }),
      this.prisma.financeiroLancamento.count({ where: { ...base, allocationLines: { none: {} }, transactionKind: { not: 'internal_transfer' } } }),
      this.prisma.financeAccount.count({ where: { tenantId, active: true, accountType: { in: ['BANK', 'CASH'] }, openingBalance: null } }),
    ]);
    counts.recurrence_overdue = recurrenceOverdue;
    counts.recurrence_due = recurrenceDue;
    counts.omie_conflict = omieConflict;
    counts.bank_review = bankReview;
    counts.rh_pending = rhPending;
    counts.rh_returned = rhReturned;
    counts.unallocated = unallocated;
    counts.missing_opening_balance = missingBalance;
    const openPayable = await this.prisma.financeiroLancamento.count({ where: openPay });
    return {
      today,
      readiness,
      accountCount,
      categoryCount,
      counts,
      items,
      page,
      pageSize,
      truncated: false,
      openPayable,
    };
  }
}

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  classifyQueues,
  isoDateOnly,
  queueReadiness,
  type QueueKind,
} from './finance-operational.logic';

const OPEN = ['pendente', 'parcial'] as const;

@Injectable()
export class FinanceWorkQueueService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(tenantId: string, today = new Date().toISOString().slice(0, 10), canView = true) {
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
    const rows = await this.prisma.financeiroLancamento.findMany({
      where: { tenantId, status: { not: 'cancelado' } },
      select: {
        id: true,
        tipo: true,
        status: true,
        dueDate: true,
        descricao: true,
        valor: true,
        currency: true,
        reconciliationStatus: true,
        approvedAt: true,
        financeCategoryId: true,
        _count: { select: { documents: true, settlements: true } },
      },
      take: 500,
      orderBy: { dueDate: 'asc' },
    });
    const counts = {} as Record<QueueKind, number>;
    const items: Record<string, Array<{ id: string; descricao: string; dueDate: string; tipo: string }>> = {};
    for (const row of rows) {
      const kinds = classifyQueues(
        {
          tipo: row.tipo === 'receber' ? 'receber' : 'pagar',
          status: row.status,
          dueDate: isoDateOnly(row.dueDate),
          reconciliationStatus: row.reconciliationStatus,
          documentCount: row._count.documents,
          proofCount: row._count.settlements,
          approvedAt: row.approvedAt?.toISOString() ?? null,
          incomplete: !row.descricao?.trim() || !row.financeCategoryId,
          omieIncomplete: false,
        },
        today,
      );
      for (const kind of kinds) {
        counts[kind] = (counts[kind] ?? 0) + 1;
        const bucket = items[kind] ?? [];
        if (bucket.length < 25) {
          bucket.push({
            id: row.id,
            descricao: row.descricao,
            dueDate: isoDateOnly(row.dueDate),
            tipo: row.tipo,
          });
        }
        items[kind] = bucket;
      }
    }
    const recurrences = await this.prisma.financeRecurrenceTemplate.findMany({
      where: { tenantId, status: 'active', nextOccurrenceDate: { not: null } },
      select: { id: true, descricao: true, nextOccurrenceDate: true },
    });
    for (const template of recurrences) {
      const due = template.nextOccurrenceDate ? isoDateOnly(template.nextOccurrenceDate) : '';
      const kind: QueueKind = due && due < today ? 'recurrence_overdue' : 'recurrence_due';
      counts[kind] = (counts[kind] ?? 0) + 1;
      const bucket = items[kind] ?? [];
      bucket.push({ id: template.id, descricao: template.descricao, dueDate: due, tipo: 'recorrencia' });
      items[kind] = bucket;
    }
    const conflicts = await this.prisma.financeOmieMirrorRecord.count({
      where: {
        tenantId,
        OR: [{ omieReconciliationState: 'DIFFERENCE' }, { matchLevel: 'CONFLICT' }],
      },
    });
    if (conflicts) counts.omie_conflict = conflicts;
    return {
      today,
      readiness,
      accountCount,
      categoryCount,
      counts,
      items,
      openPayable: rows.filter((row) => row.tipo === 'pagar' && OPEN.includes(row.status as 'pendente' | 'parcial')).length,
    };
  }
}

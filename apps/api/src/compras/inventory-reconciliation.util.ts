import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { approvedExpense, audit, invoiceKey, type Access, type Tx } from './inventory-entry.util';
import { FOOTBALL_DIRECT_BLOCKED, isFootballPurchaseDepartment } from './purchase-football-gate.util';

export const reviewInclude = {
  supplier: { select: { name: true, tenantId: true } },
  department: { select: { name: true, tenantId: true } },
  movements: { include: {
    product: { select: { name: true, unit: true, tenantId: true } },
    department: { select: { name: true, tenantId: true } },
  } },
} satisfies Prisma.InventoryEntryInclude;
type Document = Prisma.InventoryEntryGetPayload<{ include: typeof reviewInclude }>;

export function requireReconciler(a: Access) {
  if (!a.reconcile) throw new ForbiddenException('A conciliação exige autorização financeira específica.');
}

export function reviewDocument(e: Document, a: Access) {
  if (e.tenantId !== a.tenantId || e.supplier?.tenantId !== a.tenantId || e.department?.tenantId !== a.tenantId ||
      !e.movements.length || e.movements.some((m) => m.product.tenantId !== a.tenantId ||
        (m.department && m.department.tenantId !== a.tenantId))) {
    throw new BadRequestException('Confira os vínculos da entrada com a empresa.');
  }
  const football = isFootballPurchaseDepartment(e.department.name) ||
    e.movements.some((m) => isFootballPurchaseDepartment(m.department?.name));
  const total = e.movements.some((m) => !m.unitPrice || m.quantity <= 0) ? null :
    e.movements.reduce((sum, m) => sum.plus(m.unitPrice!.mul(m.quantity)), new Prisma.Decimal(0));
  return {
    id: e.id, version: e.updatedAt.toISOString(), status: e.status, historical: e.historical,
    purchasedOn: e.purchasedOn, receivedOn: e.receivedOn, supplier: e.supplier.name, department: e.department.name,
    invoiceNumber: e.invoiceNumber, invoiceSeries: e.invoiceSeries, currency: e.currency, total,
    operator: e.operatorName, own: e.operatorId === a.userId, hasEvidence: !!e.evidenceId,
    issue: football ? FOOTBALL_DIRECT_BLOCKED : !total ? 'Preço ou quantidade indisponível.' : null,
    items: e.movements.map((m) => ({
      product: m.product.name, quantity: m.quantity, unit: m.entryUnit ?? m.product.unit,
      department: (e.historical ? e.department : m.department)?.name ?? e.department!.name, unitPrice: m.unitPrice,
    })),
  };
}

export async function reviewEntry(tx: Tx, a: Access, id: string, version: string, correction = false) {
  if (!correction) requireReconciler(a);
  const e = await tx.inventoryEntry.findFirst({
    where: { tenantId: a.tenantId, id, status: correction ? 'returned' : 'pending', origin: 'direct' },
    include: reviewInclude,
  });
  if (!e || e.updatedAt.toISOString() !== version) throw new ConflictException('Entrada indisponível ou alterada. Atualize a lista.');
  const review = reviewDocument(e, a);
  if (correction) {
    if (!review.own && !a.manage) throw new ForbiddenException('Somente o operador ou a gestão de Compras pode corrigir a entrada.');
  } else if (review.own) {
    throw new ForbiddenException('Você registrou esta entrada. A conciliação deve ser realizada por outro usuário autorizado.');
  }
  return { e, review };
}

// The picker and the transactional confirmation use the same eligibility rules.
export async function eligibleExpenses(tx: Tx, e: Document, total: Prisma.Decimal, id?: string) {
  if (!e.supplierId || (id !== undefined && (!id || (e.financeId && e.financeId !== id)))) return [];
  const rows = await tx.financeiroLancamento.findMany({
    where: { ...approvedExpense, tenantId: e.tenantId, supplierId: e.supplierId, supplier: { tenantId: e.tenantId },
      id: e.financeId ?? id, currency: e.currency, valor: total, inventoryEntry: e.financeId ? { id: e.id } : null },
    select: { id: true, descricao: true, documentNumber: true, valor: true, currency: true, dueDate: true },
    orderBy: { dueDate: 'desc' },
  });
  const conflicts = await tx.financeOmieMirrorRecord.findMany({
    where: { tenantId: e.tenantId, financeiroLancamentoId: { in: rows.map((r) => r.id) },
      omieReconciliationState: { in: ['DIFFERENCE', 'POSSIBLE_MATCH'] } },
    select: { financeiroLancamentoId: true },
  });
  const rejected = new Set(conflicts.map((r) => r.financeiroLancamentoId));
  return rows.filter((r) => !rejected.has(r.id) && (!e.invoiceNumber || !r.documentNumber ||
    invoiceKey(e.supplierId, e.invoiceNumber) === invoiceKey(e.supplierId, r.documentNumber)));
}

export async function transition(tx: Tx, a: Access, e: Document, status: 'returned' | 'pending' | 'verified',
  action: string, changes: Pick<Prisma.InventoryEntryUncheckedUpdateInput, 'invoiceNumber' | 'invoiceSeries' | 'invoiceKey' | 'financeId' | 'evidenceId'>,
  reason?: string) {
  if (status !== 'verified' && !reason?.trim()) throw new BadRequestException('Informe a justificativa.');
  const after = await tx.inventoryEntry.update({
    where: { id: e.id, tenantId: a.tenantId, updatedAt: e.updatedAt, status: e.status },
    data: { ...changes, status },
  });
  const { movements, supplier, department, ...before } = e;
  const metadata = { entryId: e.id, previousStatus: e.status, status, reason: reason?.trim() ?? null };
  for (const m of movements) await audit(tx, a.tenantId, a, m.id, action, { ...metadata, before, after });
  await tx.procurementAuditLog.create({ data: { tenantId: a.tenantId, actorUserId: a.userId, actorName: a.name,
    entityType: 'inventory_entry', entityId: e.id, action, metadata: { ...metadata, financeId: after.financeId } } });
  await tx.financeAuditEvent.create({ data: { tenantId: a.tenantId, actorUserId: a.userId, actorName: a.name,
    eventType: action, financeiroLancamentoId: after.financeId, metadata } });
  return { status };
}

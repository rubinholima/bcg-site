import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma, type PurchaseOrder, type StockMovement } from '@prisma/client';
import { dateKeyInBrazil } from '../common/brazil-time.util';
import { footballPurchasePrepared, isFootballPurchaseDepartment } from './purchase-football-gate.util';
import { requisitionPurchaseWasExecuted, normalizePurchaseCurrency } from './procurement-consolidated-report.util';
import { purchaseItemId } from './procurement-item-identity.util';
import { calendar, invoiceKey, postStock, type Operator, type Tx, type EntryInput } from './inventory-entry.util';

export const requestInclude = {
  approvals: { select: { role: true, decision: true, decidedAt: true } },
  receipt: { select: { metadata: true, receivedAt: true } },
  selectedQuote: { select: { supplierId: true, requisitionId: true, attachmentUrl: true } },
  purchaseOrders: { where: { status: { notIn: ['draft', 'cancelled'] } }, select: { id: true, tenantId: true } },
} satisfies Prisma.PurchaseRequisitionInclude;
type RequestRow = Prisma.PurchaseRequisitionGetPayload<{ include: typeof requestInclude }>;
type Item = { requestItemId?: string; productId?: string; description?: string; quantity: number; unit?: string; unitPrice?: number };
type Previous = { partial?: boolean; receivedQuantities?: { requestItemId?: string; quantity: number }[]; stockReceiptItems?: object[] };
type Posted = Pick<StockMovement, 'quantity' | 'entryItemId' | 'productId'>;

export function receivable(order: PurchaseOrder | null, req: RequestRow | null, tenantId: string) {
  if (order && (order.tenantId !== tenantId || !['sent', 'approved'].includes(order.status))) return false;
  if (!req) return !!order && !order.requisitionId && order.status === 'approved';
  if (req.tenantId !== tenantId || req.isPatrimonial || !['em_compra', 'recebimento_parcial'].includes(req.status) ||
      req.purchaseOrders.length !== (order ? 1 : 0) || (order && req.purchaseOrders[0]?.id !== order.id)) return false;
  const executed = requisitionPurchaseWasExecuted(req.approvals);
  if (order && req.selectedQuoteId && order.quoteId !== req.selectedQuoteId) return false;
  if (isFootballPurchaseDepartment(req.departmentName)) {
    if (order && (!req.selectedQuoteId || req.selectedQuote?.requisitionId !== req.id ||
        req.selectedQuote.supplierId !== order.supplierId)) return false;
    return executed && footballPurchasePrepared(req.approvals);
  }
  return executed || (!!order && req.approvals.some((a) => a.decision === 'approved' && ['compras', 'financeiro', 'diretoria'].includes(a.role)));
}

export function receiptPlan(order: PurchaseOrder | null, req: RequestRow | null, posted: Posted[]) {
  const raw = order?.items ?? req?.items;
  const request = Array.isArray(req?.items) ? req.items as Item[] : [];
  const previous = req?.receipt?.metadata as Previous | null;
  if (!Array.isArray(raw) || !raw.length) throw new BadRequestException('Documento sem itens.');
  const keys = new Set<string>();
  const plan = (raw as Item[]).map((item, index) => {
    const requestItemId = purchaseItemId(item?.requestItemId);
    const key = requestItemId ?? 'line-' + index;
    const matches = requestItemId ? request.filter((r) => r?.requestItemId === requestItemId) : [];
    const original = matches[0];
    if (keys.has(key) || matches.length > 1 || !item || !Number.isSafeInteger(item.quantity) || item.quantity <= 0 ||
        (original?.productId && item.productId && original.productId !== item.productId) ||
        (original && item.quantity > original.quantity)) throw new BadRequestException('Itens divergentes. Concilie o pedido em Compras.');
    keys.add(key);
    const productId = item.productId || original?.productId;
    const movements = posted.filter((m) => m.entryItemId === key);
    if (movements.some((m) => m.productId !== productId)) throw new ConflictException('O produto recebido mudou.');
    const stocked = movements.reduce((n, m) => n + m.quantity, 0);
    const legacy = requestItemId && Array.isArray(previous?.receivedQuantities)
      ? previous.receivedQuantities.find((r) => r?.requestItemId === requestItemId)?.quantity ?? 0 : 0;
    const received = Math.max(stocked, legacy);
    if (!Number.isSafeInteger(received) || received > item.quantity || legacy < 0) throw new ConflictException('Confira o recebimento anterior.');
    return { key, requestItemId, productId, description: item.description || original?.description || 'Item',
      unit: item.unit || original?.unit, quantity: item.quantity, price: item.unitPrice,
      received, stocked, remaining: item.quantity - received };
  });
  if (posted.some((m) => !m.entryItemId || !keys.has(m.entryItemId))) throw new ConflictException('Itens anteriores não conciliados.');
  if (previous?.partial && !posted.length && (!previous.receivedQuantities?.length ||
      previous.receivedQuantities.some((r) => !r.requestItemId || !keys.has(r.requestItemId)))) {
    throw new ConflictException('Recebimento parcial antigo sem vínculo. Concilie em Compras.');
  }
  return plan;
}

export type WorkflowReceipt = {
  partial?: boolean; receivedByName: string;
  receivedQuantities?: { requestItemId?: string; quantity: number; description: string }[];
};

export async function receiveInventory(tx: Tx, tenantId: string, actor: Operator,
  input: { orderId: string; entry: EntryInput } | { requisitionId: string; receipt: WorkflowReceipt; requestKey: string; today: string }) {
  const entry = 'entry' in input ? input.entry : null;
  const order = await tx.purchaseOrder.findFirst({
    where: { tenantId, ...('orderId' in input ? { id: input.orderId } :
      { requisitionId: input.requisitionId, status: { notIn: ['draft', 'cancelled'] } }) },
  });
  if ('orderId' in input && !order) throw new BadRequestException('Pedido inválido.');
  const requisitionId = 'requisitionId' in input ? input.requisitionId : order?.requisitionId;
  const req = requisitionId ? await tx.purchaseRequisition.findFirst({
    where: { id: requisitionId, tenantId }, include: requestInclude,
  }) : null;
  if ((requisitionId && !req) || !receivable(order, req, tenantId)) throw new ForbiddenException('Pedido não autorizado ou encerrado.');
  const supplierId = order?.supplierId ?? (req?.selectedQuote?.requisitionId === req?.id ? req?.selectedQuote?.supplierId : null);
  if (supplierId && !await tx.supplier.findFirst({ where: { tenantId, id: supplierId } })) throw new BadRequestException('Fornecedor inválido.');
  const references = [
    ...(req ? [{ referenceType: 'requisition', referenceId: req.id }] : []),
    ...(order ? [{ referenceType: 'order', referenceId: order.id }] : []),
  ];
  if (await tx.stockMovement.findFirst({ where: { product: { tenantId }, quantity: { gt: 0 },
    entryId: null, OR: references }, select: { id: true } })) {
    throw new ConflictException('Há entradas anteriores sem conciliação para este pedido.');
  }
  const posted = await tx.stockMovement.findMany({
    where: { product: { tenantId }, quantity: { gt: 0 }, entry: { tenantId, origin: 'order',
      ...(req ? { requisitionId: req.id } : { orderId: order!.id }) } },
    select: { quantity: true, entryItemId: true, productId: true },
  });
  const plan = receiptPlan(order, req, posted);
  if (entry && plan.some((p) => !p.productId)) throw new BadRequestException('Pedido com itens sem produto cadastrado. Confira em Compras.');
  const legacy = 'receipt' in input ? input.receipt : null;
  const partialRows = legacy?.receivedQuantities ?? [];
  if (legacy?.partial && (!Array.isArray(partialRows) || partialRows.length !== plan.length ||
      plan.some((p) => !p.requestItemId))) throw new BadRequestException('Informe as quantidades acumuladas de todos os itens.');
  if (entry && (new Set(entry.items.map((i) => i.itemId)).size !== entry.items.length ||
      entry.items.some((i) => !plan.some((p) => p.key === i.itemId && p.productId === i.productId)))) {
    throw new BadRequestException('Item não pertence ao pedido.');
  }
  const amounts = plan.map((p) => {
    const item = entry?.items.find((i) => i.itemId === p.key);
    if (item && item.received !== p.received) throw new ConflictException('Saldo recebido alterado. Reabra o pedido.');
    const total = entry ? p.received + (item?.quantity ?? 0) : legacy?.partial
      ? partialRows.find((r) => r.requestItemId === p.requestItemId)?.quantity : p.quantity;
    if (total == null || !Number.isSafeInteger(total) || total < p.received || total > p.quantity) {
      throw new BadRequestException('Quantidade superior ao saldo ou inferior à já recebida.');
    }
    return { ...p, total };
  });
  const partial = amounts.some((p) => p.total < p.quantity);
  if (!amounts.some((p) => p.total > p.received || (!partial && p.productId && p.total > p.stocked))) {
    throw new ConflictException('Nenhum saldo novo a receber.');
  }
  const prior = await tx.inventoryEntry.findFirst({ where: { tenantId, origin: 'order',
    ...(req ? { requisitionId: req.id } : { orderId: order!.id }) }, orderBy: { createdAt: 'asc' } });
  const receivingDepartment = prior?.departmentId ?? entry?.departmentId;
  const department = req?.departmentName ? await tx.inventoryDepartment.findFirst({
    where: { tenantId, name: { equals: req.departmentName.trim(), mode: 'insensitive' } },
  }) : receivingDepartment ? await tx.inventoryDepartment.findFirst({
    where: { id: receivingDepartment, tenantId, active: true },
  }) : null;
  if (entry?.items.some((line) => line.departmentId != null && line.departmentId !== department?.id)) {
    throw new BadRequestException('O departamento do item diverge do pedido.');
  }
  if (entry?.departmentId && department?.id !== entry.departmentId) throw new BadRequestException('O departamento diverge do pedido.');
  if (isFootballPurchaseDepartment(department?.name) && !isFootballPurchaseDepartment(req?.departmentName)) {
    throw new ForbiddenException('Futebol exige requisição aprovada e efetivada.');
  }
  if (!req?.departmentName && entry && !department) throw new BadRequestException('Informe o departamento.');
  const currency = normalizePurchaseCurrency(req?.currency);
  const receivedOn = calendar('entry' in input ? input.entry.receivedOn : input.today);
  if (order && receivedOn.toISOString().slice(0,10) < dateKeyInBrazil(order.orderedAt)) {
    throw new BadRequestException('Recebimento anterior à emissão do pedido.');
  }
  const header = await tx.inventoryEntry.create({ data: {
    tenantId, requestKey: 'entry' in input ? input.entry.requestKey : input.requestKey,
    origin: 'order', status: 'linked', operatorId: actor.userId, operatorName: actor.name,
    receivedOn, currency, orderId: order?.id, requisitionId: req?.id, supplierId,
    departmentId: department?.id, invoiceNumber: entry?.invoiceNumber, invoiceSeries: entry?.invoiceSeries,
    invoiceKey: invoiceKey(supplierId, entry?.invoiceNumber, entry?.invoiceSeries),
    evidenceId: entry?.evidenceId,
  } });
  const previous = req?.receipt?.metadata as Previous | null;
  const stockReceiptItems = [...(previous?.stockReceiptItems ?? [])];
  for (const p of amounts) {
    if (p.total <= p.stocked || !p.productId) continue;
    const product = await tx.product.findFirst({ where: { tenantId, id: p.productId } });
    if (!product || (p.unit && p.unit.trim().toLowerCase() !== product.unit.trim().toLowerCase())) {
      throw new BadRequestException('Produto ou unidade incompatível com o estoque.');
    }
    const movement = await postStock(tx, product, actor, {
      entryId: header.id, entryItemId: p.key, unit: product.unit, currency, departmentId: department?.id,
      type: 'purchase', referenceType: req ? 'requisition' : 'order', referenceId: req?.id ?? order?.id,
      quantity: p.total - p.stocked, notes: entry?.notes,
      unitPrice: p.price != null && Number.isFinite(p.price) && p.price >= 0 ? new Prisma.Decimal(p.price).toDecimalPlaces(2) : null,
    });
    stockReceiptItems.push({ movementId: movement.id, requestItemId: p.requestItemId, productId: product.id,
      quantity: movement.quantity, unit: product.unit });
  }
  if (order) await tx.purchaseOrder.update({ where: { id: order.id, updatedAt: order.updatedAt },
    data: { status: partial ? order.status : 'received', updatedAt: new Date() } });
  if (req) {
    const metadata = { ...previous, partial, stockReceiptItems,
      receivedQuantities: amounts.map((p) => ({ requestItemId: p.requestItemId, description: p.description, quantity: p.total })) };
    const data = { receivedByName: actor.name, receivedAt: new Date(receivedOn.toISOString().slice(0, 10) + 'T12:00:00-03:00'),
      metadata: JSON.parse(JSON.stringify(metadata)) };
    await tx.purchaseReceipt.upsert({ where: { requisitionId: req.id },
      create: { ...data, requisitionId: req.id }, update: data });
    await tx.purchaseRequisition.update({ where: { id: req.id }, data: { status: partial ? 'recebimento_parcial' : 'recebida_compras' } });
  }
  await tx.procurementAuditLog.create({ data: { tenantId, actorUserId: actor.userId, actorName: actor.name,
    entityType: 'inventory_entry', entityId: header.id, action: 'order_receipt',
    metadata: JSON.parse(JSON.stringify({ header, amounts, partial })) } });
  return { id: header.id, status: partial ? 'partial' : 'received', requisitionId: req?.id };
}

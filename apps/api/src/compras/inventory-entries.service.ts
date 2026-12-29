import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { dateKeyInBrazil } from '../common/brazil-time.util';
import { ModulesService } from '../modules/modules.service';
import { hasProcurementCapability } from './procurement-access.util';
import { PurchaseWorkflowService } from './purchase-workflow.service';
import { isHistoricalStockEntry } from './procurement-consolidated-report.util';
import { hasFinanceCapability } from '../financeiro/finance-access.util';
import { reviewDocument, reviewEntry, reviewInclude, requireReconciler, eligibleExpenses, transition } from './inventory-reconciliation.util';
import { FOOTBALL_DIRECT_BLOCKED, isFootballPurchaseDepartment } from './purchase-football-gate.util';
import { type CorrectionInput, type ReturnInput, evidenceMime, verifiedEntries, audit, calendar, invoiceKey, postStock, type Access, type EntryInput, type ClassificationInput, type VerifyInput, type Tx } from './inventory-entry.util';
import { receivable, receiptPlan, receiveInventory, requestInclude } from './inventory-receipt.util';


function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException(message);
}

@Injectable()
export class InventoryEntriesService {
  constructor(private readonly db: PrismaService, private readonly tenants: TenantAccessService,
    private readonly permissions: ModulesService, private readonly s3: S3Service,
    private readonly workflow: PurchaseWorkflowService) {}

  async access(user: CognitoJwtPayload, tenantId: string): Promise<Access> {
    check(typeof tenantId === 'string' && tenantId.trim(), 'Informe a empresa.');
    const role = user.role ?? user['cognito:groups']?.[0] ?? 'user';
    this.tenants.assertCanAccessTenant(await this.tenants.getAllowedTenantIds(user.sub, role), tenantId);
    const actor = await this.db.user.findFirst({ where: { id: user.sub, blocked: false },
      select: { id: true, name: true, role: true } });
    if (!actor) throw new ForbiddenException();
    const slugs = await this.permissions.getSlugsForActor(user.sub, role);
    const admin = role === 'super_admin' && actor.role === 'super_admin';
    return { userId: actor.id, name: actor.name || 'Operador', tenantId, admin,
      manage: hasProcurementCapability(slugs, 'manage_purchase_order', role),
      finance: admin || slugs.includes('adm_financeiro'),
      reconcile: admin || hasFinanceCapability(slugs, 'finance_inventory_reconcile') };
  }

  async productAccess(user: CognitoJwtPayload, id: string) {
    const product = await this.db.product.findUnique({ where: { id }, select: { tenantId: true } });
    if (!product) throw new NotFoundException('Produto não encontrado.');
    return this.access(user, product.tenantId);
  }

  async options(a: Access) {
    const { tenantId } = a;
    const [products, suppliers, departments, orders] = await Promise.all([
      this.db.product.findMany({ where: { tenantId }, select: { id: true, name: true, unit: true, sku: true }, orderBy: { name: 'asc' } }),
      this.db.supplier.findMany({ where: { tenantId }, select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } }),
      this.db.inventoryDepartment.findMany({ where: { tenantId }, select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
      this.db.purchaseOrder.findMany({ where: { tenantId, supplier: { tenantId }, status: { in: ['sent', 'approved'] } },
        include: { requisition: { include: requestInclude }, supplier: { select: { name: true } },
          inventoryEntries: { where: { tenantId }, select: { evidenceId: true, departmentId: true,
            movements: { select: { productId: true, quantity: true, entryItemId: true } } } } },
        orderBy: { orderedAt: 'desc' } }),
    ]);
    const catalog = new Map(products.map((p) => [p.id, p]));
    let blocked = 0;
    const openOrders = orders.flatMap((o) => {
      const r = o.requisition;
      if (!receivable(o, r, tenantId)) return [];
      try {
        const plan = receiptPlan(o, r, o.inventoryEntries.flatMap((e) => e.movements));
        if (plan.some((i) => !i.productId || !catalog.has(i.productId))) { blocked++; return []; }
        return [{ id: o.id, number: o.orderNumber || o.id, requisition: r?.id,
          date: dateKeyInBrazil(o.orderedAt), supplier: o.supplier.name,
          department: r?.departmentName, departmentId: o.inventoryEntries[0]?.departmentId,
          currency: r?.currency || 'BRL', documents: o.inventoryEntries.flatMap((e) => e.evidenceId ? [e.evidenceId] : []),
          hasQuoteDocument: !!(r?.selectedQuote?.requisitionId === r?.id && r?.selectedQuote?.attachmentUrl),
          items: plan.map((p) => ({ ...p, product: catalog.get(p.productId!)!.name,
            unit: p.unit || catalog.get(p.productId!)!.unit, price: a.manage ? p.price : undefined })) }];
      } catch (error) {
        if (!(error instanceof BadRequestException || error instanceof ConflictException)) throw error;
        blocked++;
        return [];
      }
    });
    return { products, suppliers, openOrders, blocked, manage: a.manage, canVerify: a.reconcile,
      departments: departments.map((d) => ({ ...d, football: isFootballPurchaseDepartment(d.name) })),
      footballMessage: FOOTBALL_DIRECT_BLOCKED };
  }

  async upload(a: Access, file: { buffer: Buffer; mimetype: string }) {
    const mime = evidenceMime(file);
    const id = randomUUID();
    const { key } = await this.s3.uploadFinancePrivateFile(file.buffer, a.tenantId, 'estoque-' + id, mime);
    await this.db.procurementAuditLog.create({ data: { tenantId: a.tenantId, entityType: 'inventory_evidence',
      entityId: id, action: 'uploaded', actorUserId: a.userId, actorName: a.name, metadata: { key, mime } } });
    return { id };
  }

  private async evidence(tx: Tx, a: Access, id: string) {
    const doc = await tx.procurementAuditLog.findFirst({ where: { tenantId: a.tenantId, entityType: 'inventory_evidence',
      entityId: id, action: 'uploaded' } });
    if (!doc) throw new NotFoundException('Comprovante inválido.');
    return doc.metadata as { key: string; mime: string };
  }

  async download(a: Access, id: string) {
    const doc = await this.evidence(this.db, a, id);
    if (!await this.db.inventoryEntry.findFirst({ where: { tenantId: a.tenantId, evidenceId: id } })) throw new NotFoundException();
    return { ...(await this.s3.getObject(doc.key)), mime: doc.mime };
  }

  private async write<T>(fn: (tx: Tx) => Promise<T>) {
    try {
      return await this.db.$transaction(fn, { isolationLevel: 'Serializable', timeout: 20000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034', 'P2025'].includes(error.code)) {
        throw new ConflictException('Registro duplicado ou alterado. Confira as movimentações antes de tentar novamente.');
      }
      throw error;
    }
  }

  private async validateLinks(tx: Tx, a: Access, input: EntryInput | ClassificationInput) {
    const departments = new Set([input.departmentId, ...('items' in input ?
      [input.fromDepartmentId, ...input.items.map((i) => i.departmentId)] : [])].filter((id): id is string => id != null));
    const valid = await tx.inventoryDepartment.findMany({
      where: { tenantId: a.tenantId, active: true, id: { in: [...departments] } }, select: { id: true, name: true },
    });
    check(valid.length === departments.size, 'Departamento inválido ou inativo.');
    if (input.origin === 'direct') {
      if ('items' in input) {
        const football = new Set(valid.filter((d) => isFootballPurchaseDepartment(d.name)).map((d) => d.id));
        const destinations = [input.departmentId, ...input.items.map((i) => i.departmentId ?? input.departmentId)];
        check(!destinations.some((id) => id && football.has(id)), FOOTBALL_DIRECT_BLOCKED);
      }
      check(input.supplierId && input.departmentId, 'Informe fornecedor e departamento.');
    }
    if (input.supplierId != null) check(await tx.supplier.findFirst({
      where: { tenantId: a.tenantId, id: input.supplierId, ...('items' in input ? { status: 'active' } : {}) },
    }), 'Fornecedor inválido.');
    if (input.evidenceId) await this.evidence(tx, a, input.evidenceId);
  }

  private async preventOverlap(tx: Tx, tenantId: string, productIds: string[]) {
    const [requests, orders] = await Promise.all([
      tx.purchaseRequisition.findMany({ where: { tenantId, status: { notIn: ['rascunho','cancelada','reprovada','concluida','recebida_compras','aguardando_assinatura'] } },
        select: { items: true } }),
      tx.purchaseOrder.findMany({ where: { tenantId, status: { notIn: ['received','cancelled'] } }, select: { items: true } }),
    ]);
    check(![...requests, ...orders].some((row) => Array.isArray(row.items) &&
      row.items.some((i) => productIds.includes((i as { productId: string })?.productId))),
    'Produto com requisição ou pedido em aberto. Confira o recebimento em Compras.');
  }

  async create(a: Access, input: EntryInput) {
    const result = await this.write(async (tx) => {
      const { tenantId } = a;
      const { origin, requestKey, supplierId, departmentId, orderId, evidenceId, invoiceNumber, invoiceSeries } = input;
      await this.validateLinks(tx, a, input);
      const previous = await tx.inventoryEntry.findUnique({ where: { tenantId_requestKey: { tenantId, requestKey } } });
      if (previous) throw new ConflictException('Entrada já registrada. Confira o histórico.');
      if (origin === 'order') {
        check(orderId, 'Selecione o pedido.');
        return receiveInventory(tx, tenantId, a, { orderId, entry: input });
      }
      const direct = origin === 'direct';
      const transfer = origin === 'transfer';
      check(!orderId && (!supplierId || direct), 'Vínculo incompatível com a origem.');
      check(direct || input.items.length === 1, 'Informe apenas um produto.');
      check(!transfer || (input.fromDepartmentId && departmentId && input.fromDepartmentId !== departmentId),
        'Selecione origem e destino diferentes.');
      check(origin !== 'return' || input.source?.trim(), 'Informe a origem da devolução.');
      check(!['adjustment','return'].includes(origin) || input.reason?.trim(), 'Informe o motivo.');
      const receivedOn = calendar(input.receivedOn);
      const purchasedOn = direct ? calendar(input.purchasedOn ?? '') : null;
      const currency = direct ? input.currency : 'BRL';
      check(currency && (!purchasedOn || purchasedOn <= receivedOn), 'Confira moeda e data da compra.');
      let total = new Prisma.Decimal(0);
      const ids = input.items.map((i) => i.productId);
      const products = await tx.product.findMany({ where: { tenantId, id: { in: ids } } });
      check(products.length === new Set(ids).size, 'Produto de outra empresa ou indisponível.');
      if (direct) {
        await this.preventOverlap(tx, tenantId, ids);
        for (const line of input.items) {
          check(line.unitPrice != null, 'Informe os preços.');
          total = total.plus(new Prisma.Decimal(line.unitPrice).mul(line.quantity));
        }
      }
      if (origin === 'opening') {
        check(input.items[0].unitPrice != null && !await tx.stockMovement.count({ where: { productId: ids[0] } }),
          'Saldo inicial exige preço e produto sem movimentos.');
      }
      if (input.movementId != null) {
        check(origin === 'return' && input.movementId, 'Referência inválida.');
        const out = await tx.stockMovement.findFirst({ where: { id: input.movementId, productId: ids[0], quantity: { lt: 0 }, type: { not: 'transfer' } } });
        const returned = await tx.stockMovement.aggregate({ where: { productId: ids[0], referenceType: 'return', referenceId: input.movementId },
          _sum: { quantity: true } });
        check(out && (returned._sum.quantity ?? 0) + input.items[0].quantity <= -out.quantity, 'Devolução acima da saída disponível.');
      }
      const header = await tx.inventoryEntry.create({ data: {
        tenantId, requestKey, origin, status: direct ? 'pending' : 'classified', receivedOn, purchasedOn, currency,
        supplierId, departmentId, invoiceNumber, invoiceSeries, invoiceKey: invoiceKey(supplierId, invoiceNumber, invoiceSeries),
        evidenceId, source: input.source, reason: input.reason, operatorId: a.userId, operatorName: a.name,
      } });
      for (const line of input.items) {
        const product = await tx.product.findFirstOrThrow({ where: { id: line.productId, tenantId } });
        if (transfer) {
          await postStock(tx, product, a, { entryId: header.id, type: 'transfer', currency, quantity: -line.quantity,
            departmentId: input.fromDepartmentId, unitPrice: null, referenceType: 'transfer', referenceId: header.id });
          product.currentStock -= line.quantity;
        }
        await postStock(tx, product, a, {
          entryId: header.id, currency, quantity: line.quantity, departmentId: direct ? line.departmentId ?? departmentId : departmentId,
          type: direct ? 'purchase' : origin, unitPrice: transfer || line.unitPrice == null ? null : new Prisma.Decimal(line.unitPrice),
          referenceType: transfer ? 'transfer' : input.movementId ? 'return' : 'inventory_entry',
          referenceId: transfer ? header.id : input.movementId ?? header.id, notes: input.notes,
        });
      }
      await tx.procurementAuditLog.create({ data: { tenantId, entityType: 'inventory_entry', entityId: header.id,
        action: 'created', actorUserId: a.userId, actorName: a.name, metadata: JSON.parse(JSON.stringify({ header, total: direct ? total : null })) } });
      return { id: header.id, status: header.status };
    });
    if (result.status === 'received' && 'requisitionId' in result && typeof result.requisitionId === 'string') {
      // The stock transaction has committed. Notification failures must not invite resubmission.
      await this.workflow.notifyInventoryReceipt(result.requisitionId).catch(() => undefined);
    }
    return result;
  }

  async history(a: Access, query: Record<string, string>) {
    const { tenantId } = a;
    const { from, to, productId, departmentId, status, supplierId, historical, entryId } = query;
    const rows = await this.db.stockMovement.findMany({
      where: { product: { tenantId }, ...(productId ? { productId } : {}),
        ...(entryId ? { entryId } : {}),
        ...(historical === '1' ? { type: 'adjustment', referenceType: null, referenceId: null, quantity: { gt: 0 } } : {}),
        ...(supplierId ? { entry: { tenantId, supplierId } } : {}) },
      include: { product: { select: { name: true, unit: true } }, department: { select: { tenantId: true, name: true } },
        entry: { include: { department: { select: { name: true } }, supplier: { select: { name: true } },
          order: { select: { orderNumber: true } }, requisition: { select: { departmentName: true } } } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const verified = await verifiedEntries(this.db, tenantId, rows.flatMap((m) => m.entry?.status === 'verified' ? [m.entry.id] : []));
    const returned = rows.flatMap((m) => m.entry?.status === 'returned' ? [m.entry.id] : []);
    const reasons = returned.length ? await this.db.procurementAuditLog.findMany({
      where: { tenantId, entityType: 'inventory_entry', entityId: { in: returned }, action: 'purchase_returned' },
      orderBy: { createdAt: 'desc' }, distinct: ['entityId'], select: { entityId: true, metadata: true },
    }) : [];
    const feedback = new Map(reasons.map((r) => [r.entityId, (r.metadata as { reason: string }).reason]));
    return rows.flatMap((m) => {
      const e = m.entry;
      if (e && e.tenantId !== tenantId) return [];
      const eligible = m.quantity > 0 && !m.referenceType && !m.referenceId && m.type === 'adjustment' &&
        (e ? e.historical : isHistoricalStockEntry(m.notes));
      if (historical === '1' && !eligible) return [];
      const day = e?.receivedOn.toISOString().slice(0,10) ?? dateKeyInBrazil(m.createdAt);
      const dep = e?.historical ? e.departmentId ?? m.departmentId : m.departmentId ?? e?.departmentId;
      const state = e?.status === 'verified' && !verified.has(e.id) ? 'pending' : e?.status ?? (eligible ? 'unclassified' : m.type === 'purchase' ? 'linked' : 'classified');
      if ((from && day < from) || (to && day > to) || (departmentId && (dep || 'none') !== departmentId) || (status && status !== state)) return [];
      const price = e?.origin === 'order' && !a.manage ? null : m.unitPrice;
      return [{ id: m.id, version: e?.updatedAt.toISOString() ?? m.createdAt.toISOString(), entryId: e?.id,
        origin: e?.origin ?? (eligible ? 'unclassified' : m.type === 'adjustment' && m.quantity < 0 ? 'withdrawal' : m.type), status: state, historical: eligible,
        date: day, product: m.product.name, productId: m.productId, unit: m.entryUnit ?? m.product.unit,
        quantity: m.quantity, currency: e?.currency ?? 'BRL', unitPrice: price?.toFixed(2), total: price?.mul(m.quantity).toFixed(2),
        department: (e?.historical ? e.department?.name : null) ?? (m.department?.tenantId === tenantId ? m.department.name : null)
          ?? e?.department?.name ?? e?.requisition?.departmentName,
        departmentId: dep, supplier: e?.supplier?.name, supplierId: e?.supplierId, invoice: e?.invoiceNumber, series: e?.invoiceSeries,
        order: e?.order?.orderNumber || e?.orderId || e?.requisitionId, evidenceId: e?.evidenceId,
        operator: e?.operatorName, notes: m.notes, source: e?.source, reason: e?.reason,
        feedback: e && feedback.get(e.id), canCorrect: e?.status === 'returned' && (e.operatorId === a.userId || a.manage) }];
    });
  }

  async trail(a: Access, id: string) {
    return this.db.procurementAuditLog.findMany({
      where: { tenantId: a.tenantId, entityType: 'stock_movement', entityId: id },
      select: { createdAt: true, actorName: true, action: true, metadata: a.manage && a.finance },
      orderBy: { createdAt: 'desc' },
    });
  }

  classify(a: Access, input: ClassificationInput) {
    if (!a.manage) throw new ForbiddenException();
    return this.write(async (tx) => {
      const { tenantId } = a;
      check(input.reason.trim(), 'Justifique a classificação.');
      await this.validateLinks(tx, a, input);
      const ids = input.selection.map((s) => s.id);
      check(!input.invoiceNumber || ids.length === 1, 'Informe a nota individualmente.');
      const { confirmed, previewId, ...changes } = input;
      const previewData = JSON.parse(JSON.stringify(changes));
      if (confirmed) {
        check(previewId, 'Confira a prévia antes de confirmar.');
        const preview = await tx.procurementAuditLog.findFirst({ where: {
          tenantId, entityType: 'inventory_classification', entityId: previewId, action: 'preview',
          actorUserId: a.userId, createdAt: { gte: new Date(Date.now() - 15 * 60_000) },
        } });
        check(preview && isDeepStrictEqual(preview.metadata, previewData), 'Prévia expirada ou alterada. Revise a seleção.');
      }
      const rows = await tx.stockMovement.findMany({
        where: { id: { in: ids }, product: { tenantId }, quantity: { gt: 0 }, type: 'adjustment', referenceType: null, referenceId: null },
        include: { entry: true, product: { select: { unit: true } } },
      });
      check(rows.length === ids.length, 'Seleção inválida ou repetida.');
      for (const row of rows) {
        const old = row.entry;
        check(old ? old.historical && old.tenantId === tenantId : isHistoricalStockEntry(row.notes), 'Movimento não classificável.');
        check((old?.updatedAt ?? row.createdAt).toISOString() === input.selection.find((s) => s.id === row.id)?.version,
          'Classificação alterada. Atualize a seleção.');
        if (old?.status === 'verified' && (!a.reconcile || old.operatorId === a.userId)) throw new ForbiddenException();
        if (old?.financeId) check(input.origin === 'direct' && input.supplierId === old.supplierId,
          'A classificação deve preservar o vínculo com a obrigação financeira e o fornecedor.');
        if (!input.confirmed) continue;
        const day = calendar(dateKeyInBrazil(row.createdAt));
        const data = { historical: true, origin: input.origin, status: input.origin === 'direct' ? 'pending' : 'classified',
          departmentId: input.departmentId || null, supplierId: input.supplierId || null, purchasedOn: input.origin === 'direct' ? day : null,
          invoiceNumber: input.invoiceNumber || null, invoiceSeries: input.invoiceSeries || null,
          invoiceKey: invoiceKey(input.supplierId, input.invoiceNumber, input.invoiceSeries),
          evidenceId: input.evidenceId || old?.evidenceId || null, reason: input.reason,
          financeId: old?.financeId ?? null, operatorId: old?.operatorId ?? a.userId, operatorName: old?.operatorName ?? a.name };
        const after = old ? await tx.inventoryEntry.update({ where: { id: old.id, updatedAt: old.updatedAt }, data }) :
          await tx.inventoryEntry.create({ data: { ...data, tenantId, receivedOn: day, requestKey: input.requestKey + ':' + row.id } });
        if (!old) await tx.stockMovement.update({ where: { id: row.id, entryId: null }, data: { entryId: after.id, entryUnit: row.entryUnit ?? row.product.unit } });
        await audit(tx, tenantId, a, row.id, old ? 'classification_corrected' : 'classified', { before: old, after, batch: input.requestKey });
      }
      if (!confirmed) {
        const token = randomUUID();
        await tx.procurementAuditLog.create({ data: { tenantId, entityType: 'inventory_classification',
          entityId: token, action: 'preview', actorUserId: a.userId, actorName: a.name, metadata: previewData } });
        return { count: rows.length, confirmed, previewId: token };
      }
      return { count: rows.length, confirmed };
    });
  }

  async reconciliation(a: Access) {
    requireReconciler(a);
    const entries = await this.db.inventoryEntry.findMany({
      where: { tenantId: a.tenantId, origin: 'direct', status: 'pending' },
      include: reviewInclude, orderBy: { receivedOn: 'asc' },
    });
    return entries.map((e) => reviewDocument(e, a));
  }

  async supportingDocument(a: Access, id: string) {
    requireReconciler(a);
    const e = await this.db.inventoryEntry.findFirst({
      where: { tenantId: a.tenantId, id, origin: 'direct', status: 'pending' }, select: { evidenceId: true },
    });
    if (!e?.evidenceId) throw new NotFoundException('Comprovante indisponível.');
    return this.download(a, e.evidenceId);
  }

  async obligations(a: Access, entryId: string, version: string) {
    const { e, review } = await reviewEntry(this.db, a, entryId, version);
    if (review.issue || !review.total || !e.evidenceId) return [];
    return eligibleExpenses(this.db, e, review.total);
  }

  returnEntry(a: Access, id: string, input: ReturnInput) {
    return this.write(async (tx) => {
      const { e } = await reviewEntry(tx, a, id, input.version);
      return transition(tx, a, e, 'returned', 'purchase_returned', {}, input.reason);
    });
  }

  correct(a: Access, id: string, input: CorrectionInput) {
    return this.write(async (tx) => {
      const { e } = await reviewEntry(tx, a, id, input.version, true);
      const evidenceId = input.evidenceId || e.evidenceId;
      check(evidenceId, 'Anexe o comprovante.');
      await this.evidence(tx, a, evidenceId);
      const invoiceNumber = input.invoiceNumber?.trim() || e.invoiceNumber;
      const invoiceSeries = input.invoiceSeries?.trim() || e.invoiceSeries;
      return transition(tx, a, e, 'pending', 'purchase_corrected', {
        invoiceNumber, invoiceSeries, evidenceId, invoiceKey: invoiceKey(e.supplierId, invoiceNumber, invoiceSeries),
      }, input.reason);
    });
  }

  verify(a: Access, entryId: string, input: VerifyInput) {
    return this.write(async (tx) => {
      const { e, review } = await reviewEntry(tx, a, entryId, input.version);
      check(!review.issue && review.total, review.issue || 'Confira os valores.');
      check(e.evidenceId, 'Esta compra aguarda documentação para conciliação.');
      await this.evidence(tx, a, e.evidenceId);
      await this.preventOverlap(tx, a.tenantId, e.movements.map((m) => m.productId));
      const [expense] = await eligibleExpenses(tx, e, review.total, input.financeId);
      check(expense && expense.id === input.financeId, 'Obrigação indisponível, já vinculada ou divergente da entrada.');
      return transition(tx, a, e, 'verified', 'purchase_verified', { financeId: expense.id,
        invoiceKey: invoiceKey(e.supplierId, e.invoiceNumber || expense.documentNumber, e.invoiceSeries) });
    });
  }
}

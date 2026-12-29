import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { verifiedEntries } from './inventory-entry.util';
import { Prisma } from '@prisma/client';
import { addDaysToDateKey, dayStartBrazil } from '../common/brazil-time.util';
import { purchaseItemId, PURCHASE_EXECUTION_SNAPSHOT } from './procurement-item-identity.util';
import { PrismaService } from '../prisma/prisma.service';
import { decimalToNumber } from './product-pricing.util';
import { INVENTORY_KIND_LABELS } from './inventory-kinds';
import { REQUISITION_STATUS_LABELS } from './purchase-workflow.constants';
import {
  consolidatePurchaseLines,
  dedupePurchaseOrders,
  isWithinInclusiveDate,
  isHistoricalStockEntry,
  latestPurchaseExecution,
  linesFromPurchaseDocument,
  normalizeDepartmentName,
  reconcileInventoryReceipt,
  normalizePurchaseCurrency,
  stockReceiptItems,
  orderIsCompletedPurchase,
  purchaseFullyReceived,
  requisitionPurchaseWasExecuted,
  resolvePurchaseReportPeriod,
  reportParameter,
  type ConsolidatedSourceLine,
} from './procurement-consolidated-report.util';

export const COMPRAS_REPORT_SCOPES = [
  'geral',
  'entradas',
  'saidas',
  'entradas_categoria',
  'saidas_categoria',
  'saidas_departamento',
  'cozinha',
  'requisicoes',
  'compras',
] as const;

export type ComprasReportScope = (typeof COMPRAS_REPORT_SCOPES)[number];

const KITCHEN_INVENTORY_KINDS = [
  'alimentacao',
  'nutricao_suplementacao',
  'alimentacao_viagem',
  'nutricao_hidratacao',
] as const;

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  purchase: 'Entrada — compra/recebimento',
  requisition: 'Saída — requisição',
  adjustment: 'Ajuste manual',
  opening: 'Saldo inicial',
  donation: 'Doação',
  return: 'Devolução',
  transfer: 'Transferência',
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  approved: 'Aprovado',
  received: 'Recebido',
  cancelled: 'Cancelado',
};

type RequisitionItem = {
  description?: string;
  quantity?: number;
  unit?: string;
  productId?: string;
};

function parseItems(raw: unknown): RequisitionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is RequisitionItem => !!x && typeof x === 'object');
}

function itemsSummary(raw: unknown): string {
  const items = parseItems(raw);
  if (items.length === 0) return '—';
  return items
    .slice(0, 4)
    .map((i) => {
      const qty = i.quantity != null ? `${i.quantity}` : '';
      const unit = i.unit?.trim() ? ` ${i.unit.trim()}` : '';
      return `${i.description ?? 'Item'}${qty ? ` (${qty}${unit})` : ''}`;
    })
    .join(' · ');
}

function dateRange(from?: string, to?: string): { gte?: Date; lte?: Date } {
  const range: { gte?: Date; lte?: Date } = {};
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    range.gte = new Date(`${from}T00:00:00.000Z`);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    range.lte = new Date(`${to}T23:59:59.999Z`);
  }
  return range;
}

function movementDirectionLabel(quantity: number): string {
  return quantity > 0 ? 'Entrada' : quantity < 0 ? 'Saída' : '—';
}

function inventoryKindLabel(kind: string | null | undefined): string {
  if (!kind?.trim()) return '—';
  return INVENTORY_KIND_LABELS[kind] ?? kind;
}

@Injectable()
export class ComprasReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async listDepartments(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new NotFoundException('Clube não encontrado');

    const cadastro = await this.prisma.inventoryDepartment.findMany({
      where: { tenantId, OR: [{ active: true }, { movements: { some: { quantity: { gt: 0 }, product: { tenantId } } } }] },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { name: true },
    });
    const fromCadastro = cadastro.map((r) => r.name.trim()).filter(Boolean);

    const rows = await this.prisma.purchaseRequisition.findMany({
      where: { tenantId, departmentName: { not: null } },
      select: { departmentName: true },
      distinct: ['departmentName'],
      orderBy: { departmentName: 'asc' },
    });

    const fromReq = rows
      .map((r) => r.departmentName?.trim())
      .filter((n): n is string => !!n);

    const merged = [...new Set([...fromCadastro, ...fromReq])].sort((a, b) =>
      a.localeCompare(b, 'pt-BR'),
    );
    return merged;
  }

  async buildReport(input: {
    tenantId: string;
    scope: string;
    from?: string;
    fromDate?: string;
    to?: string;
    toDate?: string;
    departmentName?: string;
    inventoryKind?: string;
  }) {
    const tenantId = input.tenantId?.trim();
    if (!tenantId) throw new BadRequestException('Informe o clube/empresa');

    const scopeRaw = (input.scope?.trim() || 'geral').toLowerCase();
    if (!COMPRAS_REPORT_SCOPES.includes(scopeRaw as ComprasReportScope)) {
      throw new BadRequestException('Escopo de relatório inválido');
    }
    const scope = scopeRaw as ComprasReportScope;

    const from = input.from?.trim() || input.fromDate?.trim();
    const to = input.to?.trim() || input.toDate?.trim();
    const createdAt = dateRange(from, to);
    const departmentFilter = input.departmentName?.trim().toUpperCase();
    const inventoryKindFilter = input.inventoryKind?.trim();

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true, tradeName: true },
    });
    if (!tenant) throw new NotFoundException('Clube não encontrado');

    const productWhere: Prisma.ProductWhereInput = { tenantId };
    if (inventoryKindFilter) productWhere.inventoryKind = inventoryKindFilter;

    const includeMovements =
      scope === 'geral' ||
      scope === 'entradas' ||
      scope === 'saidas' ||
      scope === 'entradas_categoria' ||
      scope === 'saidas_categoria' ||
      scope === 'saidas_departamento' ||
      scope === 'cozinha';

    const includeRequisitions = scope === 'geral' || scope === 'requisicoes';
    const includeOrders = scope === 'geral' || scope === 'compras' || scope === 'entradas';

    let movements: Array<{
      id: string;
      date: string;
      direction: string;
      type: string;
      typeLabel: string;
      productName: string;
      sku: string | null;
      unit: string | null;
      inventoryKind: string | null;
      inventoryKindLabel: string;
      quantity: number;
      unitPrice: number | null;
      totalValue: number | null;
      departmentName: string | null;
      referenceLabel: string | null;
      notes: string | null;
    }> = [];

    if (includeMovements) {
      const rows = await this.prisma.stockMovement.findMany({
        where: {
          ...(Object.keys(createdAt).length ? { createdAt } : {}),
          product: productWhere,
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 5000,
        include: {
          entry: { select: { origin: true, currency: true, department: { select: { name: true } } } },
          department: { select: { name: true } },
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              unit: true,
              inventoryKind: true,
              tenantId: true,
            },
          },
        },
      });

      const requisitionIds = [
        ...new Set(
          rows
            .filter((r) => r.referenceType === 'requisition' && r.referenceId)
            .map((r) => r.referenceId as string),
        ),
      ];

      const requisitionsById = new Map<string, { departmentName: string | null; requestedByName: string | null }>();
      if (requisitionIds.length > 0) {
        const reqs = await this.prisma.purchaseRequisition.findMany({
          where: { id: { in: requisitionIds }, tenantId },
          select: { id: true, departmentName: true, requestedByName: true },
        });
        for (const req of reqs) {
          requisitionsById.set(req.id, {
            departmentName: req.departmentName,
            requestedByName: req.requestedByName,
          });
        }
      }

      movements = rows
        .map((row) => {
          const linked = row.referenceId ? requisitionsById.get(row.referenceId) : undefined;
          const departmentName = row.department?.name ?? row.entry?.department?.name ?? linked?.departmentName ?? null;
          // This legacy stock output has only BRL columns.
          const price = row.entry && row.entry.currency !== 'BRL' ? null : row.unitPrice;
          const unitPrice = decimalToNumber(price);
          const totalValue = price?.mul(Math.abs(row.quantity)).toNumber() ?? null;

          return {
            id: row.id,
            date: row.createdAt.toISOString(),
            direction: movementDirectionLabel(row.quantity),
            type: row.type,
            typeLabel: row.entry?.origin === 'direct' ? 'Entrada — compra direta' :
              MOVEMENT_TYPE_LABELS[row.entry?.origin ?? row.type] ?? MOVEMENT_TYPE_LABELS[row.type] ?? row.type,
            productName: row.product.name,
            sku: row.product.sku,
            unit: row.entryUnit ?? row.product.unit,
            inventoryKind: row.product.inventoryKind,
            inventoryKindLabel: inventoryKindLabel(row.product.inventoryKind),
            quantity: row.quantity,
            unitPrice,
            totalValue,
            departmentName,
            referenceLabel:
              row.referenceType === 'requisition' && row.referenceId
                ? `Requisição ${row.referenceId.slice(0, 8)}…`
                : row.referenceType === 'order' && row.referenceId
                  ? `Pedido ${row.referenceId.slice(0, 8)}…`
                  : linked?.requestedByName
                    ? `Solicitante: ${linked.requestedByName}`
                    : null,
            notes: row.notes,
          };
        })
        .filter((row) => {
          if (scope === 'entradas') return row.quantity > 0;
          if (scope === 'saidas') return row.quantity < 0;
          if (scope === 'entradas_categoria') {
            if (row.quantity <= 0) return false;
            if (!inventoryKindFilter) return true;
            return row.inventoryKind === inventoryKindFilter;
          }
          if (scope === 'saidas_categoria') {
            if (row.quantity >= 0) return false;
            if (!inventoryKindFilter) return true;
            return row.inventoryKind === inventoryKindFilter;
          }
          if (scope === 'saidas_departamento') {
            if (row.quantity >= 0) return false;
            if (!departmentFilter) return true;
            const dept = row.departmentName?.toUpperCase() ?? '';
            return dept.includes(departmentFilter);
          }
          if (scope === 'cozinha') {
            const kitchenKind = row.inventoryKind
              ? KITCHEN_INVENTORY_KINDS.includes(
                  row.inventoryKind as (typeof KITCHEN_INVENTORY_KINDS)[number],
                )
              : false;
            const kitchenNote =
              row.notes?.toLowerCase().includes('cozinha') ||
              row.departmentName?.toUpperCase().includes('COZINHA');
            return kitchenKind || kitchenNote;
          }
          return true;
        });
    }

    let requisitions: Array<{
      id: string;
      date: string;
      departmentName: string | null;
      requestedByName: string | null;
      status: string;
      statusLabel: string;
      requestType: string | null;
      totalEstimated: number | null;
      approvedTotal: number | null;
      itemsSummary: string;
      justification: string | null;
    }> = [];

    if (includeRequisitions) {
      const reqWhere: Prisma.PurchaseRequisitionWhereInput = {
        tenantId,
        ...(Object.keys(createdAt).length ? { requestedAt: createdAt } : {}),
      };
      if (departmentFilter) {
        reqWhere.departmentName = { contains: departmentFilter, mode: 'insensitive' };
      }

      const rows = await this.prisma.purchaseRequisition.findMany({
        where: reqWhere,
        orderBy: [{ requestedAt: 'desc' }],
        take: 500,
        select: {
          id: true,
          requestedAt: true,
          departmentName: true,
          requestedByName: true,
          status: true,
          requestType: true,
          totalEstimated: true,
          approvedTotal: true,
          items: true,
          justification: true,
        },
      });

      requisitions = rows.map((row) => ({
        id: row.id,
        date: row.requestedAt.toISOString(),
        departmentName: row.departmentName,
        requestedByName: row.requestedByName,
        status: row.status,
        statusLabel: REQUISITION_STATUS_LABELS[row.status] ?? row.status,
        requestType: row.requestType,
        totalEstimated: row.totalEstimated ?? null,
        approvedTotal: row.approvedTotal ?? null,
        itemsSummary: itemsSummary(row.items),
        justification: row.justification,
      }));
    }

    let orders: Array<{
      id: string;
      date: string;
      orderNumber: string | null;
      status: string;
      statusLabel: string;
      supplierName: string;
      totalAmount: number | null;
      itemsSummary: string;
      requisitionDepartment: string | null;
    }> = [];

    if (includeOrders) {
      const orderWhere: Prisma.PurchaseOrderWhereInput = {
        tenantId,
        ...(Object.keys(createdAt).length ? { orderedAt: createdAt } : {}),
      };
      if (scope === 'compras') {
        orderWhere.status = { in: ['received', 'approved', 'sent'] };
      }

      const rows = await this.prisma.purchaseOrder.findMany({
        where: orderWhere,
        orderBy: [{ orderedAt: 'desc' }],
        take: 500,
        include: {
          supplier: { select: { name: true } },
          requisition: { select: { departmentName: true } },
        },
      });

      orders = rows.map((row) => ({
        id: row.id,
        date: row.orderedAt.toISOString(),
        orderNumber: row.orderNumber,
        status: row.status,
        statusLabel: ORDER_STATUS_LABELS[row.status] ?? row.status,
        supplierName: row.supplier.name,
        totalAmount: row.totalAmount ?? null,
        itemsSummary: itemsSummary(row.items),
        requisitionDepartment: row.requisition?.departmentName ?? null,
      }));
    }

    const summary = {
      movementCount: movements.length,
      entriesCount: movements.filter((m) => m.quantity > 0).length,
      exitsCount: movements.filter((m) => m.quantity < 0).length,
      requisitionCount: requisitions.length,
      orderCount: orders.length,
      totalEntryQty: movements.filter((m) => m.quantity > 0).reduce((s, m) => s + m.quantity, 0),
      totalExitQty: movements
        .filter((m) => m.quantity < 0)
        .reduce((s, m) => s + Math.abs(m.quantity), 0),
    };

    return {
      tenant: {
        id: tenant.id,
        name: tenant.tradeName?.trim() || tenant.name,
        slug: tenant.slug,
      },
      scope,
      period: { from: from ?? null, to: to ?? null },
      filters: {
        departmentName: departmentFilter ?? null,
        inventoryKind: inventoryKindFilter ?? null,
      },
      summary,
      movements,
      requisitions,
      orders,
    };
  }

  async listReportProducts(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new NotFoundException('Clube não encontrado');
    const products = await this.prisma.product.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, unit: true, inventoryKind: true },
    });
    const categories = await this.reportCategories(tenantId);
    return products.map((product) => ({
      ...product, categoryLabel: categories.get(product.inventoryKind) ?? inventoryKindLabel(product.inventoryKind),
    }));
  }

  private async reportCategories(tenantId: string) {
    const rows = await this.prisma.inventoryCategory.findMany({
      where: { OR: [{ tenantId }, { isSystem: true, tenantId: null }] },
      select: { slug: true, name: true },
    });
    return new Map(rows.map((row) => [row.slug, row.name]));
  }

  reportSuppliers(tenantId: string) {
    return this.prisma.supplier.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async buildConsolidatedPurchaseReport(input: {
    tenantId: string;
    periodMode?: string;
    year?: string;
    quarter?: string;
    month?: string;
    from?: string;
    to?: string;
    departmentName?: string;
    productId?: string;
    supplierId?: string;
    origin?: string;
    inventoryKind?: string;
  }) {
    const tenantId = input.tenantId?.trim();
    if (!tenantId) throw new BadRequestException('Informe o clube/empresa');
    const period = resolvePurchaseReportPeriod(input);
    const department = reportParameter(input.departmentName);
    const departmentFilter = department?.toLocaleUpperCase('pt-BR');
    const productFilter = reportParameter(input.productId) ?? null;
    const categoryFilter = reportParameter(input.inventoryKind) ?? null;

    const origin = reportParameter(input.origin);
    const supplierId = reportParameter(input.supplierId);
    if (origin && !['direct','order','requisition','historical','stock'].includes(origin)) throw new BadRequestException('Origem inválida.');
    const supplier = supplierId ? await this.prisma.supplier.findFirst({ where: { id: supplierId, tenantId }, select: { name: true } }) : null;
    if (supplierId && !supplier) throw new BadRequestException('Fornecedor inválido.');

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, slug: true, tradeName: true },
    });
    if (!tenant) throw new NotFoundException('Clube não encontrado');

    const orders = await this.prisma.purchaseOrder.findMany({
      where: {
        tenantId,
        status: { notIn: ['cancelled', 'draft'] },
        OR: [
          { status: 'received' },
          { status: 'approved', requisitionId: null, inventoryEntries: { some: { tenantId, origin: 'order' } } },
          { requisition: { tenantId, receipt: { isNot: null }, status: { in: [
            'recebimento_parcial', 'recebida_compras', 'aguardando_assinatura', 'concluida',
          ] } } },
          { requisition: { tenantId, approvals: { some: { role: 'efetivacao', decision: 'purchased' } } } },
        ],
      },
      include: {
        inventoryEntries: { where: { tenantId, origin: 'order' }, select: {
          department: { select: { name: true } },
          movements: { select: { entryItemId: true, quantity: true } },
        } },
        requisition: {
          select: {
            id: true,
            tenantId: true,
            departmentName: true,
            currency: true,
            status: true,
            items: true,
            receipt: { select: { receivedAt: true, metadata: true } },
            approvals: { select: { id: true, role: true, decision: true, decidedAt: true, notes: true } },
          },
        },
      },
    });

    const eligible = orders.filter((order) =>
      (!order.requisitionId || order.requisition?.tenantId === tenantId) &&
      (order.inventoryEntries.length > 0 && !order.requisitionId || orderIsCompletedPurchase({
        status: order.status,
        requisition: order.requisition?.tenantId === tenantId
          ? {
              status: order.requisition.status,
              purchaseExecuted: requisitionPurchaseWasExecuted(order.requisition.approvals),
              hasReceipt: !!order.requisition.receipt,
            }
          : null,
      })),
    );
    const coveredRequisitionIds = new Set(
      eligible.flatMap((order) => order.requisition?.tenantId === tenantId ? [order.requisition.id] : []),
    );
    const keptOrders = dedupePurchaseOrders(eligible);
    const lines: ConsolidatedSourceLine[] = [];
    const notices = new Set<string>();

    type PurchaseContext = {
      documentId: string;
      purchasedAt: Date;
      inPeriod: boolean;
      representedItems: ReturnType<typeof linesFromPurchaseDocument>['representedItems'];
      receiptItems: ReturnType<typeof stockReceiptItems>;
      unresolved: boolean;
      departmentName: string;
      currency: string;
    };
    const contexts = new Map<string, PurchaseContext>();
    const remember = (input: Parameters<typeof linesFromPurchaseDocument>[0], keys: string[], inPeriod: boolean) => {
      const document = linesFromPurchaseDocument(input);
      const departmentName = normalizeDepartmentName(input.departmentName);
      const currency = normalizePurchaseCurrency(input.currency);
      const context: PurchaseContext = {
        documentId: input.sourceId,
        purchasedAt: input.purchasedAt,
        inPeriod,
        representedItems: document.representedItems,
        receiptItems: input.applyPartialReceipt === false ? stockReceiptItems(input.receiptMetadata) : new Map(),
        unresolved: document.unresolvedDocument,
        departmentName,
        currency,
      };
      for (const key of keys) contexts.set(key, context);
      if (!inPeriod) return;
      lines.push(...document.lines.map((line) => ({ ...line, supplierId: input.supplierId, origin: input.origin })));
    };

    const executedOrders = keptOrders.map((order) => ({
      order,
      execution: latestPurchaseExecution(order.requisition?.approvals),
    }));

    const looseRequisitions = await this.prisma.purchaseRequisition.findMany({
      where: {
        tenantId,
        ...(coveredRequisitionIds.size > 0 ? { id: { notIn: [...coveredRequisitionIds] } } : {}),
        status: { notIn: ['cancelada', 'reprovada'] },
        OR: [
          { purchaseOrders: { none: { tenantId } } },
          { purchaseOrders: { some: { tenantId, status: { not: 'cancelled' } } } },
        ],
        AND: [{ OR: [
          { status: { in: ['recebida_compras', 'aguardando_assinatura', 'concluida', 'recebimento_parcial'] } },
          { approvals: { some: { role: 'efetivacao', decision: 'purchased' } } },
        ] }],
      },
      select: {
        id: true,
        status: true,
        departmentName: true,
        currency: true,
        items: true,
        receipt: { select: { receivedAt: true, metadata: true } },
        selectedQuote: { select: { requisitionId: true, supplierId: true, items: true } },
        approvals: { select: { id: true, role: true, decision: true, decidedAt: true, notes: true } },
      },
    });
    const executedRequisitions = looseRequisitions.map((request) => ({
      request,
      execution: latestPurchaseExecution(request.approvals),
    }));
    const approvalIds = [...executedOrders, ...executedRequisitions]
      .flatMap(({ execution }) => execution?.id ? [execution.id] : []);
    const snapshots = approvalIds.length ? await this.prisma.procurementAuditLog.findMany({
      where: { tenantId, entityType: 'purchase_approval', entityId: { in: approvalIds }, action: PURCHASE_EXECUTION_SNAPSHOT },
      select: { entityId: true, metadata: true },
    }) : [];
    const snapshotsByApproval = new Map(snapshots.map((row) => [
      row.entityId, row.metadata as { items?: unknown; actualAmount?: number } | null,
    ]));

    for (const { order, execution } of executedOrders) {
      const request = order.requisition;
      const snapshot = execution?.id ? snapshotsByApproval.get(execution.id) : null;
      // One date per document: execution, otherwise receipt, then standalone order.
      // Linked movements follow that date even when stock was posted later.
      const purchasedAt = execution?.decidedAt ?? request?.receipt?.receivedAt ?? order.orderedAt;
      const fullyReceived = purchaseFullyReceived({
        orderStatus: order.status,
        requisitionStatus: request?.status,
      });
      // The automatic quote-to-order path copies the estimate into totalAmount.
      const recordedAmount = snapshot?.actualAmount ?? execution?.actualAmount ?? (order.quoteId ? null : order.totalAmount);
      const items = Array.isArray(snapshot?.items) && snapshot.items.length ? snapshot.items : order.items;
      const posted = order.inventoryEntries.flatMap((e) => e.movements);
      const postedQuantities = !fullyReceived && posted.length && Array.isArray(items) ? items.map((item, index) => {
        const id = purchaseItemId((item as { requestItemId?: string })?.requestItemId) ?? 'line-' + index;
        return posted.filter((m) => m.entryItemId === id).reduce((sum, m) => sum + m.quantity, 0);
      }) : undefined;
      const keys = [`order:${order.id}`];
      if (request) keys.push(`requisition:${request.id}`);
      remember({
        sourceId: order.id,
        departmentName: request?.departmentName ?? order.inventoryEntries[0]?.department?.name ?? null,
        origin: 'order', supplierId: order.supplierId, postedQuantities,
        currency: request?.currency ?? null,
        items,
        requestItems: request?.items,
        partialStatus: !!postedQuantities || request?.status === 'recebimento_parcial',
        orderTotal: recordedAmount,
        pricingBreakdown: null,
        receiptMetadata: request?.receipt?.metadata ?? null,
        purchasedAt,
        applyPartialReceipt: !fullyReceived,
        recordedTotalOnly: true,
        hasRequisition: Boolean(request),
      }, keys, isWithinInclusiveDate(purchasedAt, period.from, period.to));
    }

    for (const { request, execution } of executedRequisitions) {
      const purchasedAt = execution?.decidedAt ?? request.receipt?.receivedAt ?? null;
      if (!purchasedAt) continue;
      const snapshot = execution?.id ? snapshotsByApproval.get(execution.id) : null;
      const quote = request.selectedQuote?.requisitionId === request.id ? request.selectedQuote : null;
      const immutableItems = [snapshot?.items, quote?.items].find((items) => Array.isArray(items) && items.length);
      remember({
        sourceId: request.id,
        supplierId: quote?.supplierId, origin: 'requisition',
        departmentName: request.departmentName,
        currency: request.currency,
        items: immutableItems ?? request.items,
        requestItems: request.items,
        partialStatus: request.status === 'recebimento_parcial',
        orderTotal: snapshot?.actualAmount ?? execution?.actualAmount ?? null,
        pricingBreakdown: null,
        receiptMetadata: request.receipt?.metadata ?? null,
        purchasedAt,
        applyPartialReceipt: !purchaseFullyReceived({ requisitionStatus: request.status }),
        recordedTotalOnly: true,
        hasRequisition: true,
        mutableDocument: immutableItems == null,
      }, [`requisition:${request.id}`], isWithinInclusiveDate(purchasedAt, period.from, period.to));
    }

    const referenceIds = [...contexts].filter(([, context]) => context.inPeriod)
      .map(([key]) => key.slice(key.indexOf(':') + 1));
    const movements = await this.prisma.stockMovement.findMany({
      where: {
        quantity: { gt: 0 },
        product: { tenantId },
        entryId: null,
        OR: [
          {
            createdAt: {
              // Include the historical daylight-saving hour, then check the local day.
              gte: new Date(dayStartBrazil(period.from).getTime() - 3_600_000),
              lt: dayStartBrazil(addDaysToDateKey(period.to, 1)),
            },
            OR: [
              { type: 'purchase' },
              { type: 'adjustment', referenceId: null, referenceType: null },
            ],
          },
          { type: 'purchase', referenceType: { in: ['order', 'requisition'] }, referenceId: { in: referenceIds } },
        ],
      },
      include: {
        department: { select: { name: true, tenantId: true } },
        product: { select: { id: true, name: true, unit: true, inventoryKind: true } },
      },
    });

    const accountedReceiptItems = new Set<string>();
    for (const movement of movements) {
      const manualEntry = movement.type === 'adjustment';
      if (manualEntry && !isHistoricalStockEntry(movement.notes)) continue;
      const isPurchaseReference = !!(movement.referenceType || movement.referenceId);
      const context = isPurchaseReference && movement.referenceId
        ? contexts.get(`${movement.referenceType}:${movement.referenceId}`)
        : undefined;
      if (!(context?.inPeriod ?? isWithinInclusiveDate(movement.createdAt, period.from, period.to))) continue;
      const receipt = context?.receiptItems.get(movement.id);
      const outcome = reconcileInventoryReceipt({
        linkedPurchase: isPurchaseReference,
        requestItemId: receipt?.requestItemId,
        productId: movement.productId,
        quantity: movement.quantity,
        representedItems: context?.representedItems,
        authoritativeReceiptItem: receipt,
        unresolvedDocument: !context || context.unresolved,
      });
      const itemId = receipt && context ? `${context.documentId}:${receipt.requestItemId}` : null;
      const duplicate = Boolean(itemId && accountedReceiptItems.has(itemId));
      if (itemId && outcome !== 'unresolved') accountedReceiptItems.add(itemId);
      if (outcome === 'represented' && !duplicate) continue;
      const unresolved = outcome === 'unresolved' || duplicate;
      // Linked entries can carry the requisition's estimated price.
      const unitPrice = isPurchaseReference ? null : decimalToNumber(movement.unitPrice);
      const departmentName = context?.departmentName ?? normalizeDepartmentName(
        movement.department?.tenantId === tenantId ? movement.department.name : null,
      );
      const currency = context?.currency ?? 'BRL';
      lines.push({
        productId: movement.productId,
        sourceKey: movement.id,
        description: movement.product.name,
        unit: receipt?.unit || movement.product.unit?.trim() || '',
        quantity: unresolved ? 0 : movement.quantity,
        amount: unresolved || unitPrice == null ? null : Math.round(movement.quantity * unitPrice * 100) / 100,
        currency,
        departmentName,
        categoryLabel: INVENTORY_KIND_LABELS[movement.product.inventoryKind] ?? movement.product.inventoryKind,
        purchasedAt: context?.purchasedAt ?? movement.createdAt,
        manualEntry,
        origin: manualEntry ? 'historical' : 'stock',
        provisional: manualEntry || isPurchaseReference,
        reconciliationOnly: unresolved,
      });
    }

    // Structured order receipts are represented by the existing document above.
    // Reclassification replaces the legacy view, never the original stock movement.
    const entries = await this.prisma.inventoryEntry.findMany({
      where: { tenantId, origin: 'direct', purchasedOn: { gte: new Date(period.from), lte: new Date(period.to) } },
      include: {
        department: { select: { name: true } },
        movements: { where: { quantity: { gt: 0 }, product: { tenantId } },
          include: { department: { select: { name: true } }, product: { select: { name: true, unit: true } } } },
      },
    });
    const confirmed = await verifiedEntries(this.prisma, tenantId, entries.filter((e) => e.status === 'verified').map((e) => e.id));
    for (const e of entries) {
      const verified = confirmed.has(e.id);
      for (const m of e.movements) {
        lines.push({
          productId: m.productId, sourceKey: m.id, description: m.product.name, unit: m.entryUnit ?? m.product.unit,
          supplierId: e.supplierId, origin: e.historical ? 'historical' : 'direct', quantity: m.quantity,
          amount: m.unitPrice?.mul(m.quantity).toNumber() ?? null, currency: e.currency,
          departmentName: normalizeDepartmentName(e.historical ? e.department?.name : m.department?.name ?? e.department?.name),
          categoryLabel: null, purchasedAt: e.purchasedOn!, provisional: !verified, pendingDirect: !verified,
        });
      }
    }

    const productIds = [...new Set(lines.map((line) => line.productId).filter((id): id is string => !!id))];
    const products = productIds.length
      ? await this.prisma.product.findMany({
          where: { tenantId, id: { in: productIds } },
          select: { id: true, name: true, unit: true, inventoryKind: true },
        })
      : [];
    const productById = new Map(products.map((product) => [product.id, product]));
    const categories = await this.reportCategories(tenantId);
    const label = (kind: string) => categories.get(kind) ?? inventoryKindLabel(kind);
    if (categoryFilter && !categories.has(categoryFilter) &&
        !await this.prisma.product.findFirst({ where: { tenantId, inventoryKind: categoryFilter }, select: { id: true } })) {
      throw new BadRequestException('Categoria inválida para a empresa selecionada.');
    }
    if (productFilter && !productById.has(productFilter)) {
      const selected = await this.prisma.product.findFirst({
        where: { id: productFilter, tenantId },
        select: { id: true, name: true, unit: true, inventoryKind: true },
      });
      if (!selected) throw new BadRequestException('Produto inválido para a empresa selecionada.');
      productById.set(selected.id, selected);
    }

    const filtered: ConsolidatedSourceLine[] = [];
    const manualEntries: ConsolidatedSourceLine[] = [];
    const pendingDirect: ConsolidatedSourceLine[] = [];
    let unassignedEntries = 0;
    for (const line of lines) {
      if ((origin && origin !== line.origin) || (supplierId && supplierId !== line.supplierId)) continue;
      const product = line.productId ? productById.get(line.productId) : undefined;
      const matchesProduct = (!productFilter || product?.id === productFilter) &&
        (!categoryFilter || product?.inventoryKind === categoryFilter);
      if (departmentFilter && line.departmentName.toLocaleUpperCase('pt-BR') !== departmentFilter) {
        if (matchesProduct && line.manualEntry && line.departmentName === normalizeDepartmentName(null)) unassignedEntries++;
        continue;
      }
      if (!matchesProduct) {
        if (!product && line.provisional) {
          notices.add('Há itens sem vínculo comprovado com o catálogo. Eles ficaram fora do filtro de produto ou categoria.');
        }
        continue;
      }
      if (!line.manualEntry && !line.pendingDirect && line.provisional) {
        notices.add(line.reconciliationOnly
          ? 'Há itens ou movimentos sem conciliação. Quantidades e valores não comprovados ficaram fora dos totais.'
          : 'Há documentos com vínculo ou rateio pendente. Os totais sinalizados são provisórios.');
      }
      if (!line.reconciliationOnly && line.amount == null) {
        notices.add('Há itens com valor indisponível. Os totais afetados não foram calculados.');
      }
      const target = line.manualEntry ? manualEntries : line.pendingDirect ? pendingDirect : filtered;
      target.push({
        ...line,
        description: product?.name?.trim() || line.description,
        unit: line.unit || product?.unit?.trim() || '',
        categoryLabel: product ? label(product.inventoryKind) : line.categoryLabel,
      });
    }
    if (pendingDirect.length) notices.add('Compras diretas pendentes de conciliação não integram o total confirmado.');
    if (manualEntries.length) {
      notices.add(`Entradas manuais de estoque (${manualEntries.length}) sem confirmação de compra. Os valores de entrada são provisórios e não integram os totais de compras.`);
    }
    const productName = productFilter ? productById.get(productFilter)?.name ?? null : null;
    const categoryLabel = categoryFilter ? label(categoryFilter) : null;

    return {
      tenant: {
        id: tenant.id,
        name: tenant.tradeName?.trim() || tenant.name,
        slug: tenant.slug,
      },
      filters: {
        periodMode: period.periodMode,
        year: period.year,
        quarter: period.quarter,
        month: period.month,
        from: period.from,
        to: period.to,
        periodLabel: period.periodLabel,
        departmentName: department ?? null,
        productId: productFilter,
        productName,
        supplierId, supplierName: supplier?.name, origin,
        inventoryKind: categoryFilter,
        categoryLabel,
      },
      currencies: consolidatePurchaseLines(filtered),
      pendingDirect: consolidatePurchaseLines(pendingDirect),
      manualEntries: consolidatePurchaseLines(manualEntries),
      unassignedEntries,
      hasPeriodRecords: lines.length > 0,
      reconciliationNotices: [...notices],
    };
  }
}

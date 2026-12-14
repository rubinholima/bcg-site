import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PURCHASE_EXECUTION_SNAPSHOT } from './procurement-item-identity.util';
import { PrismaService } from '../prisma/prisma.service';
import { decimalToNumber } from './product-pricing.util';
import { INVENTORY_KIND_LABELS } from './inventory-kinds';
import { REQUISITION_STATUS_LABELS } from './purchase-workflow.constants';
import {
  consolidatePurchaseLines,
  dedupePurchaseOrders,
  isWithinInclusiveDate,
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
      where: { tenantId, active: true },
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
          const departmentName =
            row.department?.name ??
            linked?.departmentName ??
            (row.notes?.toUpperCase().includes('COZINHA') ? 'COZINHA' : null);

          const unitPrice = row.unitPrice != null ? decimalToNumber(row.unitPrice) : null;
          const totalValue = unitPrice != null ? Math.abs(row.quantity) * unitPrice : null;

          return {
            id: row.id,
            date: row.createdAt.toISOString(),
            direction: movementDirectionLabel(row.quantity),
            type: row.type,
            typeLabel: MOVEMENT_TYPE_LABELS[row.type] ?? row.type,
            productName: row.product.name,
            sku: row.product.sku,
            unit: row.product.unit,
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
    return this.prisma.product.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, unit: true, inventoryKind: true },
    });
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
    inventoryKind?: string;
  }) {
    const tenantId = input.tenantId?.trim();
    if (!tenantId) throw new BadRequestException('Informe o clube/empresa');
    const period = resolvePurchaseReportPeriod(input);
    const departmentFilter = input.departmentName?.trim().toLocaleUpperCase('pt-BR') || null;
    const productFilter = input.productId?.trim() || null;
    const categoryFilter = input.inventoryKind?.trim() || null;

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
          { requisition: { tenantId, approvals: { some: { role: 'efetivacao', decision: 'purchased' } } } },
        ],
      },
      include: {
        requisition: {
          select: {
            id: true,
            tenantId: true,
            departmentName: true,
            currency: true,
            status: true,
            items: true,
            receipt: { select: { receivedAt: true, metadata: true } },
            approvals: { select: { role: true, decision: true, decidedAt: true, notes: true } },
          },
        },
      },
    });

    const eligible = orders.filter((order) =>
      orderIsCompletedPurchase({
        status: order.status,
        requisition: order.requisition?.tenantId === tenantId
          ? {
              status: order.requisition.status,
              purchaseExecuted: requisitionPurchaseWasExecuted(order.requisition.approvals),
            }
          : null,
      }),
    );
    const coveredRequisitionIds = new Set(
      eligible.flatMap((order) => order.requisition?.tenantId === tenantId ? [order.requisition.id] : []),
    );
    const keptOrders = dedupePurchaseOrders(eligible);
    const lines: ConsolidatedSourceLine[] = [];
    const notices: Array<{ message: string; department: string; productId?: string | null }> = [];

    type PurchaseContext = {
      documentId: string;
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
        representedItems: document.representedItems,
        receiptItems: input.applyPartialReceipt === false ? stockReceiptItems(input.receiptMetadata) : new Map(),
        unresolved: document.unresolvedDocument,
        departmentName,
        currency,
      };
      for (const key of keys) contexts.set(key, context);
      if (!inPeriod) return;
      lines.push(...document.lines);
      if (document.unresolvedDocument) {
        notices.push({ department: departmentName, message: `Documento ${input.sourceId}: há itens ou quantidades sem vínculo comprovado.` });
      }
      if (document.lines.some((line) => line.amount == null && !line.reconciliationOnly)) {
        notices.push({ department: departmentName, message: `Documento ${input.sourceId}: valor indisponível para um ou mais itens.` });
      }
    };

    for (const order of keptOrders) {
      const request = order.requisition?.tenantId === tenantId ? order.requisition : null;
      const execution = latestPurchaseExecution(request?.approvals);
      const purchasedAt = execution?.decidedAt ?? request?.receipt?.receivedAt ?? order.orderedAt;
      const fullyReceived = purchaseFullyReceived({
        orderStatus: order.status,
        requisitionStatus: request?.status,
      });
      const recordedAmount = execution?.actualAmount ?? order.totalAmount ?? null;
      const keys = [`order:${order.id}`];
      if (request) keys.push(`requisition:${request.id}`);
      remember({
        sourceId: order.id,
        departmentName: request?.departmentName ?? null,
        currency: request?.currency ?? null,
        items: order.items,
        orderTotal: recordedAmount,
        pricingBreakdown: null,
        receiptMetadata: request?.receipt?.metadata ?? null,
        purchasedAt,
        applyPartialReceipt: !fullyReceived,
        recordedTotalOnly: true,
        hasRequisition: Boolean(request),
        unresolvedRelationship: Boolean(order.requisitionId && !request),
      }, keys, isWithinInclusiveDate(purchasedAt, period.from, period.to));
    }

    const looseRequisitions = await this.prisma.purchaseRequisition.findMany({
      where: {
        tenantId,
        ...(coveredRequisitionIds.size > 0 ? { id: { notIn: [...coveredRequisitionIds] } } : {}),
        status: { notIn: ['cancelada', 'reprovada'] },
        OR: [
          { status: { in: ['recebida_compras', 'aguardando_assinatura', 'concluida', 'recebimento_parcial'] } },
          { approvals: { some: { role: 'efetivacao', decision: 'purchased' } } },
        ],
      },
      select: {
        id: true,
        status: true,
        departmentName: true,
        currency: true,
        items: true,
        receipt: { select: { receivedAt: true, metadata: true } },
        selectedQuote: { select: { requisitionId: true, items: true } },
        approvals: { select: { id: true, role: true, decision: true, decidedAt: true, notes: true } },
      },
    });
    const executedRequisitions = looseRequisitions.map((request) => ({
      request,
      execution: latestPurchaseExecution(request.approvals),
    }));
    const approvalIds = executedRequisitions.flatMap(({ execution }) => execution?.id ? [execution.id] : []);
    const snapshots = approvalIds.length ? await this.prisma.procurementAuditLog.findMany({
      where: { tenantId, entityType: 'purchase_approval', entityId: { in: approvalIds }, action: PURCHASE_EXECUTION_SNAPSHOT },
      select: { entityId: true, metadata: true },
    }) : [];
    const snapshotsByApproval = new Map(snapshots.map((row) => [
      row.entityId, row.metadata as { items?: unknown; actualAmount?: number } | null,
    ]));
    for (const { request, execution } of executedRequisitions) {
      const purchasedAt = execution?.decidedAt ?? request.receipt?.receivedAt ?? null;
      if (!purchasedAt) continue;
      const snapshot = execution?.id ? snapshotsByApproval.get(execution.id) : null;
      const quote = request.selectedQuote?.requisitionId === request.id ? request.selectedQuote : null;
      const immutableItems = snapshot?.items ?? quote?.items;
      remember({
        sourceId: request.id,
        departmentName: request.departmentName,
        currency: request.currency,
        items: immutableItems ?? request.items,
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

    const movements = await this.prisma.stockMovement.findMany({
      where: {
        type: 'purchase',
        createdAt: {
          gte: new Date(`${period.from}T00:00:00.000Z`),
          lte: new Date(`${period.to}T23:59:59.999Z`),
        },
        product: { tenantId },
      },
      include: {
        department: { select: { name: true } },
        product: { select: { id: true, name: true, unit: true, inventoryKind: true } },
      },
    });

    const accountedReceiptItems = new Set<string>();
    for (const movement of movements) {
      const isPurchaseReference = movement.referenceType === 'requisition' || movement.referenceType === 'order';
      const context = isPurchaseReference && movement.referenceId
        ? contexts.get(`${movement.referenceType}:${movement.referenceId}`)
        : undefined;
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
      const itemId = receipt?.requestItemId;
      const duplicate = Boolean(itemId && accountedReceiptItems.has(itemId));
      if (itemId && outcome !== 'unresolved') accountedReceiptItems.add(itemId);
      if (outcome === 'represented' && !duplicate) continue;
      const unresolved = outcome === 'unresolved' || duplicate;
      const unitPrice = decimalToNumber(movement.unitPrice);
      const departmentName = unresolved || receipt
        ? context?.departmentName ?? normalizeDepartmentName(movement.department?.name)
        : normalizeDepartmentName(movement.department?.name);
      const currency = unresolved || receipt ? context?.currency ?? 'BRL' : 'BRL';
      if (unresolved) {
        notices.push({
          department: departmentName,
          productId: movement.productId,
          message: `Movimento ${movement.id} (${movement.product.name})${context ? `, documento ${context.documentId}` : ''}: vínculo com o item de compra não comprovado. Movimento pendente de conciliação e excluído do valor contabilizado.`,
        });
      }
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
        purchasedAt: movement.createdAt,
        provisional: unresolved,
        reconciliationOnly: unresolved,
      });
    }

    const productIds = [...new Set(lines.map((line) => line.productId).filter((id): id is string => !!id))];
    const products = productIds.length
      ? await this.prisma.product.findMany({
          where: { tenantId, id: { in: productIds } },
          select: { id: true, name: true, unit: true, inventoryKind: true },
        })
      : [];
    const productById = new Map(products.map((product) => [product.id, product]));
    let productName: string | null = null;
    if (productFilter && !productById.has(productFilter)) {
      const selected = await this.prisma.product.findFirst({
        where: { id: productFilter, tenantId },
        select: { id: true, name: true, unit: true, inventoryKind: true },
      });
      if (selected) productById.set(selected.id, selected);
    }

    const filtered = lines.flatMap((line) => {
      const product = line.productId ? productById.get(line.productId) : undefined;
      if (departmentFilter && line.departmentName.toLocaleUpperCase('pt-BR') !== departmentFilter) return [];
      if ((productFilter && line.productId !== productFilter) || (categoryFilter && product?.inventoryKind !== categoryFilter)) {
        if (!line.provisional || line.productId) return [];
        return [{ ...line, quantity: 0, amount: null, reconciliationOnly: true }];
      }
      return [
        {
          ...line,
          description: product?.name?.trim() || line.description,
          unit: line.unit || product?.unit?.trim() || '',
          categoryLabel: product
            ? (INVENTORY_KIND_LABELS[product.inventoryKind] ?? product.inventoryKind)
            : line.categoryLabel,
        },
      ];
    });

    if (productFilter) productName = productById.get(productFilter)?.name ?? null;

    const categoryLabel = categoryFilter
      ? (INVENTORY_KIND_LABELS[categoryFilter] ?? categoryFilter)
      : null;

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
        departmentName: input.departmentName?.trim() || null,
        productId: productFilter,
        productName,
        inventoryKind: categoryFilter,
        categoryLabel,
      },
      currencies: consolidatePurchaseLines(filtered),
      reconciliationNotices: notices.filter((notice) =>
        (!departmentFilter || notice.department.toLocaleUpperCase('pt-BR') === departmentFilter) &&
        (!productFilter || !notice.productId || notice.productId === productFilter),
      ).map((notice) => notice.message),
    };
  }
}

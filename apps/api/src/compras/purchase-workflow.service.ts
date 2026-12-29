import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { dateKeyInBrazil } from '../common/brazil-time.util';
import { evidenceMime } from './inventory-entry.util';
import { S3Service } from '../s3/s3.service';
import { requisitionPurchaseWasExecuted } from './procurement-consolidated-report.util';
import { receiveInventory } from './inventory-receipt.util';
import { PrismaService } from '../prisma/prisma.service';
import { HelloSignService } from '../hello-sign/hello-sign.service';
import { StockMovementsService } from './stock-movements.service';
import { WorkflowNotifyService } from './workflow-notify.service';
import {
  APPROVAL_ROLE,
  DEFAULT_PURCHASE_SETTINGS,
  REQUISITION_STATUS,
  requisitionInclude,
} from './purchase-workflow.constants';
import { cadastroEmail, cadastroUpper, cadastroUpperRequired } from '../common/cadastro-text';
import { ProcurementAuditService } from './procurement-audit.service';
import {
  computeItemsSubtotal,
  computeQuoteGrandTotal,
  type QuotePricingBreakdown,
} from './procurement-quote-totals.util';
import {
  footballPurchasePrepared,
  FOOTBALL_MANAGER_MISSING,
  FOOTBALL_MANUAL_STATUS_BLOCKED,
  PURCHASE_EXECUTOR_MISSING,
  hasFootballManagerApproval,
  isFootballPurchaseDepartment,
} from './purchase-football-gate.util';

import { identifyRequestItems, linkDocumentItems, PURCHASE_EXECUTION_SNAPSHOT } from './procurement-item-identity.util';

interface RequisitionItem {
  requestItemId?: string;
  productId?: string;
  description: string;
  quantity: number;
  unit?: string;
  estimatedUnitPrice?: number;
  isPatrimonial?: boolean;
}

function parseRequisitionItems(raw: unknown): RequisitionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw as RequisitionItem[];
}

@Injectable()
export class PurchaseWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly helloSign: HelloSignService,
    private readonly stockMovements: StockMovementsService,
    private readonly notify: WorkflowNotifyService,
    private readonly audit: ProcurementAuditService,
    private readonly s3: S3Service,
  ) {}

  async getSettings(tenantId: string) {
    const row = await this.prisma.purchaseSetting.findUnique({ where: { tenantId } });
    if (row) return row;
    return {
      ...DEFAULT_PURCHASE_SETTINGS,
      tenantId,
      id: null,
      purchaseExecutorUserId: null as string | null,
    };
  }

  async listAllSettings() {
    const [tenants, settings] = await Promise.all([
      this.prisma.tenant.findMany({
        select: { id: true, name: true, slug: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.purchaseSetting.findMany(),
    ]);
    const byTenant = new Map(settings.map((s) => [s.tenantId, s]));
    return tenants.map((t) => {
      const row = byTenant.get(t.id);
      return {
        tenantId: t.id,
        tenantName: t.name,
        tenantSlug: t.slug,
        approvalThresholdBrl: row?.approvalThresholdBrl ?? DEFAULT_PURCHASE_SETTINGS.approvalThresholdBrl,
        minQuotes: row?.minQuotes ?? DEFAULT_PURCHASE_SETTINGS.minQuotes,
        maxQuotes: row?.maxQuotes ?? DEFAULT_PURCHASE_SETTINGS.maxQuotes,
        comprasNotifyEmail: row?.comprasNotifyEmail ?? null,
        comprasNotifyPhone: row?.comprasNotifyPhone ?? null,
        financeiroNotifyEmail: row?.financeiroNotifyEmail ?? null,
        financeiroNotifyPhone: row?.financeiroNotifyPhone ?? null,
        tiNotifyEmail: row?.tiNotifyEmail ?? null,
        tiNotifyPhone: row?.tiNotifyPhone ?? null,
        diretoriaNotifyEmail: row?.diretoriaNotifyEmail ?? null,
        diretoriaNotifyPhone: row?.diretoriaNotifyPhone ?? null,
        purchaseExecutorUserId: row?.purchaseExecutorUserId ?? null,
        hasSavedSettings: !!row,
      };
    });
  }

  async upsertSettings(
    tenantId: string,
    data: {
      approvalThresholdBrl?: number;
      minQuotes?: number;
      maxQuotes?: number;
      comprasNotifyEmail?: string | null;
      comprasNotifyPhone?: string | null;
      financeiroNotifyEmail?: string | null;
      financeiroNotifyPhone?: string | null;
      tiNotifyEmail?: string | null;
      tiNotifyPhone?: string | null;
      diretoriaNotifyEmail?: string | null;
      diretoriaNotifyPhone?: string | null;
      purchaseExecutorUserId?: string | null;
    },
  ) {
    const notifyFields = {
      ...(data.comprasNotifyEmail !== undefined && {
        comprasNotifyEmail: cadastroEmail(data.comprasNotifyEmail),
      }),
      ...(data.comprasNotifyPhone !== undefined && {
        comprasNotifyPhone: data.comprasNotifyPhone?.trim() || null,
      }),
      ...(data.financeiroNotifyEmail !== undefined && {
        financeiroNotifyEmail: cadastroEmail(data.financeiroNotifyEmail),
      }),
      ...(data.financeiroNotifyPhone !== undefined && {
        financeiroNotifyPhone: data.financeiroNotifyPhone?.trim() || null,
      }),
      ...(data.tiNotifyEmail !== undefined && {
        tiNotifyEmail: cadastroEmail(data.tiNotifyEmail),
      }),
      ...(data.tiNotifyPhone !== undefined && {
        tiNotifyPhone: data.tiNotifyPhone?.trim() || null,
      }),
      ...(data.diretoriaNotifyEmail !== undefined && {
        diretoriaNotifyEmail: cadastroEmail(data.diretoriaNotifyEmail),
      }),
      ...(data.diretoriaNotifyPhone !== undefined && {
        diretoriaNotifyPhone: data.diretoriaNotifyPhone?.trim() || null,
      }),
      ...(data.purchaseExecutorUserId !== undefined && {
        purchaseExecutorUserId: data.purchaseExecutorUserId?.trim() || null,
      }),
    };
    return this.prisma.purchaseSetting.upsert({
      where: { tenantId },
      create: {
        tenantId,
        approvalThresholdBrl: data.approvalThresholdBrl ?? DEFAULT_PURCHASE_SETTINGS.approvalThresholdBrl,
        minQuotes: data.minQuotes ?? DEFAULT_PURCHASE_SETTINGS.minQuotes,
        maxQuotes: data.maxQuotes ?? DEFAULT_PURCHASE_SETTINGS.maxQuotes,
        ...notifyFields,
      },
      update: {
        ...(data.approvalThresholdBrl != null && { approvalThresholdBrl: data.approvalThresholdBrl }),
        ...(data.minQuotes != null && { minQuotes: data.minQuotes }),
        ...(data.maxQuotes != null && { maxQuotes: data.maxQuotes }),
        ...notifyFields,
      },
    });
  }

  async findRequisition(id: string) {
    const row = await this.prisma.purchaseRequisition.findUnique({
      where: { id },
      include: requisitionInclude,
    });
    if (!row) throw new NotFoundException('Requisição não encontrada');
    return row;
  }

  async findAll(filters?: {
    tenantId?: string;
    status?: string;
    requestType?: string;
    requestedByUserId?: string;
    procurementInbox?: boolean;
    allowed?: string[] | null;
  }) {
    const where: Record<string, unknown> = {};
    if (filters?.tenantId) where.tenantId = filters.tenantId;
    else if (filters?.allowed) where.tenantId = { in: filters.allowed };
    if (filters?.status) where.status = filters.status;
    if (filters?.requestType) where.requestType = filters.requestType;
    if (filters?.requestedByUserId) where.requestedByUserId = filters.requestedByUserId;
    const rows = await this.prisma.purchaseRequisition.findMany({
      where,
      orderBy: [{ requestedAt: 'desc' }],
      include: requisitionInclude,
    });
    if (!filters?.procurementInbox) return rows;
    return rows.filter((row) => {
      if (!isFootballPurchaseDepartment(row.departmentName)) return true;
      return hasFootballManagerApproval(row.approvals);
    });
  }

  async findPendingApprovals(
    role: 'gerente' | 'financeiro' | 'diretoria',
    tenantId?: string, allowed?: string[] | null,
  ) {
    const status =
      role === APPROVAL_ROLE.GERENTE
        ? REQUISITION_STATUS.AGUARDANDO_GERENTE
        : role === APPROVAL_ROLE.FINANCEIRO
          ? REQUISITION_STATUS.AGUARDANDO_FINANCEIRO
          : REQUISITION_STATUS.AGUARDANDO_DIRETORIA;
    return this.findAll({ tenantId, status, allowed });
  }

  async createRequisition(input: {
    tenantId: string;
    requestedByUserId?: string;
    requestedByName: string;
    requesterEmail?: string;
    requestType?: string;
    departmentName?: string;
    justification?: string;
    items: RequisitionItem[];
    totalEstimated?: number;
    isPatrimonial?: boolean;
  }) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: input.tenantId } });
    if (!tenant) throw new NotFoundException('Empresa não encontrada');
    const isPatrimonial =
      input.isPatrimonial ??
      input.items.some((i) => i.isPatrimonial === true);
    return this.prisma.purchaseRequisition.create({
      data: {
        tenantId: input.tenantId,
        requestedByUserId: input.requestedByUserId ?? null,
        requestedByName: cadastroUpperRequired(input.requestedByName),
        requesterEmail: cadastroEmail(input.requesterEmail),
        requestType: input.requestType ?? 'compra',
        departmentName: cadastroUpper(input.departmentName),
        justification: input.justification ?? null,
        items: identifyRequestItems(input.items.map((i) => ({
          ...i,
          description: cadastroUpperRequired(i.description),
          unit: i.unit ? cadastroUpperRequired(i.unit) : i.unit,
        }))) as object,
        totalEstimated: input.totalEstimated ?? null,
        isPatrimonial,
        status: REQUISITION_STATUS.RASCUNHO,
      },
      include: requisitionInclude,
    });
  }

  async updateRequisition(
    id: string,
    input: Partial<{
      justification: string;
      items: RequisitionItem[];
      totalEstimated: number;
      isPatrimonial: boolean;
      departmentName: string;
    }>,
    userId?: string,
  ) {
    const req = await this.findRequisition(id);
    if (req.status !== REQUISITION_STATUS.RASCUNHO) {
      throw new BadRequestException('Só é possível editar requisições em rascunho.');
    }
    if (userId && req.requestedByUserId && req.requestedByUserId !== userId) {
      throw new ForbiddenException('Você não pode editar esta requisição.');
    }
    return this.prisma.purchaseRequisition.update({
      where: { id, status: req.status, updatedAt: req.updatedAt },
      data: {
        ...(input.justification !== undefined && { justification: input.justification }),
        ...(input.items != null && {
          items: identifyRequestItems(input.items.map((i) => ({
            ...i,
            description: cadastroUpperRequired(i.description),
            unit: i.unit ? cadastroUpperRequired(i.unit) : i.unit,
          })), req.items) as object,
        }),
        ...(input.totalEstimated !== undefined && { totalEstimated: input.totalEstimated }),
        ...(input.isPatrimonial !== undefined && { isPatrimonial: input.isPatrimonial }),
        ...(input.departmentName !== undefined && {
          departmentName: cadastroUpper(input.departmentName),
        }),
      },
      include: requisitionInclude,
    });
  }

  async submitRequisition(id: string, userId?: string) {
    const req = await this.findRequisition(id);
    const resubmit = req.status === REQUISITION_STATUS.AGUARDANDO_INFORMACAO;
    if (req.status !== REQUISITION_STATUS.RASCUNHO && !resubmit) {
      throw new BadRequestException('Requisição já foi enviada.');
    }
    if (userId && req.requestedByUserId && req.requestedByUserId !== userId) {
      throw new ForbiddenException('Você não pode enviar esta requisição.');
    }
    if (userId) await this.assertActorTenant(userId, req.tenantId);
    const football = isFootballPurchaseDepartment(req.departmentName);
    const updated = await this.prisma.purchaseRequisition.update({
      where: { id, status: req.status, updatedAt: req.updatedAt },
      data: {
        status: football ? REQUISITION_STATUS.AGUARDANDO_GERENTE : REQUISITION_STATUS.ENVIADA,
      },
      include: requisitionInclude,
    });
    if (!football) {
      void this.notify
        .notifyNewRequisition({
          tenantId: updated.tenantId,
          tenantName: updated.tenant.name,
          requisitionId: updated.id,
          requestedByName: updated.requestedByName ?? 'Solicitante',
          requestType: updated.requestType,
          departmentName: updated.departmentName,
          justification: updated.justification,
        })
        .catch(() => undefined);
      return updated;
    }
    const managers = await this.resolveFootballManagers(req.tenantId);
    if (!managers.length) {
      return { ...updated, configurationIssue: FOOTBALL_MANAGER_MISSING };
    }
    await this.notify.expirePurchaseNotices(updated.id);
    for (const manager of managers) {
      await this.notify.notifyPurchaseUserOnce({
        userId: manager.id,
        title: 'Nova requisição de compra',
        message: [
          'Uma nova requisição do Futebol aguarda sua aprovação.',
          `Abrir: /dashboard/futebol/aprovacoes-compras`,
          this.notify.purchaseMarker(updated.id),
        ].join('\n'),
        createdByUserId: userId ?? manager.id,
      });
    }
    return updated;
  }

  /** Compras pode ajustar o status operacionalmente (sem pular validações críticas de reprovação). */
  async setStatusByCompras(
    requisitionId: string,
    status: string,
    actor: { userId?: string; name: string },
    reason?: string,
  ) {
    const req = await this.findRequisition(requisitionId);
    const validStatuses = Object.values(REQUISITION_STATUS);
    if (!validStatuses.includes(status as (typeof REQUISITION_STATUS)[keyof typeof REQUISITION_STATUS])) {
      throw new BadRequestException('Status inválido.');
    }
    if (status === req.status) {
      return req;
    }
    if (status === REQUISITION_STATUS.REPROVADA && !reason?.trim()) {
      throw new BadRequestException('Informe o motivo da reprovação.');
    }
    await this.assertActorTenant(actor.userId, req.tenantId);
    this.assertFootballManualStatus(req, status);

    const data: {
      status: string;
      rejectionReason?: string | null;
      approvedTotal?: number | null;
    } = { status };

    if (status === REQUISITION_STATUS.REPROVADA) {
      data.rejectionReason = reason!.trim();
    } else if (req.status === REQUISITION_STATUS.REPROVADA) {
      data.rejectionReason = null;
    }

    if (status === REQUISITION_STATUS.APROVADA && req.approvedTotal == null) {
      data.approvedTotal =
        req.selectedQuote?.totalAmount ?? req.totalEstimated ?? null;
    }

    const shouldLogDecision =
      status === REQUISITION_STATUS.APROVADA || status === REQUISITION_STATUS.REPROVADA;

    if (shouldLogDecision) {
      await this.prisma.purchaseApproval.create({
        data: {
          requisitionId,
          role: 'compras',
          approverUserId: actor.userId ?? null,
          approverName: cadastroUpperRequired(actor.name),
          decision: status === REQUISITION_STATUS.APROVADA ? 'approved' : 'rejected',
          notes: reason?.trim() || null,
        },
      });
    }

    return this.prisma.purchaseRequisition.update({
      where: { id: requisitionId, status: req.status, updatedAt: req.updatedAt },
      data,
      include: requisitionInclude,
    });
  }

  async startQuotation(id: string, actorUserId?: string) {
    const req = await this.findRequisition(id);
    if (actorUserId) await this.assertActorTenant(actorUserId, req.tenantId);
    this.assertFootballManagerApproved(req);
    if (req.status !== REQUISITION_STATUS.ENVIADA && req.status !== REQUISITION_STATUS.EM_COTACAO) {
      throw new BadRequestException('Requisição não está disponível para cotação.');
    }
    return this.prisma.purchaseRequisition.update({
      where: { id },
      data: { status: REQUISITION_STATUS.EM_COTACAO },
      include: requisitionInclude,
    });
  }

  async addQuote(
    requisitionId: string,
    input: {
      supplierId?: string;
      supplierName: string;
      items: Array<{
        requestItemId?: string;
        description: string;
        quantity: number;
        unit?: string;
        unitPrice: number;
        productUrl?: string;
        tax?: number;
        shipping?: number;
        discount?: number;
      }>;
      totalAmount: number;
      deliveryDays?: number;
      notes?: string;
      marketplace?: string;
      cartUrl?: string;
      attachmentUrl?: string;
      paymentTerms?: string;
      validUntil?: string;
      pricingBreakdown?: {
        tax?: number;
        shipping?: number;
        discount?: number;
        otherCosts?: number;
      };
    },
  ) {
    const req = await this.findRequisition(requisitionId);
    this.assertFootballManagerApproved(req);
    if (req.status !== REQUISITION_STATUS.EM_COTACAO) {
      throw new BadRequestException('Requisição não está em cotação.');
    }
    const settings = await this.getSettings(req.tenantId);
    const maxQuotes = settings.maxQuotes ?? DEFAULT_PURCHASE_SETTINGS.maxQuotes;
    if (req.quotes.length >= maxQuotes) {
      throw new BadRequestException(`Máximo de ${maxQuotes} cotações por requisição.`);
    }
    if (input.supplierId) {
      const supplier = await this.prisma.supplier.findUnique({ where: { id: input.supplierId } });
      if (!supplier || supplier.tenantId !== req.tenantId) {
        throw new BadRequestException('Fornecedor inválido.');
      }
      if (supplier.status !== 'active') {
        throw new BadRequestException('Fornecedor inativo ou bloqueado não pode receber cotação.');
      }
    }
    const normalizedItems = linkDocumentItems(input.items, req.items).map((i) => ({
      ...i,
      description: cadastroUpperRequired(i.description),
      unit: i.unit ? cadastroUpperRequired(i.unit) : i.unit,
    }));
    const itemsSubtotal = computeItemsSubtotal(normalizedItems);
    const totalAmount =
      input.totalAmount != null && !Number.isNaN(input.totalAmount)
        ? input.totalAmount
        : computeQuoteGrandTotal(itemsSubtotal, input.pricingBreakdown as QuotePricingBreakdown);
    const quote = await this.prisma.purchaseQuote.create({
      data: {
        requisitionId,
        supplierId: input.supplierId ?? null,
        supplierName: cadastroUpperRequired(input.supplierName),
        items: normalizedItems as object,
        totalAmount,
        deliveryDays: input.deliveryDays ?? null,
        notes: [input.notes?.trim(), input.marketplace ? `Marketplace: ${input.marketplace}` : null, input.cartUrl ? `Carrinho: ${input.cartUrl}` : null]
          .filter(Boolean)
          .join('\n') || null,
        attachmentUrl: input.attachmentUrl ?? null,
        paymentTerms: input.paymentTerms?.trim() || null,
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        pricingBreakdown: input.pricingBreakdown ? (input.pricingBreakdown as object) : undefined,
      },
    });
    void this.audit.log({
      tenantId: req.tenantId,
      entityType: 'purchase_quote',
      entityId: quote.id,
      action: 'quote_entered',
      metadata: { requisitionId, supplierId: input.supplierId ?? null },
    });
    return this.findRequisition(requisitionId);
  }

  async removeQuote(requisitionId: string, quoteId: string) {
    const req = await this.findRequisition(requisitionId);
    if (req.status !== REQUISITION_STATUS.EM_COTACAO) {
      throw new BadRequestException('Não é possível remover cotação neste status.');
    }
    const quote = req.quotes.find((q) => q.id === quoteId);
    if (!quote) throw new NotFoundException('Cotação não encontrada');
    await this.prisma.purchaseQuote.delete({ where: { id: quoteId } });
    if (req.selectedQuoteId === quoteId) {
      await this.prisma.purchaseRequisition.update({
        where: { id: requisitionId },
        data: { selectedQuoteId: null, approvedTotal: null },
      });
    }
    return this.findRequisition(requisitionId);
  }

  async selectQuote(
    requisitionId: string,
    quoteId: string,
    justification?: string,
    actor?: { userId?: string; name?: string },
  ) {
    const req = await this.findRequisition(requisitionId);
    this.assertFootballManagerApproved(req);
    if (req.status !== REQUISITION_STATUS.EM_COTACAO) {
      throw new BadRequestException('Selecione a cotação vencedora durante a fase de cotação.');
    }
    const quote = req.quotes.find((q) => q.id === quoteId);
    if (!quote) throw new NotFoundException('Cotação não encontrada');
    const lowest = [...req.quotes].sort((a, b) => a.totalAmount - b.totalAmount)[0];
    const isNonLowest = lowest && lowest.id !== quoteId;
    if (isNonLowest && !justification?.trim()) {
      throw new BadRequestException(
        'Informe a justificativa ao escolher uma proposta que não é a de menor valor total.',
      );
    }
    await this.prisma.$transaction([
      this.prisma.purchaseQuote.updateMany({
        where: { requisitionId },
        data: { isWinner: false, winnerJustification: null },
      }),
      this.prisma.purchaseQuote.update({
        where: { id: quoteId },
        data: {
          isWinner: true,
          winnerJustification: justification?.trim() || null,
        },
      }),
      this.prisma.purchaseRequisition.update({
        where: { id: requisitionId, status: req.status, updatedAt: req.updatedAt },
        data: {
          selectedQuoteId: quoteId,
          approvedTotal: quote.totalAmount,
        },
      }),
    ]);
    void this.audit.log({
      tenantId: req.tenantId,
      entityType: 'purchase_requisition',
      entityId: requisitionId,
      action: 'winner_selected',
      actorUserId: actor?.userId,
      actorName: actor?.name,
      metadata: {
        quoteId,
        supplierName: quote.supplierName,
        totalAmount: quote.totalAmount,
        justification: justification?.trim() || null,
        lowestTotal: lowest?.totalAmount ?? null,
      },
    });
    return this.findRequisition(requisitionId);
  }

  async createManualQuotation(input: {
    tenantId: string;
    title: string;
    description?: string;
    quoteDeadline?: string;
    currency?: string;
    notes?: string;
    items: RequisitionItem[];
    supplierIds?: string[];
    actor: { userId?: string; name: string; email?: string };
  }) {
    if (!input.title?.trim()) throw new BadRequestException('Informe o título da cotação.');
    if (!input.items?.length) throw new BadRequestException('Informe ao menos um item.');
    const tenant = await this.prisma.tenant.findUnique({ where: { id: input.tenantId } });
    if (!tenant) throw new NotFoundException('Empresa não encontrada');
    const req = await this.prisma.purchaseRequisition.create({
      data: {
        tenantId: input.tenantId,
        title: input.title.trim(),
        originKind: 'manual_quotation',
        requestedByUserId: input.actor.userId ?? null,
        responsibleUserId: input.actor.userId ?? null,
        requestedByName: cadastroUpperRequired(input.actor.name),
        requesterEmail: cadastroEmail(input.actor.email),
        requestType: 'compra',
        departmentName: cadastroUpper('COMPRAS — COTAÇÃO'),
        justification: input.description?.trim() || input.notes?.trim() || null,
        items: identifyRequestItems(input.items.map((i) => ({
          ...i,
          description: cadastroUpperRequired(i.description),
          unit: i.unit ? cadastroUpperRequired(i.unit) : i.unit ?? 'un',
        }))) as object,
        quoteDeadline: input.quoteDeadline ? new Date(input.quoteDeadline) : null,
        currency: input.currency?.trim() || 'BRL',
        status: REQUISITION_STATUS.EM_COTACAO,
      },
      include: requisitionInclude,
    });
    void this.audit.log({
      tenantId: req.tenantId,
      entityType: 'purchase_requisition',
      entityId: req.id,
      action: 'quotation_created',
      actorUserId: input.actor.userId,
      actorName: input.actor.name,
      metadata: { originKind: 'manual_quotation', title: req.title },
    });
    return req;
  }

  async quotationInboxCounts(tenantId?: string, allowed?: string[] | null) {
    const base = tenantId ? { tenantId } : allowed ? { tenantId: { in: allowed } } : {};
    const [emCotacao, aguardandoAprovacao, emCompra] = await Promise.all([
      this.prisma.purchaseRequisition.count({
        where: { ...base, status: REQUISITION_STATUS.EM_COTACAO },
      }),
      this.prisma.purchaseRequisition.count({
        where: {
          ...base,
          status: {
            in: [
              REQUISITION_STATUS.AGUARDANDO_GERENTE,
              REQUISITION_STATUS.AGUARDANDO_FINANCEIRO,
              REQUISITION_STATUS.AGUARDANDO_DIRETORIA,
            ],
          },
        },
      }),
      this.prisma.purchaseRequisition.count({
        where: { ...base, status: REQUISITION_STATUS.EM_COMPRA },
      }),
    ]);
    const invitesAwaiting = await this.prisma.purchaseQuoteInvite.count({
      where: {
        ...(tenantId ? { tenantId } : {}),
        status: 'pending',
      },
    });
    return {
      emCotacao,
      aguardandoAprovacao,
      emCompra,
      aguardandoFornecedor: invitesAwaiting,
    };
  }

  async submitForApproval(requisitionId: string) {
    const req = await this.findRequisition(requisitionId);
    if (req.status !== REQUISITION_STATUS.EM_COTACAO) {
      throw new BadRequestException('Requisição deve estar em cotação.');
    }
    const settings = await this.getSettings(req.tenantId);
    const minQuotes = settings.minQuotes ?? DEFAULT_PURCHASE_SETTINGS.minQuotes;
    if (req.quotes.length < minQuotes) {
      throw new BadRequestException(`Informe no mínimo ${minQuotes} cotações.`);
    }
    if (!req.selectedQuoteId) {
      throw new BadRequestException('Selecione a cotação vencedora antes de enviar para aprovação.');
    }
    if (isFootballPurchaseDepartment(req.departmentName)) {
      this.assertFootballManagerApproved(req);
      throw new BadRequestException(
        'Requisição de futebol segue para efetivação da compra, não para uma nova aprovação do gerente.',
      );
    }
    const total = req.approvedTotal ?? req.selectedQuote?.totalAmount ?? 0;
    const threshold = settings.approvalThresholdBrl ?? DEFAULT_PURCHASE_SETTINGS.approvalThresholdBrl;
    const updated = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: {
        status: REQUISITION_STATUS.AGUARDANDO_GERENTE,
        approvedTotal: total,
      },
      include: requisitionInclude,
    });
    void this.notify
      .notifyPendingGerente({
        tenantName: updated.tenant.name,
        requestedByName: updated.requestedByName ?? 'Solicitante',
        totalAmount: Number(total),
      })
      .catch(() => undefined);
    return updated;
  }

  async approve(
    requisitionId: string,
    role: 'gerente' | 'financeiro' | 'diretoria',
    approver: { userId?: string; name: string },
    notes?: string,
  ) {
    const req = await this.findRequisition(requisitionId);
    const settings = await this.getSettings(req.tenantId);
    const threshold = settings.approvalThresholdBrl ?? DEFAULT_PURCHASE_SETTINGS.approvalThresholdBrl;
    const total = req.approvedTotal ?? 0;

    if (role === APPROVAL_ROLE.GERENTE) {
      if (req.status !== REQUISITION_STATUS.AGUARDANDO_GERENTE) {
        throw new BadRequestException('Requisição não aguarda aprovação do gerente.');
      }
      const football = isFootballPurchaseDepartment(req.departmentName);
      const actor = await this.assertActorTenant(approver.userId, req.tenantId);
      if (football) this.assertFootballManagerActor(actor);
      await this.prisma.purchaseApproval.create({
        data: {
          requisitionId,
          role: APPROVAL_ROLE.GERENTE,
          approverUserId: approver.userId ?? null,
          approverName: cadastroUpperRequired(approver.name),
          decision: 'approved',
          notes: notes ?? null,
        },
      });
      if (football) {
        const updated = await this.prisma.purchaseRequisition.update({
          where: { id: requisitionId },
          data: {
            status: req.selectedQuoteId
              ? REQUISITION_STATUS.EM_COTACAO
              : REQUISITION_STATUS.ENVIADA,
          },
          include: requisitionInclude,
        });
        await this.notifyProcurementHandoff(updated, approver.userId);
        return updated;
      }
      const updated = await this.prisma.purchaseRequisition.update({
        where: { id: requisitionId },
        data: { status: REQUISITION_STATUS.AGUARDANDO_FINANCEIRO },
        include: requisitionInclude,
      });
      void this.notify
        .notifyPendingFinanceiro({
          tenantId: updated.tenantId,
          tenantName: updated.tenant.name,
          requisitionId: updated.id,
          requestedByName: updated.requestedByName ?? 'Solicitante',
          totalAmount: Number(total),
        })
        .catch(() => undefined);
      return updated;
    }

    if (role === APPROVAL_ROLE.FINANCEIRO) {
      if (isFootballPurchaseDepartment(req.departmentName)) {
        throw new ForbiddenException(
          'Requisição de futebol não segue para aprovação financeira neste fluxo.',
        );
      }
      if (req.status !== REQUISITION_STATUS.AGUARDANDO_FINANCEIRO) {
        throw new BadRequestException('Requisição não aguarda aprovação financeira.');
      }
      await this.prisma.purchaseApproval.create({
        data: {
          requisitionId,
          role: APPROVAL_ROLE.FINANCEIRO,
          approverUserId: approver.userId ?? null,
          approverName: cadastroUpperRequired(approver.name),
          decision: 'approved',
          notes: notes ?? null,
        },
      });
      const nextStatus =
        total > threshold
          ? REQUISITION_STATUS.AGUARDANDO_DIRETORIA
          : REQUISITION_STATUS.APROVADA;
      const updated = await this.prisma.purchaseRequisition.update({
        where: { id: requisitionId },
        data: { status: nextStatus },
        include: requisitionInclude,
      });
      if (nextStatus === REQUISITION_STATUS.AGUARDANDO_DIRETORIA) {
        void this.notify
          .notifyPendingDiretoria({
            tenantId: updated.tenantId,
            tenantName: updated.tenant.name,
            requestedByName: updated.requestedByName ?? 'Solicitante',
            totalAmount: Number(total),
          })
          .catch(() => undefined);
      }
      return updated;
    }

    if (isFootballPurchaseDepartment(req.departmentName)) {
      throw new ForbiddenException('Requisição de futebol não segue para aprovação da diretoria neste fluxo.');
    }
    if (req.status !== REQUISITION_STATUS.AGUARDANDO_DIRETORIA) {
      throw new BadRequestException('Requisição não aguarda aprovação da diretoria.');
    }
    await this.prisma.purchaseApproval.create({
      data: {
        requisitionId,
        role: APPROVAL_ROLE.DIRETORIA,
        approverUserId: approver.userId ?? null,
        approverName: cadastroUpperRequired(approver.name),
        decision: 'approved',
        notes: notes ?? null,
      },
    });
    const final = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: { status: REQUISITION_STATUS.APROVADA },
      include: requisitionInclude,
    });
    void this.audit.log({
      tenantId: req.tenantId,
      entityType: 'purchase_requisition',
      entityId: requisitionId,
      action: 'approval',
      actorUserId: approver.userId,
      actorName: approver.name,
      metadata: { role, decision: 'approved' },
    });
    return final;
  }

  async reject(
    requisitionId: string,
    role: 'gerente' | 'financeiro' | 'diretoria',
    approver: { userId?: string; name: string },
    reason: string,
  ) {
    const req = await this.findRequisition(requisitionId);
    const validStatuses: string[] = [
      REQUISITION_STATUS.AGUARDANDO_GERENTE,
      REQUISITION_STATUS.AGUARDANDO_FINANCEIRO,
      REQUISITION_STATUS.AGUARDANDO_DIRETORIA,
    ];
    if (!validStatuses.includes(req.status)) {
      throw new BadRequestException('Requisição não está aguardando aprovação.');
    }
    if (!reason?.trim()) {
      throw new BadRequestException('Informe o motivo da reprovação.');
    }
    if (isFootballPurchaseDepartment(req.departmentName)) {
      if (role !== APPROVAL_ROLE.GERENTE || req.status !== REQUISITION_STATUS.AGUARDANDO_GERENTE) {
        throw new ForbiddenException('A decisão sobre esta requisição cabe à Gerência de Futebol.');
      }
      const actor = await this.assertActorTenant(approver.userId, req.tenantId);
      this.assertFootballManagerActor(actor);
    }
    await this.prisma.purchaseApproval.create({
      data: {
        requisitionId,
        role,
        approverUserId: approver.userId ?? null,
        approverName: cadastroUpperRequired(approver.name),
        decision: 'rejected',
        notes: reason,
      },
    });
    const rejected = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: {
        status: REQUISITION_STATUS.REPROVADA,
        rejectionReason: reason,
      },
      include: requisitionInclude,
    });
    void this.audit.log({
      tenantId: req.tenantId,
      entityType: 'purchase_requisition',
      entityId: requisitionId,
      action: 'rejection',
      actorUserId: approver.userId,
      actorName: approver.name,
      metadata: { role, reason },
    });
    await this.notifyRequesterDecision(rejected, approver.userId, 'Sua requisição de compra não foi aprovada.');
    return rejected;
  }

  async createOrder(requisitionId: string) {
    const req = await this.findRequisition(requisitionId);
    if (isFootballPurchaseDepartment(req.departmentName)) {
      this.assertFootballManagerApproved(req);
      throw new BadRequestException(
        'A compra de futebol é confirmada pelo responsável da efetivação, não pela ordem automática.',
      );
    }
    if (req.status !== REQUISITION_STATUS.APROVADA) {
      throw new BadRequestException('Requisição precisa estar aprovada para gerar ordem de compra.');
    }
    if (!req.selectedQuote) {
      throw new BadRequestException('Cotação vencedora não definida.');
    }
    const quote = req.selectedQuote;
    const supplierId = quote.supplierId;
    if (!supplierId) {
      throw new BadRequestException('Cotação vencedora precisa de fornecedor cadastrado para gerar OP.');
    }
    const order = await this.prisma.purchaseOrder.create({
      data: {
        tenantId: req.tenantId,
        requisitionId,
        quoteId: quote.id,
        supplierId,
        items: quote.items as object,
        totalAmount: quote.totalAmount,
        status: 'sent',
        orderNumber: `OP-${Date.now().toString().slice(-8)}`,
      },
    });
    await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: { status: REQUISITION_STATUS.EM_COMPRA },
    });
    void this.audit.log({
      tenantId: req.tenantId,
      entityType: 'purchase_order',
      entityId: order.id,
      action: 'purchase_order_generated',
      metadata: { requisitionId, quoteId: quote.id, supplierId },
    });
    const quoteItems = parseRequisitionItems(quote.items) as Array<
      RequisitionItem & { unitPrice?: number }
    >;
    for (const item of quoteItems) {
      if (!item.productId) continue;
      const unitPrice =
        item.unitPrice ??
        item.estimatedUnitPrice ??
        quote.totalAmount / Math.max(quoteItems.length, 1);
      await this.prisma.product.update({
        where: { id: item.productId },
        data: {
          lastSupplierId: supplierId,
          purchasePrice: unitPrice,
          currentPrice: unitPrice,
        },
      });
    }
    return { requisition: await this.findRequisition(requisitionId), order };
  }

  async receiveGoods(
    requisitionId: string,
    input: {
      receivedByName: string;
      assetCategoryId?: string;
      location?: string;
      partial?: boolean;
      receivedQuantities?: Array<{ requestItemId?: string; description: string; quantity: number }>;
    },
    actor: { userId: string; name: string },
  ) {
    const req = await this.findRequisition(requisitionId);
    await this.assertActorTenant(actor.userId, req.tenantId);
    this.assertFootballManagerApproved(req);
    if (isFootballPurchaseDepartment(req.departmentName) &&
        (!footballPurchasePrepared(req.approvals) || !requisitionPurchaseWasExecuted(req.approvals))) {
      throw new ForbiddenException('Recebimento exige aprovação, preparação e efetivação da compra do Futebol.');
    }
    if (!req.isPatrimonial) {
      const result = await this.prisma.$transaction((tx) => receiveInventory(tx, req.tenantId, actor, {
        requisitionId, receipt: input, requestKey: randomUUID(), today: dateKeyInBrazil(new Date()),
      }), { isolationLevel: 'Serializable' });
      const received = await this.findRequisition(requisitionId);
      if (result.status === 'received') await this.notifyRequesterDecision(received, undefined, 'O material da sua requisição foi recebido.');
      return received;
    }
    if (
      req.status !== REQUISITION_STATUS.EM_COMPRA &&
      req.status !== REQUISITION_STATUS.RECEBIMENTO_PARCIAL
    ) {
      throw new BadRequestException('Requisição deve estar em compra para registrar recebimento.');
    }
    const items = parseRequisitionItems(req.items);
    const order = req.purchaseOrders[0];
    const stockReceiptItems: Array<{ movementId: string; requestItemId: string; productId: string; quantity: number; unit?: string }> = [];
    const totalValue = req.approvedTotal ?? req.selectedQuote?.totalAmount ?? null;

    if (!input.partial && req.isPatrimonial) {
      if (!input.assetCategoryId) {
        throw new BadRequestException('Informe a categoria patrimonial para bens patrimoniais.');
      }
      const category = await this.prisma.assetCategory.findUnique({
        where: { id: input.assetCategoryId },
      });
      if (!category || category.tenantId !== req.tenantId) {
        throw new BadRequestException('Categoria patrimonial inválida.');
      }
      for (const item of items) {
        await this.prisma.asset.create({
          data: {
            tenantId: req.tenantId,
            categoryId: input.assetCategoryId,
            description: cadastroUpperRequired(item.description),
            location: cadastroUpper(input.location),
            responsibleName: req.requestedByName,
            acquisitionDate: new Date(),
            acquisitionValue: item.estimatedUnitPrice
              ? item.estimatedUnitPrice * item.quantity
              : totalValue
                ? totalValue / Math.max(items.length, 1)
                : null,
            status: 'em_uso',
            purchaseRequisitionId: requisitionId,
            purchaseOrderId: order?.id ?? null,
          },
        });
      }
    }

    if (order && !input.partial) {
      await this.prisma.purchaseOrder.update({
        where: { id: order.id },
        data: { status: 'received' },
      });
    }

    const receiptMetadata = input.partial
      ? { partial: true, receivedQuantities: input.receivedQuantities ?? [] }
      : { partial: false, stockReceiptItems };
    await this.prisma.purchaseReceipt.upsert({
      where: { requisitionId },
      create: {
        requisitionId,
        receivedByName: cadastroUpperRequired(input.receivedByName),
        signatureStatus: 'pending',
        metadata: receiptMetadata,
      },
      update: {
        receivedByName: cadastroUpperRequired(input.receivedByName),
        receivedAt: new Date(),
        metadata: receiptMetadata,
      },
    });

    const received = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: {
        status: input.partial
          ? REQUISITION_STATUS.RECEBIMENTO_PARCIAL
          : REQUISITION_STATUS.RECEBIDA_COMPRAS,
      },
      include: requisitionInclude,
    });
    if (!input.partial) {
      await this.notifyRequesterDecision(
        received,
        undefined,
        'O material da sua requisição foi recebido.',
      );
    }
    return received;
  }

  async sendReceiptSignature(requisitionId: string, signerEmail: string, signerName?: string) {
    const req = await this.findRequisition(requisitionId);
    if (
      req.status !== REQUISITION_STATUS.RECEBIDA_COMPRAS &&
      req.status !== REQUISITION_STATUS.AGUARDANDO_ASSINATURA
    ) {
      throw new BadRequestException('Recebimento ainda não registrado.');
    }
    if (!this.helloSign.isConfigured()) {
      throw new BadRequestException('HelloSign não configurado.');
    }
    const normalizedSignerEmail = cadastroEmail(signerEmail);
    if (!normalizedSignerEmail) {
      throw new BadRequestException('E-mail do signatário é obrigatório.');
    }
    const normalizedSignerName = signerName ? cadastroUpperRequired(signerName) : null;
    const pdfBuffer = await this.buildReceiptPdf(req);
    const result = await this.helloSign.sendForSignature({
      fileBuffer: pdfBuffer,
      fileName: `Termo recebimento ${req.id.slice(-6)}.pdf`,
      agreementName: `Termo de recebimento — ${req.requestedByName}`,
      signerEmail: normalizedSignerEmail,
      signerName: normalizedSignerName ?? undefined,
      signatureField: { page: 1, x: 100, y: 650 },
    });

    const previousMetadata = req.receipt?.metadata;
    const metadata = previousMetadata && typeof previousMetadata === 'object' && !Array.isArray(previousMetadata)
      ? { ...previousMetadata }
      : {};
    if (result.signingUrl) metadata.signingUrl = result.signingUrl;
    else delete metadata.signingUrl;
    await this.prisma.purchaseReceipt.upsert({
      where: { requisitionId },
      create: {
        requisitionId,
        signerEmail: normalizedSignerEmail,
        signerName: normalizedSignerName,
        helloSignRequestId: result.signatureRequestId,
        signatureStatus: 'sent',
        metadata,
      },
      update: {
        signerEmail: normalizedSignerEmail,
        signerName: normalizedSignerName,
        helloSignRequestId: result.signatureRequestId,
        signatureStatus: 'sent',
        metadata,
      },
    });

    return this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: { status: REQUISITION_STATUS.AGUARDANDO_ASSINATURA },
      include: requisitionInclude,
    });
  }

  async syncReceiptSignature(requisitionId: string) {
    const req = await this.findRequisition(requisitionId);
    const receipt = req.receipt;
    if (!receipt?.helloSignRequestId) {
      throw new BadRequestException('Termo não enviado para assinatura.');
    }
    const { status } = await this.helloSign.getSignatureRequestStatus(receipt.helloSignRequestId);
    const signed = ['signed', 'complete', 'closed'].includes(status.toLowerCase());
    if (signed) {
      await this.prisma.purchaseReceipt.update({
        where: { requisitionId },
        data: { signatureStatus: 'signed', signedAt: new Date() },
      });
      const completed = await this.prisma.purchaseRequisition.update({
        where: { id: requisitionId },
        data: { status: REQUISITION_STATUS.CONCLUIDA },
        include: requisitionInclude,
      });
      await this.notifyRequesterDecision(
        completed,
        undefined,
        'Sua requisição de compra foi concluída.',
      );
      return completed;
    }
    return req;
  }

  async requestMoreInfo(
    requisitionId: string,
    approver: { userId?: string; name: string },
    explanation: string,
  ) {
    const reason = explanation?.trim();
    if (!reason) throw new BadRequestException('Informe o que falta na requisição.');
    const req = await this.findRequisition(requisitionId);
    if (!isFootballPurchaseDepartment(req.departmentName)) {
      throw new BadRequestException('A solicitação de informações deste fluxo vale para requisições de futebol.');
    }
    if (req.status !== REQUISITION_STATUS.AGUARDANDO_GERENTE) {
      throw new BadRequestException('Requisição não aguarda aprovação do gerente.');
    }
    const actor = await this.assertActorTenant(approver.userId, req.tenantId);
    this.assertFootballManagerActor(actor);
    await this.prisma.purchaseApproval.create({
      data: {
        requisitionId,
        role: APPROVAL_ROLE.GERENTE,
        approverUserId: approver.userId ?? null,
        approverName: cadastroUpperRequired(approver.name),
        decision: 'info_requested',
        notes: reason,
      },
    });
    const updated = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId },
      data: { status: REQUISITION_STATUS.AGUARDANDO_INFORMACAO },
      include: requisitionInclude,
    });
    await this.notify.expirePurchaseNotices(requisitionId);
    await this.notifyRequesterDecision(
      updated,
      approver.userId,
      `O gerente de futebol pediu informações adicionais. ${reason}`,
    );
    return updated;
  }

  async sendToExecution(requisitionId: string, actor: { userId?: string; name: string }) {
    const req = await this.findRequisition(requisitionId);
    await this.assertActorTenant(actor.userId, req.tenantId);
    if (!isFootballPurchaseDepartment(req.departmentName)) {
      throw new BadRequestException('Os demais departamentos seguem o fluxo de aprovação já existente.');
    }
    this.assertFootballManagerApproved(req);
    if (
      req.status !== REQUISITION_STATUS.EM_COTACAO &&
      req.status !== REQUISITION_STATUS.ENVIADA
    ) {
      throw new BadRequestException('A requisição precisa estar em análise do Compras.');
    }
    if (!req.selectedQuote?.isWinner || req.selectedQuote.requisitionId !== req.id) {
      throw new BadRequestException('Selecione a cotação antes de enviar para efetivação.');
    }
    const estimated = Number(req.selectedQuote.totalAmount);
    if (!Number.isFinite(estimated)) {
      throw new BadRequestException('Informe o total estimado da compra.');
    }
    const updated = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId, status: req.status, updatedAt: req.updatedAt },
      data: {
        status: REQUISITION_STATUS.AGUARDANDO_EFETIVACAO,
        approvedTotal: estimated,
        approvals: { create: {
          role: 'compras', approverUserId: actor.userId, approverName: cadastroUpperRequired(actor.name),
          decision: 'prepared', notes: `Preparado para efetivação. Total estimado: ${estimated}`,
        } },
      },
      include: requisitionInclude,
    });
    const executor = await this.resolvePurchaseExecutor(req.tenantId);
    await this.notify.expirePurchaseNotices(requisitionId);
    if (!executor) {
      return { ...updated, configurationIssue: PURCHASE_EXECUTOR_MISSING };
    }
    await this.notify.notifyPurchaseUserOnce({
      userId: executor.id,
      title: 'Compra aguardando efetivação',
      message: [
        'O departamento de Compras concluiu a preparação de uma requisição que aguarda sua decisão.',
        'Acesse a caixa de efetivação em Requisições ou Compras.',
        this.notify.purchaseMarker(requisitionId),
      ].join('\n'),
      createdByUserId: actor.userId ?? executor.id,
    });
    return updated;
  }

  async uploadExecutionEvidence(requisitionId: string, actor: { userId: string; name: string },
    file: { buffer: Buffer; mimetype: string }) {
    const req = await this.findRequisition(requisitionId);
    await this.assertPurchaseExecutor(await this.assertActorTenant(actor.userId, req.tenantId), req.tenantId);
    if (req.status !== REQUISITION_STATUS.AGUARDANDO_EFETIVACAO || !footballPurchasePrepared(req.approvals)) {
      throw new BadRequestException('Compra indisponível para efetivação.');
    }
    const mime = evidenceMime(file);
    const id = randomUUID();
    const { key } = await this.s3.uploadFinancePrivateFile(file.buffer, req.tenantId, 'compra-' + id, mime);
    await this.prisma.procurementAuditLog.create({ data: {
      tenantId: req.tenantId, entityType: 'execution_evidence', entityId: id, action: 'uploaded',
      actorUserId: actor.userId, actorName: actor.name, metadata: { key, requisitionId },
    } });
    return { id };
  }

  async executionDocument(requisitionId: string, userId: string) {
    const req = await this.findRequisition(requisitionId);
    await this.assertPurchaseExecutor(await this.assertActorTenant(userId, req.tenantId), req.tenantId);
    const approval = req.approvals.find((a) => a.role === 'efetivacao' && a.decision === 'purchased');
    if (!approval) throw new NotFoundException();
    const snapshot = await this.prisma.procurementAuditLog.findFirst({ where: {
      tenantId: req.tenantId, entityType: 'purchase_approval', entityId: approval.id, action: PURCHASE_EXECUTION_SNAPSHOT,
    } });
    const evidenceId = (snapshot?.metadata as { evidenceId?: string } | null)?.evidenceId;
    if (!evidenceId) throw new NotFoundException();
    const doc = await this.prisma.procurementAuditLog.findFirst({ where: {
      tenantId: req.tenantId, entityType: 'execution_evidence', entityId: evidenceId, action: 'uploaded',
      actorUserId: approval.approverUserId, metadata: { path: ['requisitionId'], equals: requisitionId },
    } });
    if (!doc) throw new NotFoundException();
    return this.s3.getObject((doc.metadata as { key: string }).key);
  }

  async confirmPurchase(
    requisitionId: string,
    actor: { userId?: string; name: string },
    input: {
      actualAmount: number;
      evidenceId?: string;
      purchasedAt?: string;
      supplierName?: string;
      marketplace?: string;
      orderReference?: string;
      expectedDelivery?: string;
      notes?: string;
      items?: Array<{ requestItemId?: string; description: string; quantity: number; unitPrice?: number }>;
    },
  ) {
    const req = await this.findRequisition(requisitionId);
    if (req.status !== REQUISITION_STATUS.AGUARDANDO_EFETIVACAO) {
      throw new BadRequestException('A requisição não está aguardando efetivação.');
    }
    if (req.approvals.some((item) => item.role === 'efetivacao' && item.decision === 'purchased')) {
      throw new BadRequestException('A compra já foi confirmada.');
    }
    const actorUser = await this.assertActorTenant(actor.userId, req.tenantId);
    await this.assertPurchaseExecutor(actorUser, req.tenantId);
    if (!isFootballPurchaseDepartment(req.departmentName) || !footballPurchasePrepared(req.approvals) ||
        !req.selectedQuote || req.selectedQuote.requisitionId !== req.id || !req.selectedQuote.isWinner) {
      throw new ForbiddenException('Confira a aprovação da Gerência de Futebol e a cotação preparada por Compras.');
    }
    if (typeof input.actualAmount !== 'number') throw new BadRequestException('Informe o valor real da compra.');
    const actualAmount = input.actualAmount;
    if (!Number.isFinite(actualAmount) || actualAmount < 0) {
      throw new BadRequestException('Informe o valor real da compra.');
    }
    const supplierId = req.selectedQuote?.supplierId;
    const executionItems = input.items ? linkDocumentItems(input.items, req.items) : req.selectedQuote?.items ?? req.items;
    if (input.items) {
      const prepared = parseRequisitionItems(req.selectedQuote.items);
      const seen = new Set<string>();
      for (const line of parseRequisitionItems(executionItems)) {
        const original = prepared.find((item) => item.requestItemId === line.requestItemId);
        if (!line.requestItemId || !original || seen.has(line.requestItemId) ||
            !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > original.quantity) {
          throw new BadRequestException('Itens divergentes do carrinho. Devolva a compra para revisão.');
        }
        seen.add(line.requestItemId);
      }
      if (!seen.size || seen.size !== prepared.length) throw new BadRequestException('Confira todos os itens do carrinho.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const products = [...new Set(parseRequisitionItems(executionItems).flatMap((i) => i.productId ? [i.productId] : []))];
      if (products.length && await tx.product.count({ where: { id: { in: products }, tenantId: req.tenantId } }) !== products.length) {
        throw new BadRequestException('Produto indisponível nesta empresa.');
      }
      if (supplierId && !await tx.supplier.findFirst({ where: { id: supplierId, tenantId: req.tenantId } })) {
        throw new BadRequestException('Fornecedor inválido para esta empresa.');
      }
      if (input.evidenceId != null && (typeof input.evidenceId !== 'string' || !await tx.procurementAuditLog.findFirst({
        where: { tenantId: req.tenantId, entityType: 'execution_evidence', entityId: input.evidenceId, action: 'uploaded',
          actorUserId: actor.userId, metadata: { path: ['requisitionId'], equals: requisitionId } },
      }))) throw new BadRequestException('Comprovante de execução inválido.');
      const estimated = req.selectedQuote?.totalAmount ?? req.totalEstimated ?? null;
      const approval = await tx.purchaseApproval.create({
        data: {
          requisitionId,
          role: 'efetivacao',
          approverUserId: actor.userId ?? null,
          approverName: cadastroUpperRequired(actor.name),
          decision: 'purchased',
          notes: [
            input.notes?.trim(),
            input.supplierName ? `Fornecedor: ${input.supplierName}` : null,
            input.marketplace ? `Marketplace: ${input.marketplace}` : null,
            input.orderReference ? `Pedido: ${input.orderReference}` : null,
            estimated != null ? `Valor estimado: ${estimated}` : null,
            input.expectedDelivery ? `Entrega prevista: ${input.expectedDelivery}` : null,
            `Valor real: ${actualAmount}`,
          ]
            .filter(Boolean)
            .join('\n'),
        },
      });
      await tx.procurementAuditLog.create({
        data: {
          tenantId: req.tenantId, entityType: 'purchase_approval', entityId: approval.id,
          actorUserId: actor.userId, actorName: actor.name, action: PURCHASE_EXECUTION_SNAPSHOT,
          metadata: { items: executionItems, actualAmount, requisitionId, evidenceId: input.evidenceId ?? null,
            previousStatus: req.status, status: REQUISITION_STATUS.EM_COMPRA },
        },
      });
      if (supplierId) {
        await tx.purchaseOrder.create({
          data: {
            tenantId: req.tenantId,
            requisitionId,
            quoteId: req.selectedQuoteId,
            supplierId,
            items: executionItems as object,
            totalAmount: actualAmount,
            status: 'sent',
            orderNumber: input.orderReference?.trim() || `OP-${Date.now().toString().slice(-8)}`,
            expectedDelivery: input.expectedDelivery ? new Date(input.expectedDelivery) : null,
          },
        });
      }
      return tx.purchaseRequisition.update({
        where: { id: requisitionId, status: REQUISITION_STATUS.AGUARDANDO_EFETIVACAO, updatedAt: req.updatedAt },
        data: { status: REQUISITION_STATUS.EM_COMPRA },
        include: requisitionInclude,
      });
    });
    await this.notifyProcurementHandoff(updated, actor.userId, 'Compra realizada', false);
    return updated;
  }

  async returnPurchaseForRevision(
    requisitionId: string,
    actor: { userId?: string; name: string },
    reason: string,
  ) {
    const note = reason?.trim();
    if (!note) throw new BadRequestException('Informe o motivo da devolução.');
    const req = await this.findRequisition(requisitionId);
    if (req.status !== REQUISITION_STATUS.AGUARDANDO_EFETIVACAO) {
      throw new BadRequestException('A requisição não está aguardando efetivação.');
    }
    const actorUser = await this.assertActorTenant(actor.userId, req.tenantId);
    await this.assertPurchaseExecutor(actorUser, req.tenantId);
    const updated = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId, status: req.status, updatedAt: req.updatedAt },
      data: { status: REQUISITION_STATUS.EM_COTACAO,
        approvals: { create: { role: 'efetivacao', approverUserId: actor.userId,
          approverName: cadastroUpperRequired(actor.name), decision: 'returned', notes: note } },
      },
      include: requisitionInclude,
    });
    await this.notifyProcurementHandoff(updated, actor.userId, 'Compra devolvida para revisão', false);
    return updated;
  }

  async decidePendingPurchase(
    requisitionId: string,
    actor: { userId?: string; name: string },
    decision: 'reject' | 'cancel' | 'keep',
    reason?: string,
  ) {
    const req = await this.findRequisition(requisitionId);
    if (req.status !== REQUISITION_STATUS.AGUARDANDO_EFETIVACAO) {
      throw new BadRequestException('A requisição não está aguardando efetivação.');
    }
    const actorUser = await this.assertActorTenant(actor.userId, req.tenantId);
    await this.assertPurchaseExecutor(actorUser, req.tenantId);
    if (decision === 'keep') {
      await this.prisma.procurementAuditLog.create({ data: { tenantId: req.tenantId,
        entityType: 'purchase_requisition', entityId: requisitionId, action: 'execution_pending',
        actorUserId: actor.userId, actorName: actor.name, metadata: { previousStatus: req.status, status: req.status },
      } });
      return { id: req.id, status: req.status };
    }
    if (decision !== 'reject' && decision !== 'cancel') throw new BadRequestException('Decisão inválida.');
    const note = reason?.trim();
    if (!note) throw new BadRequestException('Informe o motivo.');
    const next =
      decision === 'cancel' ? REQUISITION_STATUS.CANCELADA : REQUISITION_STATUS.REPROVADA;
    const updated = await this.prisma.purchaseRequisition.update({
      where: { id: requisitionId, status: req.status, updatedAt: req.updatedAt },
      data: { status: next, rejectionReason: note,
        approvals: { create: { role: 'efetivacao', approverUserId: actor.userId,
          approverName: cadastroUpperRequired(actor.name), decision, notes: note } },
      },
      include: requisitionInclude,
    });
    await this.notifyRequesterDecision(updated, actor.userId, 'A efetivação da compra não foi concluída.');
    return updated;
  }

  async executionInbox(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, userTenants: { select: { tenantId: true } } },
    });
    if (!user) return { count: 0, items: [], configurationIssue: null };
    const settings = await this.prisma.purchaseSetting.findMany({
      where: { purchaseExecutorUserId: user.role === 'super_admin' ? { not: null } : user.id,
        ...(user.role === 'super_admin' ? {} : { tenantId: { in: user.userTenants.map((link) => link.tenantId) } }) },
      select: { tenantId: true },
    });
    const allowed = settings.map((s) => s.tenantId);
    if (user.role !== 'super_admin' && !allowed.length) return { count: 0, items: [], recent: [], configurationIssue: null };
    const rows = await this.prisma.purchaseRequisition.findMany({
      where: { ...(user.role === 'super_admin' ? {} : { tenantId: { in: allowed } }), status: REQUISITION_STATUS.AGUARDANDO_EFETIVACAO },
      select: { id: true, tenantId: true, tenant: { select: { name: true } }, requestedByName: true,
        departmentName: true, requestedAt: true, quoteDeadline: true, items: true, justification: true,
        approvedTotal: true, currency: true, status: true,
        approvals: { select: { role: true, decision: true, approverName: true, decidedAt: true } },
        selectedQuote: { select: { requisitionId: true, isWinner: true, supplierName: true, totalAmount: true, notes: true, items: true } } },
      orderBy: { requestedAt: 'asc' },
    });
    const items: typeof rows = [];
    let configurationIssue: string | null = null;
    for (const row of rows) {
      if (user.role === 'super_admin' && !await this.resolvePurchaseExecutor(row.tenantId)) {
        configurationIssue = PURCHASE_EXECUTOR_MISSING;
        continue;
      }
      if (!footballPurchasePrepared(row.approvals) || !row.selectedQuote?.isWinner || row.selectedQuote.requisitionId !== row.id) {
        configurationIssue = 'Há uma requisição sem aprovação ou cotação válida. Confira com Compras.';
        continue;
      }
      items.push(row);
    }
    const decisions = await this.prisma.purchaseApproval.findMany({
      where: { role: 'efetivacao', approverUserId: userId, requisition: { tenantId: { in: allowed } } },
      orderBy: { decidedAt: 'desc' }, take: 20,
      select: { id: true, decision: true, decidedAt: true, requisition: { select: { id: true, status: true,
        tenantId: true, tenant: { select: { name: true } }, requestedByName: true, items: true } } },
    });
    const proofs = await this.prisma.procurementAuditLog.findMany({
      where: { actorUserId: userId, tenantId: { in: allowed }, entityType: 'purchase_approval',
        entityId: { in: decisions.map((d) => d.id) }, action: PURCHASE_EXECUTION_SNAPSHOT },
      select: { entityId: true, metadata: true },
    });
    const recent = decisions.map((d) => {
      const proof = proofs.find((p) => p.entityId === d.id)?.metadata as { evidenceId?: string; actualAmount?: number } | undefined;
      return { ...d.requisition, decidedAt: d.decidedAt, hasEvidence: !!proof?.evidenceId, actualAmount: proof?.actualAmount };
    });
    return { count: items.length, items, configurationIssue, recent };
  }

  private assertFootballManagerApproved(req: {
    departmentName?: string | null;
    approvals?: Array<{ role?: string | null; decision?: string | null }>;
  }) {
    if (!isFootballPurchaseDepartment(req.departmentName)) return;
    if (!hasFootballManagerApproval(req.approvals)) {
      throw new ForbiddenException(
        'Requisição de futebol aguarda aprovação do gerente. O Compras não pode avançar antes dessa aprovação.',
      );
    }
  }

  private assertFootballManualStatus(
    req: {
      status: string;
      departmentName?: string | null;
      approvals?: Array<{ role?: string | null; decision?: string | null }>;
    },
    status: string,
  ) {
    if (!isFootballPurchaseDepartment(req.departmentName)) return;
    if (!hasFootballManagerApproval(req.approvals)) {
      throw new ForbiddenException(
        'Requisição de futebol aguarda aprovação do gerente. O Compras não pode avançar antes dessa aprovação.',
      );
    }
    if (FOOTBALL_MANUAL_STATUS_BLOCKED.has(status) ||
        ![REQUISITION_STATUS.ENVIADA, REQUISITION_STATUS.EM_COTACAO].some((s) => req.status === s)) {
      throw new ForbiddenException('Esta etapa da requisição de futebol não pode ser alterada manualmente.');
    }
  }

  private assertFootballManagerActor(actor?: { role?: string | null } | null) {
    if (actor?.role === 'super_admin' || actor?.role === 'gerente' || actor?.role === 'gestor') return;
    throw new ForbiddenException('Somente o gerente de futebol pode decidir esta requisição.');
  }

  private async assertPurchaseExecutor(
    actor: { id?: string; role?: string | null } | null | undefined,
    tenantId: string,
  ) {
    const executor = await this.resolvePurchaseExecutor(tenantId);
    if (!executor) throw new BadRequestException(PURCHASE_EXECUTOR_MISSING);
    if (actor?.role === 'super_admin' || actor?.id === executor.id) return executor;
    throw new ForbiddenException('Somente o responsável pela efetivação pode decidir esta compra.');
  }

  private async assertActorTenant(userId: string | undefined, tenantId: string) {
    if (!userId) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!user) throw new ForbiddenException('Usuário não encontrado.');
    if (user.role === 'super_admin') return user;
    const link = await this.prisma.userTenant.findFirst({ where: { userId, tenantId } });
    if (!link) throw new ForbiddenException('Requisição de outro clube.');
    return user;
  }

  private resolveFootballManagers(tenantId: string) {
    return this.prisma.user.findMany({
      where: {
        blocked: false,
        role: { in: ['gerente', 'gestor'] },
        userTenants: { some: { tenantId } },
      },
      select: { id: true, name: true, role: true },
    });
  }

  private async resolvePurchaseExecutor(tenantId: string) {
    const settings = await this.getSettings(tenantId);
    const userId = settings.purchaseExecutorUserId;
    if (!userId) return null;
    const user = await this.prisma.user.findFirst({
      where: { id: userId, blocked: false },
      select: { id: true, name: true, role: true, userTenants: { select: { tenantId: true } } },
    });
    if (!user) return null;
    if (user.role !== 'super_admin' && !user.userTenants.some((link) => link.tenantId === tenantId)) {
      return null;
    }
    return user;
  }

  private async notifyProcurementHandoff(
    req: {
      id: string;
      tenantId: string;
      tenant: { name: string };
      requestedByName: string | null;
      requestedByUserId?: string | null;
      requestType?: string | null;
      departmentName?: string | null;
      justification?: string | null;
    },
    actorUserId?: string,
    title = 'Nova requisição aprovada para compras',
    notifyRequester = true,
  ) {
    await this.notify.expirePurchaseNotices(req.id);
    void this.notify
      .notifyNewRequisition({
        tenantId: req.tenantId,
        tenantName: req.tenant.name,
        requisitionId: req.id,
        requestedByName: req.requestedByName ?? 'Solicitante',
        requestType: req.requestType,
        departmentName: req.departmentName,
        justification: req.justification,
      })
      .catch(() => undefined);
    const buyers = await this.prisma.user.findMany({
      where: {
        blocked: false,
        role: 'compras',
        userTenants: { some: { tenantId: req.tenantId } },
      },
      select: { id: true },
    });
    for (const buyer of buyers) {
      await this.notify.notifyPurchaseUserOnce({
        userId: buyer.id,
        title,
        message: [
          title === 'Nova requisição aprovada para compras'
            ? 'Uma requisição de futebol aprovada pelo gerente aguarda o Compras.'
            : title,
          'Abrir: /dashboard/adm/compras',
          this.notify.purchaseMarker(req.id),
        ].join('\n'),
        createdByUserId: actorUserId ?? buyer.id,
      });
    }
    if (notifyRequester && req.requestedByUserId) {
      await this.notify.notifyPurchaseUserOnce({
        userId: req.requestedByUserId,
        title: 'Requisição aprovada pelo gerente',
        message: [
          'Sua requisição foi aprovada pelo gerente e seguiu para o Compras.',
          'Abrir: /dashboard/requisicoes',
          this.notify.purchaseMarker(req.id),
        ].join('\n'),
        createdByUserId: actorUserId ?? req.requestedByUserId,
      });
    }
  }

  async notifyInventoryReceipt(requisitionId: string) {
    const received = await this.prisma.purchaseRequisition.findUnique({
      where: { id: requisitionId }, select: { id: true, requestedByUserId: true },
    });
    if (received) await this.notifyRequesterDecision(received, undefined, 'O material da sua requisição foi recebido.');
  }

  private async notifyRequesterDecision(
    req: { id: string; requestedByUserId?: string | null },
    actorUserId: string | undefined,
    message: string,
  ) {
    if (!req.requestedByUserId) return;
    await this.notify.expirePurchaseNotices(req.id);
    await this.notify.notifyPurchaseUserOnce({
      userId: req.requestedByUserId,
      title: 'Atualização da requisição de compra',
      message: [message, 'Abrir: /dashboard/requisicoes', this.notify.purchaseMarker(req.id)].join('\n'),
      createdByUserId: actorUserId ?? req.requestedByUserId,
    });
  }

  private async buildReceiptPdf(req: Awaited<ReturnType<PurchaseWorkflowService['findRequisition']>>) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([612, 792]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const items = parseRequisitionItems(req.items);
    let y = 740;
    const line = (text: string, size = 11, f = font) => {
      page.drawText(text.slice(0, 90), { x: 50, y, size, font: f, color: rgb(0, 0, 0) });
      y -= size + 6;
    };
    line('TERMO DE RECEBIMENTO DE MATERIAL', 14, bold);
    line(`Requisição: ${req.id}`);
    line(`Solicitante: ${req.requestedByName}`);
    if (req.requesterEmail) line(`E-mail: ${req.requesterEmail}`);
    line(`Empresa: ${req.tenant.name}`);
    line(`Data: ${new Date().toLocaleDateString('pt-BR')}`);
    y -= 8;
    line('Itens recebidos:', 12, bold);
    for (const item of items) {
      line(`• ${item.description} — Qtd: ${item.quantity} ${item.unit ?? 'un'}`);
    }
    y -= 16;
    line('Declaro ter recebido o material acima em conformidade.', 11);
    line('Assinatura do solicitante:', 11, bold);
    return Buffer.from(await pdf.save());
  }
}

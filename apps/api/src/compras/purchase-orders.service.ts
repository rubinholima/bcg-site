import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { isFootballPurchaseDepartment } from './purchase-football-gate.util';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from './dto/update-purchase-order.dto';

@Injectable()
export class PurchaseOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(tenantId?: string, supplierId?: string, status?: string, allowed?: string[] | null) {
    const where: Record<string, unknown> = {};
    if (tenantId) where.tenantId = tenantId;
    else if (allowed) where.tenantId = { in: allowed };
    if (supplierId) where.supplierId = supplierId;
    if (status?.trim()) where.status = status.trim();
    return this.prisma.purchaseOrder.findMany({
      where,
      orderBy: [{ orderedAt: 'desc' }],
      include: {
        _count: { select: { inventoryEntries: true } },
        tenant: { select: { id: true, name: true, slug: true } },
        supplier: { select: { id: true, name: true, contactName: true, email: true, phone: true } },
        requisition: { select: { id: true, requestedByName: true, status: true } },
      },
    });
  }

  async findOne(id: string) {
    const order = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        supplier: true,
        requisition: true,
      },
    });
    if (!order) throw new NotFoundException('Ordem de compra não encontrada');
    return order;
  }

  private async checkProducts(tenantId: string, items: { productId?: string }[]) {
    const ids = [...new Set(items.flatMap((i) => i.productId ? [i.productId] : []))];
    if (ids.length !== await this.prisma.product.count({ where: { tenantId, id: { in: ids } } })) {
      throw new BadRequestException('Produto inválido para a empresa.');
    }
  }

  async create(dto: CreatePurchaseOrderDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: dto.tenantId } });
    if (!tenant) throw new NotFoundException(`Tenant "${dto.tenantId}" não encontrado`);
    const supplier = await this.prisma.supplier.findUnique({ where: { id: dto.supplierId } });
    await this.checkProducts(dto.tenantId, dto.items);
    if (supplier?.tenantId !== dto.tenantId) throw new NotFoundException('Fornecedor não encontrado');
    if (dto.requisitionId) {
      const req = await this.prisma.purchaseRequisition.findUnique({ where: { id: dto.requisitionId } });
      if (req?.tenantId !== dto.tenantId) throw new NotFoundException('Requisição de compra não encontrada');
      if (isFootballPurchaseDepartment(req.departmentName)) {
        throw new BadRequestException('O pedido do Futebol é gerado na efetivação da compra autorizada.');
      }
    }
    return this.prisma.purchaseOrder.create({
      data: {
        tenantId: dto.tenantId,
        requisitionId: dto.requisitionId ?? null,
        supplierId: dto.supplierId,
        orderNumber: dto.orderNumber ?? null,
        items: dto.items as object,
        totalAmount: dto.totalAmount ?? null,
        expectedDelivery: dto.expectedDelivery ? new Date(dto.expectedDelivery) : null,
        status: 'draft',
      },
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        supplier: { select: { id: true, name: true, contactName: true, email: true, phone: true } },
        requisition: { select: { id: true, requestedByName: true, status: true } },
      },
    });
  }

  async update(id: string, dto: UpdatePurchaseOrderDto) {
    const order = await this.findOne(id);
    if (dto.status && !['draft', 'sent', 'approved', 'received', 'cancelled'].includes(dto.status)) {
      throw new BadRequestException('Situação do pedido inválida.');
    }
    const stockItems = Array.isArray(order.items) && order.items.some((item) => (item as { productId?: string })?.productId);
    if (order.status === 'received' || (dto.status === 'received' && (stockItems || order.requisitionId || dto.items?.some((i) => i.productId))) ||
        await this.prisma.inventoryEntry.count({ where: { orderId: id } })) {
      throw new BadRequestException('Use Nova entrada no Estoque. Pedidos com recebimento ficam bloqueados para edição.');
    }
    if (dto.supplierId != null && !await this.prisma.supplier.findFirst({ where: { id: dto.supplierId, tenantId: order.tenantId } })) {
      throw new BadRequestException('Fornecedor inválido para a empresa.');
    }
    if (dto.items) await this.checkProducts(order.tenantId, dto.items);
    if (order.requisitionId && order.status !== 'draft' && (dto.items || dto.supplierId || dto.totalAmount != null || dto.status === 'draft')) {
      throw new BadRequestException('Altere os itens vinculados pelo fluxo de Compras.');
    }
    const data: Record<string, unknown> = {};
    if (dto.supplierId != null) data.supplierId = dto.supplierId;
    if (dto.orderNumber !== undefined) data.orderNumber = dto.orderNumber ?? null;
    if (dto.items != null) data.items = dto.items;
    if (dto.totalAmount !== undefined) data.totalAmount = dto.totalAmount ?? null;
    if (dto.expectedDelivery !== undefined) data.expectedDelivery = dto.expectedDelivery ? new Date(dto.expectedDelivery) : null;
    if (dto.status != null) data.status = dto.status;
    return this.prisma.purchaseOrder.update({
      where: { id, updatedAt: order.updatedAt, inventoryEntries: { none: {} } },
      data,
      include: {
        tenant: { select: { id: true, name: true, slug: true } },
        supplier: { select: { id: true, name: true, contactName: true, email: true, phone: true } },
        requisition: { select: { id: true, requestedByName: true, status: true } },
      },
    });
  }

  async remove(id: string) {
    const order = await this.findOne(id);
    if (order.status === 'received' || await this.prisma.inventoryEntry.count({ where: { orderId: id } })) {
      throw new BadRequestException('Não é possível excluir um pedido com recebimento.');
    }
    await this.prisma.purchaseOrder.delete({ where: { id } });
  }
}

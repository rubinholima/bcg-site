import { isFootballPurchaseDepartment } from './purchase-football-gate.util';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePurchaseRequisitionDto } from './dto/create-purchase-requisition.dto';
import { UpdatePurchaseRequisitionDto } from './dto/update-purchase-requisition.dto';
import { identifyRequestItems } from './procurement-item-identity.util';
import { cadastroUpperRequired } from '../common/cadastro-text';

@Injectable()
export class PurchaseRequisitionsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(tenantId?: string, status?: string, allowed?: string[] | null) {
    const where: Record<string, unknown> = {};
    if (tenantId) where.tenantId = tenantId;
    else if (allowed) where.tenantId = { in: allowed };
    if (status?.trim()) where.status = status.trim();
    return this.prisma.purchaseRequisition.findMany({
      where,
      orderBy: [{ requestedAt: 'desc' }],
      include: { tenant: { select: { id: true, name: true, slug: true } } },
    });
  }

  async findOne(id: string) {
    const req = await this.prisma.purchaseRequisition.findUnique({
      where: { id },
      include: { tenant: { select: { id: true, name: true, slug: true } } },
    });
    if (!req) throw new NotFoundException('Requisição de compra não encontrada');
    return req;
  }

  async create(dto: CreatePurchaseRequisitionDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: dto.tenantId } });
    if (!tenant) throw new NotFoundException(`Tenant "${dto.tenantId}" não encontrado`);
    return this.prisma.purchaseRequisition.create({
      data: {
        tenantId: dto.tenantId,
        requestedByName: cadastroUpperRequired(dto.requestedByName),
        justification: dto.justification ?? null,
        items: identifyRequestItems(dto.items) as object,
        totalEstimated: dto.totalEstimated ?? null,
        status: 'rascunho',
      },
      include: { tenant: { select: { id: true, name: true, slug: true } } },
    });
  }

  async update(id: string, dto: UpdatePurchaseRequisitionDto) {
    const request = await this.findOne(id);
    if (isFootballPurchaseDepartment(request.departmentName)) {
      throw new BadRequestException('Use o fluxo de requisições do Futebol para alterar este pedido.');
    }
    const data: Record<string, unknown> = {};
    if (dto.requestedByName != null) data.requestedByName = cadastroUpperRequired(dto.requestedByName);
    if (dto.justification !== undefined) data.justification = dto.justification ?? null;
    if (dto.items != null) data.items = identifyRequestItems(dto.items, request.items);
    if (dto.totalEstimated !== undefined) data.totalEstimated = dto.totalEstimated ?? null;
    if (dto.status != null) data.status = dto.status;
    return this.prisma.purchaseRequisition.update({
      where: { id, updatedAt: request.updatedAt },
      data,
      include: { tenant: { select: { id: true, name: true, slug: true } } },
    });
  }

  async remove(id: string) {
    const row = await this.findOne(id);
    if (isFootballPurchaseDepartment(row.departmentName) && row.status !== 'rascunho') {
      throw new BadRequestException('A requisição do Futebol já foi enviada.');
    }
    await this.prisma.purchaseRequisition.delete({ where: { id, updatedAt: row.updatedAt } });
  }
}

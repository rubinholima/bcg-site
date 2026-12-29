import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';

@Injectable()
export class StockMovementsService {
  constructor(private readonly prisma: PrismaService) {}

  async findByProduct(productId: string, limit = 50) {
    const product = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException('Produto não encontrado');
    return this.prisma.stockMovement.findMany({
      where: { productId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            unit: true,
            currentStock: true,
            averagePrice: true,
            currentPrice: true,
            purchasePrice: true,
          },
        },
      },
    });
  }

  async create(dto: CreateStockMovementDto) {
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw new NotFoundException('Produto não encontrado');

    const qty = dto.quantity;
    if (!Number.isSafeInteger(qty) || qty >= 0) {
      throw new BadRequestException('Use Nova entrada para informar a origem.');
    }

    let departmentId: string | null = null;
    if (dto.type === 'adjustment') {
      const depId = dto.departmentId?.trim();
      if (!depId) {
        throw new BadRequestException('Selecione o departamento para registrar a saída.');
      }
      const dep = await this.prisma.inventoryDepartment.findFirst({
        where: { id: depId, tenantId: product.tenantId, active: true },
      });
      if (!dep) throw new BadRequestException('Departamento inválido ou inativo.');
      departmentId = dep.id;
    } else if (dto.departmentId?.trim()) {
      const dep = await this.prisma.inventoryDepartment.findFirst({
        where: { id: dto.departmentId.trim(), tenantId: product.tenantId, active: true },
      });
      if (dep) departmentId = dep.id;
    }

    const newStock = product.currentStock + qty;
    if (newStock < 0) throw new BadRequestException('Estoque insuficiente para esta baixa');

    const [movement] = await this.prisma.$transaction([
      this.prisma.stockMovement.create({
        data: {
          productId: dto.productId,
          quantity: dto.quantity,
          type: dto.type,
          unitPrice: null,
          referenceType: dto.referenceType ?? null,
          referenceId: dto.referenceId ?? null,
          departmentId,
          notes: dto.notes ?? null,
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              unit: true,
              currentStock: true,
              averagePrice: true,
              currentPrice: true,
              purchasePrice: true,
            },
          },
        },
      }),
      this.prisma.product.update({
        where: { id: dto.productId, currentStock: product.currentStock },
        data: { currentStock: newStock },
      }),
    ]);
    return movement;
  }
}

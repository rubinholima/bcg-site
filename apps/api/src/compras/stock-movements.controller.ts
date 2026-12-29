import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { InventoryEntriesService } from './inventory-entries.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { StockMovementsService } from './stock-movements.service';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';

const COMPRAS_ESTOQUE_MODULES = ['adm_compras', 'adm_estoque'] as const;

@Controller('compras/stock-movements')
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class StockMovementsController {
  constructor(private readonly service: StockMovementsService, private readonly entries: InventoryEntriesService) {}

  @Get('by-product/:productId')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async findByProduct(@Req() req: { user: CognitoJwtPayload }, @Param('productId') productId: string, @Query('limit') limit?: string) {
    const access = await this.entries.productAccess(req.user, productId);
    const rows = await this.service.findByProduct(productId, limit ? parseInt(limit, 10) : 50);
    return rows.map((m) => access.manage || !m.entryId ? m : { ...m, unitPrice: null });
  }

  @Post()
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async create(@Req() req: { user: CognitoJwtPayload }, @Body() dto: CreateStockMovementDto) {
    await this.entries.productAccess(req.user, dto.productId);
    if (dto.quantity >= 0 || dto.type !== 'adjustment' || dto.referenceId || dto.referenceType) {
      throw new BadRequestException('Use Nova entrada para informar a origem.');
    }
    return this.service.create(dto);
  }
}

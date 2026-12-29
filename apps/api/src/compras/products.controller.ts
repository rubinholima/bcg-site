import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { TenantAccessService } from '../auth/tenant-access.service';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { InventoryEntriesService } from './inventory-entries.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

const COMPRAS_ESTOQUE_MODULES = ['adm_compras', 'adm_estoque'] as const;

@Controller('compras/products')
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class ProductsController {
  constructor(private readonly service: ProductsService, private readonly entries: InventoryEntriesService,
    private readonly tenants: TenantAccessService) {}

  private async allowed(user: CognitoJwtPayload, tenantId?: string) {
    const ids = await this.tenants.getAllowedTenantIds(user.sub, user.role);
    if (tenantId) this.tenants.assertCanAccessTenant(ids, tenantId);
    return ids;
  }

  @Get()
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async findAll(
    @Req() req: { user: CognitoJwtPayload },
    @Query('tenantId') tenantId?: string,
    @Query('search') search?: string,
    @Query('inventoryKind') inventoryKind?: string,
    @Query('squadTag') squadTag?: string,
  ) {
    return this.service.findAll(tenantId, search, inventoryKind, squadTag, await this.allowed(req.user, tenantId));
  }

  @Get('stock-alerts')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async getStockAlerts(@Req() req: { user: CognitoJwtPayload }, @Query('tenantId') tenantId?: string) {
    return this.service.getStockAlerts(tenantId, await this.allowed(req.user, tenantId));
  }

  @Get(':id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async findOne(@Req() req: { user: CognitoJwtPayload }, @Param('id') id: string) {
    await this.entries.productAccess(req.user, id);
    return this.service.findOne(id);
  }

  @Post()
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async create(@Req() req: { user: CognitoJwtPayload }, @Body() dto: CreateProductDto) {
    return this.service.create(dto, await this.entries.access(req.user, dto.tenantId));
  }

  @Patch(':id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async update(@Req() req: { user: CognitoJwtPayload }, @Param('id') id: string, @Body() dto: UpdateProductDto) {
    await this.entries.productAccess(req.user, id);
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...COMPRAS_ESTOQUE_MODULES])
  async remove(@Req() req: { user: CognitoJwtPayload }, @Param('id') id: string) {
    await this.entries.productAccess(req.user, id);
    return this.service.remove(id);
  }
}

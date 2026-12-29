import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { TenantAccessService } from '../auth/tenant-access.service';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { PurchaseOrdersService } from './purchase-orders.service';
import { ProcurementAccessService } from './procurement-access.service';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from './dto/update-purchase-order.dto';

type Authenticated = { user: CognitoJwtPayload };

@Controller('compras/purchase-orders')
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class PurchaseOrdersController {
  constructor(private readonly service: PurchaseOrdersService, private readonly tenants: TenantAccessService,
    private readonly permissions: ProcurementAccessService) {}

  private async scope(req: Authenticated, tenantId?: string) {
    const allowed = await this.tenants.getAllowedTenantIds(req.user.sub, req.user.role);
    if (tenantId) this.tenants.assertCanAccessTenant(allowed, tenantId);
    return allowed;
  }

  private async scopedOrder(req: Authenticated, id: string) {
    const order = await this.service.findOne(id);
    await this.scope(req, order.tenantId);
    return order;
  }

  @Get()
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_compras')
  async findAll(
    @Req() req: Authenticated,
    @Query('tenantId') tenantId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('status') status?: string,
  ) {
    return this.service.findAll(tenantId, supplierId, status, await this.scope(req, tenantId));
  }

  @Get(':id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_compras')
  findOne(@Req() req: Authenticated, @Param('id') id: string) {
    return this.scopedOrder(req, id);
  }

  @Post()
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_compras')
  async create(@Req() req: Authenticated, @Body() dto: CreatePurchaseOrderDto) {
    await this.scope(req, dto.tenantId);
    return this.service.create(dto);
  }

  @Patch(':id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_compras')
  async update(@Req() req: Authenticated, @Param('id') id: string, @Body() dto: UpdatePurchaseOrderDto) {
    const order = await this.scopedOrder(req, id);
    if (dto.status === 'approved' || order.status === 'approved') {
      await this.permissions.assertCapability(req.user, 'approve_quotation');
    }
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_compras')
  async remove(@Req() req: Authenticated, @Param('id') id: string) {
    await this.scopedOrder(req, id);
    return this.service.remove(id);
  }
}

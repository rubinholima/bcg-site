import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { TenantAccessService } from '../auth/tenant-access.service';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { InventoryDepartmentsService } from './inventory-departments.service';

const MODULES = ['adm_compras', 'adm_estoque', 'relatorios_adm'] as const;

@Controller('compras/inventory-departments')
@UseGuards(JwtAuthGuard, DashboardRolesGuard, ModuleAccessGuard)
export class InventoryDepartmentsController {
  constructor(private readonly service: InventoryDepartmentsService, private readonly tenants: TenantAccessService) {}

  private async scope(user: CognitoJwtPayload, tenantId: string) {
    const ids = await this.tenants.getAllowedTenantIds(user.sub, user.role);
    this.tenants.assertCanAccessTenant(ids, tenantId);
  }

  @Get()
  @RequireModule([...MODULES])
  async list(
    @Req() req: { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    await this.scope(req.user, tenantId);
    return this.service.findAll(tenantId, includeInactive !== '1' && includeInactive !== 'true');
  }

  @Post()
  @RequireModule(['adm_compras', 'adm_estoque'])
  async create(@Req() req: { user: CognitoJwtPayload }, @Body() body: { tenantId: string; name: string }) {
    await this.scope(req.user, body.tenantId);
    return this.service.create(body.tenantId, body.name);
  }

  @Delete(':id')
  @RequireModule(['adm_compras', 'adm_estoque'])
  async deactivate(@Req() req: { user: CognitoJwtPayload }, @Param('id') id: string, @Query('tenantId') tenantId: string) {
    await this.scope(req.user, tenantId);
    return this.service.deactivate(id, tenantId);
  }
}

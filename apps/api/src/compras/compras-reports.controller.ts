import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ComprasReportsService } from './compras-reports.service';
import { reportParameter } from './procurement-consolidated-report.util';

const REPORT_MODULES = ['relatorios_adm', 'adm_compras', 'adm_estoque'] as const;

@Controller('compras/reports')
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class ComprasReportsController {
  constructor(
    private readonly service: ComprasReportsService,
    private readonly tenantAccess: TenantAccessService,
  ) {}

  private async tenantInScope(
    req: Request & { user: CognitoJwtPayload },
    tenantIdRaw: string | undefined,
  ) {
    const tenantId = reportParameter(tenantIdRaw);
    if (!tenantId) throw new BadRequestException('Informe o clube/empresa');
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    this.tenantAccess.assertCanAccessTenant(allowed, tenantId);
    return tenantId;
  }

  @Get('departments')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...REPORT_MODULES])
  async listDepartments(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
  ) {
    return this.service.listDepartments(await this.tenantInScope(req, tenantId));
  }

  @Get('estoque-compras')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...REPORT_MODULES])
  async estoqueCompras(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
    @Query('scope') scope?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('departmentName') departmentName?: string,
    @Query('inventoryKind') inventoryKind?: string,
  ) {
    return this.service.buildReport({
      tenantId: await this.tenantInScope(req, tenantId),
      scope: scope ?? 'geral',
      from,
      to,
      departmentName,
      inventoryKind,
    });
  }

  @Get('products')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...REPORT_MODULES])
  async listProducts(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId?: string,
  ) {
    return this.service.listReportProducts(await this.tenantInScope(req, tenantId));
  }

  @Get('suppliers')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...REPORT_MODULES])
  async suppliers(@Req() req: Request & { user: CognitoJwtPayload }, @Query('tenantId') tenantId: string) {
    return this.service.reportSuppliers(await this.tenantInScope(req, tenantId));
  }

  @Get('compras-consolidadas')
  @UseGuards(ModuleAccessGuard)
  @RequireModule([...REPORT_MODULES])
  async comprasConsolidadas(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId?: string,
    @Query('periodMode') periodMode?: string,
    @Query('year') year?: string,
    @Query('quarter') quarter?: string,
    @Query('month') month?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('departmentName') departmentName?: string,
    @Query('productId') productId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('origin') origin?: string,
    @Query('inventoryKind') inventoryKind?: string,
  ) {
    return this.service.buildConsolidatedPurchaseReport({
      tenantId: await this.tenantInScope(req, tenantId),
      periodMode,
      year,
      quarter,
      month,
      from,
      to,
      departmentName,
      productId,
      supplierId,
      origin,
      inventoryKind,
    });
  }
}

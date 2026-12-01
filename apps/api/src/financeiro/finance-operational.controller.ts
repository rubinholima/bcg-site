import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireFinance, RequireModule } from '../auth/require-module.decorator';
import { TenantAccessService } from '../auth/tenant-access.service';
import { FinanceCapabilityGuard } from './finance-capability.guard';
import { FinanceCostCenterService } from './finance-cost-center.service';
import { FinanceRecurrenceService } from './finance-recurrence.service';
import { FinanceCardOperationsService } from './finance-card-operations.service';
import { FinanceWorkQueueService } from './finance-work-queue.service';
import { FinanceSettlementService } from './finance-settlement.service';
import { PrismaService } from '../prisma/prisma.service';
import { costCenterTotals, isoDateOnly } from './finance-operational.logic';
import { moneyToNumber } from './finance-money.util';

@Controller('financeiro')
@UseGuards(JwtAuthGuard, DashboardRolesGuard, ModuleAccessGuard, FinanceCapabilityGuard)
export class FinanceOperationalController {
  constructor(
    private readonly tenantAccess: TenantAccessService,
    private readonly costCenters: FinanceCostCenterService,
    private readonly recurrences: FinanceRecurrenceService,
    private readonly cards: FinanceCardOperationsService,
    private readonly queues: FinanceWorkQueueService,
    private readonly settlements: FinanceSettlementService,
    private readonly prisma: PrismaService,
  ) {}

  private async requireTenant(req: Request & { user: CognitoJwtPayload }, tenantId?: string) {
    if (!tenantId?.trim()) throw new BadRequestException('tenantId é obrigatório.');
    const tid = tenantId.trim();
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    this.tenantAccess.assertCanAccessTenant(allowed, tid);
    return tid;
  }

  private async actor(req: Request & { user: CognitoJwtPayload }) {
    const userId = await this.tenantAccess.resolveInternalUserId(req.user.sub);
    return userId ?? req.user.sub;
  }

  @Get('centros-custo')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_queues_view')
  async listCostCenters(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
    @Query('search') search?: string,
    @Query('departmentId') departmentId?: string,
    @Query('active') active?: string,
  ) {
    const tid = await this.requireTenant(req, tenantId);
    return this.costCenters.list(tid, { search, departmentId, active });
  }

  @Post('centros-custo')
  @RequireModule(['adm_financeiro', 'finance_edit', 'finance_categories_manage'])
  @RequireFinance('finance_cost_centers_manage')
  async createCostCenter(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.costCenters.create(tid, body as never, await this.actor(req));
  }

  @Patch('centros-custo/:id')
  @RequireModule(['adm_financeiro', 'finance_edit', 'finance_categories_manage'])
  @RequireFinance('finance_cost_centers_manage')
  async updateCostCenter(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.costCenters.update(tid, id, body as never, await this.actor(req));
  }

  @Get('centros-custo/totais')
  @RequireModule(['adm_financeiro', 'finance_reports_view', 'finance_view'])
  @RequireFinance('finance_reports_view')
  async costCenterReport(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
  ) {
    const tid = await this.requireTenant(req, tenantId);
    const rows = await this.prisma.financeiroLancamento.findMany({
      where: { tenantId: tid, status: { not: 'cancelado' } },
      select: {
        currency: true,
        transactionKind: true,
        valor: true,
        cardEventKind: true,
        allocationLines: { select: { costCenterId: true, amount: true } },
      },
    });
    const report = costCenterTotals(
      rows
        .filter((row) => row.cardEventKind !== 'refund')
        .map((row) => ({
          currency: row.currency,
          transactionKind: row.transactionKind,
          amount: row.valor,
          lines: row.allocationLines.map((line) => ({
            costCenterId: line.costCenterId,
            amount: line.amount,
          })),
        })),
    );
    return {
      totals: report.totals.map((row) => ({ ...row, amount: moneyToNumber(row.amount) })),
      unallocated: report.unallocated.map((row) => ({ ...row, amount: moneyToNumber(row.amount) })),
    };
  }

  @Get('recorrencias')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_queues_view')
  async listRecurrences(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
    @Query('status') status?: string,
    @Query('frequency') frequency?: string,
    @Query('search') search?: string,
    @Query('supplierId') supplierId?: string,
    @Query('customerId') customerId?: string,
    @Query('financeCategoryId') financeCategoryId?: string,
    @Query('costCenterId') costCenterId?: string,
  ) {
    const tid = await this.requireTenant(req, tenantId);
    const rows = await this.recurrences.list(tid, {
      status,
      frequency,
      search,
      supplierId,
      customerId,
      financeCategoryId,
      costCenterId,
    });
    return rows.map((row) => ({
      ...row,
      amount: moneyToNumber(row.amount),
      preview: this.recurrences.preview(row, 6),
      automaticSchedulerEnabled: this.recurrences.automaticSchedulerEnabled(),
    }));
  }

  @Post('recorrencias')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_recurrence_manage')
  async createRecurrence(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.recurrences.create(tid, body as never, await this.actor(req));
  }

  @Patch('recorrencias/:id')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_recurrence_manage')
  async updateRecurrence(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.recurrences.update(tid, id, body as never, await this.actor(req));
  }

  @Post('recorrencias/:id/gerar')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_recurrence_manage')
  async generateRecurrence(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    const through = String(body.throughDate ?? '');
    if (!through) throw new BadRequestException('throughDate é obrigatório.');
    return this.recurrences.generate(tid, id, isoDateOnly(through), await this.actor(req));
  }

  @Post('cartoes/compras')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_cards_manage')
  async cardPurchase(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.cards.registerPurchase(tid, body as never, await this.actor(req));
  }

  @Post('cartoes/estornos')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_cards_manage')
  async cardRefund(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.cards.registerRefund(tid, body as never, await this.actor(req));
  }

  @Post('cartoes/ajustes')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_cards_manage')
  async cardAdjustment(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    return this.cards.registerAdjustment(tid, body as never, await this.actor(req));
  }

  @Get('central')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_queues_view')
  async workCenter(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId: string,
    @Query('today') today?: string,
    @Query('financeAccountId') financeAccountId?: string,
    @Query('financeCategoryId') financeCategoryId?: string,
    @Query('costCenterId') costCenterId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('dueFrom') dueFrom?: string,
    @Query('dueTo') dueTo?: string,
    @Query('sort') sort?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('responsibleUserId') responsibleUserId?: string,
    @Query('responsibility') responsibility?: 'creator' | 'approver' | 'executor',
  ) {
    const tid = await this.requireTenant(req, tenantId);
    return this.queues.summary(tid, today ? isoDateOnly(today) : undefined, true, {
      financeAccountId,
      financeCategoryId,
      costCenterId,
      departmentId,
      status,
      search,
      dueFrom,
      dueTo,
      sort: sort === 'desc' ? 'desc' : 'asc',
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 8,
      responsibleUserId,
      responsibility,
    });
  }

  @Post('baixas/:id/estornar')
  @RequireModule(['adm_financeiro', 'finance_pay'])
  @RequireFinance('finance_pay')
  async reverse(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const tid = await this.requireTenant(req, String(body.tenantId ?? ''));
    const actor = await this.actor(req);
    return this.settlements.reverseSettlement(
      req.user,
      actor,
      req.user.email ?? null,
      tid,
      id,
      String(body.reason ?? ''),
    );
  }
}

import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireFinance, RequireModule } from '../auth/require-module.decorator';
import { TenantAccessService } from '../auth/tenant-access.service';
import { FinanceCapabilityGuard } from './finance-capability.guard';
import { FinanceManagementService, type ManagementFilters } from './finance-management.service';
import { FinanceCompletionService } from './finance-completion.service';
import type { CashGrain } from './finance-completion.logic';
import { assertAuthorizedCompanies, type DateOrder } from './finance-management.logic';

@Controller('financeiro/gestao')
@UseGuards(JwtAuthGuard, DashboardRolesGuard, ModuleAccessGuard, FinanceCapabilityGuard)
export class FinanceManagementController {
  constructor(
    private readonly tenantAccess: TenantAccessService,
    private readonly management: FinanceManagementService,
    private readonly completion: FinanceCompletionService,
  ) {}

  @Get('painel')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_dashboard_view')
  async dashboard(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.management.dashboard(await this.filters(req, query));
  }

  @Get('fluxo-caixa')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_cashflow_view')
  async cashFlow(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.management.cashFlow(await this.filters(req, query));
  }

  @Post('fluxo-caixa/cenario')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_cashflow_view')
  scenario(@Body() body: { rows?: Array<{ id: string; date: string }>; shifts?: Record<string, string>; includeForecast?: boolean; forecast?: Array<{ id: string; date: string }> }) {
    return this.management.scenario({
      rows: body.rows ?? [],
      shifts: body.shifts ?? {},
      includeForecast: Boolean(body.includeForecast),
      forecast: body.forecast ?? [],
    });
  }

  @Get('consolidado')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_consolidation_view')
  async consolidation(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    const filters = await this.filters(req, query);
    return this.management.consolidation(filters.tenantIds);
  }

  @Get('centros-custo')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_reports_view')
  async costCenters(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.management.costCenterReport(await this.filters(req, query));
  }

  @Post('extratos/prever')
  @RequireModule(['adm_financeiro', 'finance_import_create'])
  @RequireFinance('finance_bank_import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5_000_000 } }))
  async preview(
    @Req() req: Request & { user: CognitoJwtPayload },
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body() body: Record<string, string>,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException('Envie o extrato bancário.');
    const tenantId = await this.oneTenant(req, body.tenantId);
    return this.management.previewBank({
      tenantId,
      financeAccountId: body.financeAccountId,
      filename: file.originalname,
      buffer: file.buffer,
      dateOrder: (body.dateOrder || null) as DateOrder | null,
      fileCurrency: body.fileCurrency || null,
      openingBalance: body.openingBalance || null,
      closingBalance: body.closingBalance || null,
      mapping: body.dateColumn ? { date: body.dateColumn, description: body.descriptionColumn, amount: body.amountColumn, debit: body.debitColumn, credit: body.creditColumn, postingDate: body.postingDateColumn, externalId: body.externalIdColumn, fitId: body.fitIdColumn, balance: body.balanceColumn, currency: body.currencyColumn } : undefined,
    });
  }

  @Post('extratos/confirmar')
  @RequireModule(['adm_financeiro', 'finance_import_create'])
  @RequireFinance('finance_bank_import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5_000_000 } }))
  async confirm(
    @Req() req: Request & { user: CognitoJwtPayload },
    @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined,
    @Body() body: Record<string, string>,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException('Envie o extrato bancário.');
    const tenantId = await this.oneTenant(req, body.tenantId);
    return this.management.confirmBank({
      tenantId,
      financeAccountId: body.financeAccountId,
      filename: file.originalname,
      buffer: file.buffer,
      dateOrder: (body.dateOrder || null) as DateOrder | null,
      fileCurrency: body.fileCurrency || null,
      openingBalance: body.openingBalance || null,
      closingBalance: body.closingBalance || null,
      mapping: body.dateColumn ? { date: body.dateColumn, description: body.descriptionColumn, amount: body.amountColumn, debit: body.debitColumn, credit: body.creditColumn, postingDate: body.postingDateColumn, externalId: body.externalIdColumn, fitId: body.fitIdColumn, balance: body.balanceColumn, currency: body.currencyColumn } : undefined,
    }, await this.actor(req));
  }

  @Get('conciliacao')
  @RequireModule(['adm_financeiro', 'finance_bank_data_view'])
  @RequireFinance('finance_bank_reconcile')
  async reconciliation(@Req() req: Request & { user: CognitoJwtPayload }, @Query('tenantId') tenantId: string, @Query('financeAccountId') financeAccountId: string) {
    const tid = await this.oneTenant(req, tenantId);
    if (!financeAccountId) throw new BadRequestException('financeAccountId é obrigatório.');
    return this.management.reconciliationWorkspace(tid, financeAccountId);
  }

  @Post('conciliacao')
  @RequireModule(['adm_financeiro', 'finance_bank_data_manage'])
  @RequireFinance('finance_bank_reconcile')
  async confirmReconciliation(@Req() req: Request & { user: CognitoJwtPayload }, @Body() body: { tenantId?: string; movementId?: string; allocations?: Array<{ settlementId: string; amount: number }>; reason?: string }) {
    const tid = await this.oneTenant(req, body.tenantId);
    if (!body.movementId || !body.allocations?.length) throw new BadRequestException('Informe o movimento e os valores.');
    return this.management.confirmReconciliation(tid, body.movementId, body.allocations, await this.actor(req), body.reason);
  }

  @Post('conciliacao/:id/estornar')
  @RequireModule(['adm_financeiro', 'finance_bank_data_manage'])
  @RequireFinance('finance_bank_reconcile_reverse')
  async reverse(@Req() req: Request & { user: CognitoJwtPayload }, @Param('id') id: string, @Body() body: { tenantId?: string; reason?: string }) {
    const tid = await this.oneTenant(req, body.tenantId);
    return this.management.reverseReconciliation(tid, id, body.reason ?? '', await this.actor(req));
  }

  @Post('conciliacao/movimentos/:id/preparar')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_bank_reconcile')
  async prepare(@Req() req: Request & { user: CognitoJwtPayload }, @Param('id') id: string, @Body() body: { tenantId?: string; kind?: 'expense' | 'receipt' | 'fee' }) {
    const tid = await this.oneTenant(req, body.tenantId);
    return this.management.prepareFromMovement(tid, id, body.kind ?? 'expense', await this.actor(req));
  }

  @Post('rh-handoffs')
  @RequireModule(['adm_financeiro', 'adm_rh', 'rh_payroll_manage'])
  @RequireFinance('finance_rh_handoff_submit')
  async submitRh(@Req() req: Request & { user: CognitoJwtPayload }, @Body() body: Record<string, unknown>) {
    const tid = await this.oneTenant(req, String(body.tenantId ?? ''));
    return this.management.submitRhHandoff({
      tenantId: tid,
      sourceModule: String(body.sourceModule ?? 'rh_payroll'),
      sourceType: String(body.sourceType ?? 'approved_obligation'),
      sourceId: String(body.sourceId ?? ''),
      sourceVersion: body.sourceVersion ? String(body.sourceVersion) : '1',
      sourceStatus: String(body.sourceStatus ?? ''),
      approvedAmount: Number(body.approvedAmount),
      amount: Number(body.amount),
      currency: body.currency ? String(body.currency) : 'BRL',
      dueDate: String(body.dueDate ?? ''),
      competenceDate: body.competenceDate ? String(body.competenceDate) : null,
      beneficiaryLabel: String(body.beneficiaryLabel ?? ''),
      financeCategoryId: body.financeCategoryId ? String(body.financeCategoryId) : null,
      costCenterId: body.costCenterId ? String(body.costCenterId) : null,
    }, await this.actor(req));
  }

  @Post('rh-handoffs/:id/revisar')
  @RequireModule(['adm_financeiro', 'finance_edit'])
  @RequireFinance('finance_rh_handoff_review')
  async reviewRh(@Req() req: Request & { user: CognitoJwtPayload }, @Param('id') id: string, @Body() body: { tenantId?: string; decision?: 'accept' | 'return'; reason?: string; costCenterId?: string }) {
    const tid = await this.oneTenant(req, body.tenantId);
    return this.management.reviewRhHandoff(tid, id, body.decision === 'return' ? 'return' : 'accept', await this.actor(req), body.reason, body.costCenterId);
  }

  @Get('rh-handoffs/:id/status')
  @RequireModule(['adm_financeiro', 'adm_rh', 'rh_payroll_manage', 'finance_view'])
  @RequireFinance('finance_rh_handoff_submit')
  async rhStatus(@Req() req: Request & { user: CognitoJwtPayload }, @Param('id') id: string, @Query('tenantId') tenantId: string) {
    return this.management.rhFeedback(await this.oneTenant(req, tenantId), id);
  }

  @Get('exportar')
  @RequireModule(['adm_financeiro', 'finance_reports_export'])
  @RequireFinance('finance_reports_export')
  async export(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>, @Res() res: Response) {
    const format = query.format === 'xlsx' || query.format === 'html' ? query.format : 'csv';
    const file = await this.management.export(await this.filters(req, query), format, 'Centros de custo');
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  }

  @Get('painel/operacional')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_dashboard_view')
  async operational(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.completion.operationalDashboard(await this.filters(req, query));
  }

  @Get('painel/detalhe')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_dashboard_view')
  async drill(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    if (!query.indicator) throw new BadRequestException('Informe o indicador.');
    return this.completion.drill(await this.filters(req, query), query.indicator, Number(query.page || 1));
  }

  @Get('fluxo-caixa/visao')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_cashflow_view')
  async cashView(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    const grain: CashGrain = query.grain === 'week' || query.grain === 'month' ? query.grain : 'day';
    return this.completion.cashView(await this.filters(req, query), grain);
  }

  @Post('fluxo-caixa/simular')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_cashflow_view')
  async simulate(@Req() req: Request & { user: CognitoJwtPayload }, @Body() body: { tenantId?: string; tenantIds?: string; shifts?: Record<string, string>; grain?: CashGrain; includeForecast?: boolean; dateFrom?: string; dateTo?: string; currency?: string; financeAccountId?: string }) {
    const grain: CashGrain = body.grain === 'week' || body.grain === 'month' ? body.grain : 'day';
    return this.completion.simulate(await this.filters(req, { tenantId: body.tenantId, tenantIds: body.tenantIds, dateFrom: body.dateFrom, dateTo: body.dateTo, currency: body.currency, financeAccountId: body.financeAccountId, includeForecast: body.includeForecast ? '1' : undefined }), body.shifts ?? {}, grain, Boolean(body.includeForecast));
  }

  @Get('consolidado/detalhe')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_consolidation_view')
  async consolidationDetail(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    const filters = await this.filters(req, query);
    if (!query.focusTenantId) throw new BadRequestException('Informe a empresa do detalhe.');
    return this.completion.consolidationDetail(filters.tenantIds, query.focusTenantId, query.currency);
  }

  @Get('centros-custo/arvore')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_reports_view')
  async costTree(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.completion.costCenterTree(await this.filters(req, query));
  }

  @Get('centros-custo/linhas')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_reports_view')
  async costLines(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    if (!query.costCenterId) throw new BadRequestException('Informe o centro de custo.');
    return this.completion.allocationLines(await this.filters(req, query), query.costCenterId);
  }

  @Post('extratos/colunas')
  @RequireModule(['adm_financeiro', 'finance_import_create'])
  @RequireFinance('finance_bank_import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5_000_000 } }))
  columns(@UploadedFile() file: { buffer: Buffer; originalname: string } | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('Envie o extrato bancário.');
    return this.completion.statementHeaders(file.originalname, file.buffer);
  }

  @Post('conciliacao/rejeitar')
  @RequireModule(['adm_financeiro', 'finance_bank_data_manage'])
  @RequireFinance('finance_bank_reconcile')
  async reject(@Req() req: Request & { user: CognitoJwtPayload }, @Body() body: { tenantId?: string; movementId?: string; settlementId?: string; reason?: string }) {
    const tid = await this.oneTenant(req, body.tenantId);
    if (!body.movementId || !body.settlementId) throw new BadRequestException('Informe o movimento e a baixa.');
    return this.completion.rejectCandidate(tid, body.movementId, body.settlementId, body.reason ?? '', await this.actor(req));
  }

  @Get('conciliacao/rejeicoes')
  @RequireModule(['adm_financeiro', 'finance_bank_data_view'])
  @RequireFinance('finance_bank_reconcile')
  async rejections(@Req() req: Request & { user: CognitoJwtPayload }, @Query('tenantId') tenantId: string) {
    return this.completion.rejectedPairs(await this.oneTenant(req, tenantId));
  }

  @Get('rh-fontes')
  @RequireModule(['adm_financeiro', 'adm_rh', 'rh_payroll_manage'])
  @RequireFinance('finance_rh_handoff_submit')
  async payrollSources(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.completion.payrollSources((await this.filters(req, query)).tenantIds);
  }

  @Post('rh-fontes/enviar')
  @RequireModule(['adm_financeiro', 'adm_rh', 'rh_payroll_manage'])
  @RequireFinance('finance_rh_handoff_submit')
  async sendPayroll(@Req() req: Request & { user: CognitoJwtPayload }, @Body() body: { tenantId?: string; payrollClosingId?: string }) {
    const tid = await this.oneTenant(req, body.tenantId);
    if (!body.payrollClosingId) throw new BadRequestException('Selecione a folha aprovada.');
    return this.completion.submitPayroll(tid, body.payrollClosingId, await this.actor(req));
  }

  @Get('rh-handoffs')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_rh_handoff_review')
  async handoffs(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.completion.handoffQueue((await this.filters(req, query)).tenantIds, query.status);
  }

  @Get('relatorios')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_reports_view')
  reports() {
    return this.completion.reportCatalog();
  }

  @Get('relatorios/dados')
  @RequireModule(['adm_financeiro', 'finance_reports_view'])
  @RequireFinance('finance_reports_view')
  async reportData(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    if (!query.report) throw new BadRequestException('Informe o relatório.');
    return this.completion.reportPreview(await this.filters(req, query), query.report, Number(query.page || 1));
  }

  @Get('relatorios/arquivo')
  @RequireModule(['adm_financeiro', 'finance_reports_export'])
  @RequireFinance('finance_reports_export')
  async reportFile(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>, @Res() res: Response) {
    if (!query.report) throw new BadRequestException('Informe o relatório.');
    const format = query.format === 'xlsx' || query.format === 'html' ? query.format : 'csv';
    const file = await this.completion.reportExport(await this.filters(req, query), query.report, format);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  }

  @Get('filtros')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_view')
  async filterOptions(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.completion.filterOptions((await this.filters(req, query)).tenantIds);
  }

  @Get('responsaveis')
  @RequireModule(['adm_financeiro', 'finance_view'])
  @RequireFinance('finance_view')
  async users(@Req() req: Request & { user: CognitoJwtPayload }, @Query() query: Record<string, string | undefined>) {
    return this.completion.searchUsers((await this.filters(req, query)).tenantIds, query.q ?? '');
  }

  @Post('saldo-abertura')
  @RequireModule(['adm_financeiro', 'finance_accounts_manage'])
  @RequireFinance('finance_accounts_manage')
  async opening(@Req() req: Request & { user: CognitoJwtPayload }, @Body() body: { tenantId?: string; financeAccountId?: string; amount?: number; date?: string }) {
    const tid = await this.oneTenant(req, body.tenantId);
    if (!body.financeAccountId || body.amount == null || !body.date) throw new BadRequestException('Informe conta, valor e data.');
    return this.management.setOpeningBalance(tid, body.financeAccountId, Number(body.amount), body.date, await this.actor(req));
  }

  private async filters(req: Request & { user: CognitoJwtPayload }, query: Record<string, string | undefined>): Promise<ManagementFilters> {
    const requested = query.tenantIds?.split(',').map((id) => id.trim()).filter(Boolean) ?? (query.tenantId ? [query.tenantId] : []);
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    let tenantIds: string[];
    try {
      tenantIds = assertAuthorizedCompanies(requested, allowed);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Empresa não autorizada.');
    }
    return {
      tenantIds,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      financeAccountId: query.financeAccountId,
      departmentId: query.departmentId,
      costCenterId: query.costCenterId,
      financeCategoryId: query.subcategoryId || query.financeCategoryId,
      currency: query.currency,
      status: query.status,
      origin: query.origin,
      includeForecast: query.includeForecast === '1',
      referenceDate: query.referenceDate,
    };
  }

  private async oneTenant(req: Request & { user: CognitoJwtPayload }, tenantId?: string) {
    const filters = await this.filters(req, { tenantId });
    return filters.tenantIds[0];
  }

  private async actor(req: Request & { user: CognitoJwtPayload }) {
    return (await this.tenantAccess.resolveInternalUserId(req.user.sub)) ?? req.user.sub;
  }
}

import { CopinhaLibraryService, PART_BYTES, type UploadAction } from './copinha-library.service';
import { pipeline } from 'node:stream/promises';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { CaptacaoService } from './captacao.service';
import { ExternalCompetitionService } from './external-competition.service';
import { CompetitionRankingService } from './competition-ranking.service';
import { TalentMonitorService } from './talent-monitor.service';
import type { CoverageRequest } from './coverage-plan';
import { CompetitionPlatformService } from './competition-platform.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ModulesService } from '../modules/modules.service';
import { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import type { Request, Response } from 'express';
import { CreateScoutDto } from './dto/create-scout.dto';
import { UpdateScoutDto } from './dto/update-scout.dto';
import { CreateProspectDto } from './dto/create-prospect.dto';
import { UpdateProspectDto } from './dto/update-prospect.dto';
import { CreateReportDto } from './dto/create-report.dto';
import {
  ScoutLocationPingDto,
  ScoutTrackingDto,
} from './dto/scout-location.dto';
import { ApproveProspectDto, PromoteProspectDto } from './dto/approve-prospect.dto';
import { UpdateCtScheduleDto } from './dto/update-ct-schedule.dto';
import { ManagerDecisionDto } from './dto/manager-decision.dto';
import { ProposeCtDto } from './dto/propose-ct.dto';
import { SupervisorCtDto } from './dto/supervisor-ct.dto';

@Controller('captacao')
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class CaptacaoController {
  constructor(
    private readonly service: CaptacaoService,
    private readonly competitions: ExternalCompetitionService,
    private readonly library: CopinhaLibraryService,
    private readonly ranking: CompetitionRankingService,
    private readonly monitoring: TalentMonitorService,
    private readonly platform: CompetitionPlatformService,
    private readonly tenantAccess: TenantAccessService,
    private readonly modules: ModulesService,
  ) {}

  @Get('stats')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  stats(@Query('tenantId') tenantId?: string) {
    return this.service.getStats(tenantId);
  }

  @Get('map')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  mapData(@Query('tenantId') tenantId?: string) {
    return this.service.getMapData(tenantId);
  }

  @Get('scouts')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findScouts(
    @Query('tenantId') tenantId?: string,
    @Query('active') active?: string,
    @Query('search') search?: string,
  ) {
    return this.service.findScouts(tenantId, active, search);
  }

  @Get('scouts/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findScout(@Param('id') id: string) {
    return this.service.findScout(id);
  }

  @Post('scouts')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  createScout(@Body() dto: CreateScoutDto) {
    return this.service.createScout(dto);
  }

  @Patch('scouts/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  updateScout(@Param('id') id: string, @Body() dto: UpdateScoutDto) {
    return this.service.updateScout(id, dto);
  }

  @Delete('scouts/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  removeScout(@Param('id') id: string) {
    return this.service.removeScout(id);
  }

  @Post('scouts/:id/location')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  recordLocation(@Param('id') id: string, @Body() dto: ScoutLocationPingDto) {
    return this.service.recordPing(id, dto);
  }

  @Patch('scouts/:id/tracking')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  setTracking(@Param('id') id: string, @Body() dto: ScoutTrackingDto) {
    return this.service.setTracking(id, dto);
  }

  @Get('scouts/:id/locations')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  scoutLocations(@Param('id') id: string, @Query('limit') limit?: string) {
    return this.service.getScoutLocationHistory(
      id,
      limit ? Number(limit) : 50,
    );
  }

  @Get('prospects')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findProspects(
    @Query('tenantId') tenantId?: string,
    @Query('stage') stage?: string,
    @Query('priority') priority?: string,
    @Query('scoutId') scoutId?: string,
    @Query('search') search?: string,
  ) {
    return this.service.findProspects(tenantId, stage, priority, scoutId, search);
  }

  @Get('ct-evaluation-queue')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findCtEvaluationQueue(@Query('tenantId') tenantId?: string) {
    return this.service.findCtEvaluationQueue(tenantId);
  }

  @Get('players/:playerId/history')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findPlayerCaptacaoHistory(@Param('playerId') playerId: string) {
    return this.service.findPlayerCaptacaoHistory(playerId);
  }

  @Get('prospects/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async findProspect(
    @Param('id') id: string,
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    return this.service.findProspect(id, allowed);
  }

  @Post('prospects')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  createProspect(@Body() dto: CreateProspectDto) {
    return this.service.createProspect(dto);
  }

  @Post('prospects/:id/photos/:kind')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 8 * 1024 * 1024 } }))
  async uploadProspectPhoto(
    @Param('id') id: string,
    @Param('kind') kind: string,
    @UploadedFile() file: { buffer: Buffer; mimetype?: string; originalname?: string } | undefined,
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('Envie o arquivo no campo "file".');
    }
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    return this.service.uploadProspectPhoto(id, kind, file, allowed);
  }

  @Patch('prospects/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  updateProspect(@Param('id') id: string, @Body() dto: UpdateProspectDto) {
    return this.service.updateProspect(id, dto);
  }

  @Patch('prospects/:id/ct-schedule')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  updateCtSchedule(@Param('id') id: string, @Body() dto: UpdateCtScheduleDto) {
    return this.service.updateCtSchedule(id, dto);
  }

  @Get('prospects/:id/physio-clearance-status')
  @UseGuards(ModuleAccessGuard)
  @RequireModule(['futebol_captacao', 'futebol_preparacao_fisica', 'saude'])
  getPhysioClearanceStatus(@Param('id') id: string) {
    return this.service.getPhysioClearanceOperationalStatus(id);
  }

  @Post('prospects/:id/approve')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  approveProspect(
    @Param('id') id: string,
    @Body() dto: ApproveProspectDto,
    @Req() req: { user: { name?: string; email?: string } },
  ) {
    const actorName =
      (req.user.name as string) ||
      (req.user.email as string) ||
      'Supervisor';
    return this.service.approveProspect(id, dto, actorName);
  }

  @Post('prospects/:id/promote')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  promoteProspect(@Param('id') id: string, @Body() dto: PromoteProspectDto) {
    return this.service.promoteToPlayer(id, dto);
  }

  @Delete('prospects/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  removeProspect(@Param('id') id: string) {
    return this.service.removeProspect(id);
  }

  @Get('reports')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findReports(
    @Query('tenantId') tenantId?: string,
    @Query('prospectId') prospectId?: string,
    @Query('scoutId') scoutId?: string,
  ) {
    return this.service.findReports(tenantId, prospectId, scoutId);
  }

  @Get('reports/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  findReport(@Param('id') id: string) {
    return this.service.findReport(id);
  }

  @Post('reports')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  createReport(@Body() dto: CreateReportDto) {
    return this.service.createReport(dto);
  }

  @Get('manager-queue')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async managerQueue(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Query('tenantId') tenantId?: string,
  ) {
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    return this.service.findManagerQueue(allowed, tenantId);
  }

  @Post('prospects/:id/manager-decision')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async managerDecision(
    @Param('id') id: string,
    @Body() dto: ManagerDecisionDto,
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    return this.service.recordManagerDecision(
      id,
      dto,
      {
        name: req.user?.name,
        email: req.user?.email,
        role: req.user?.role,
      },
      allowed,
      req.user.sub,
    );
  }

  @Get('supervisor-queue')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  supervisorQueue(@Query('tenantId') tenantId?: string) {
    return this.service.findSupervisorQueue(tenantId);
  }

  @Patch('prospects/:id/propose-ct')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  proposeCt(@Param('id') id: string, @Body() dto: ProposeCtDto) {
    return this.service.proposeCtSchedule(id, dto);
  }

  @Patch('prospects/:id/supervisor-ct')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  supervisorCt(
    @Param('id') id: string,
    @Body() dto: SupervisorCtDto,
    @Req() req: { user: { name?: string; email?: string } },
  ) {
    const actorName =
      (req.user?.name as string) ||
      (req.user?.email as string) ||
      'Supervisor';
    return this.service.updateSupervisorCt(id, dto, actorName);
  }

  private async scope(req: Request & { user: CognitoJwtPayload }) {
    const role = req.user.role ?? req.user['cognito:groups']?.[0] ?? 'user';
    const allowed = await this.tenantAccess.getAllowedTenantIds(req.user.sub, role);
    const userId = await this.tenantAccess.resolveInternalUserId(req.user.sub);
    const slugs = role === 'super_admin' ? ['futebol_captacao'] : await this.modules.getSlugsForActor(req.user.sub, role);
    return { allowed, userId, analysis: role === 'super_admin' || slugs.includes('futebol_analise_desempenho'), coordinator: role === 'super_admin' || slugs.includes('futebol_captacao') };
  }

  @Post('competitions/sync-groups')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async syncGroups(@Body() body: { tenantId: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.syncOfficialGroups(body.tenantId, allowed);
  }

  @Get('competitions/internal')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async internalCompetitions(@Query('tenantId') tenantId: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.platform.internalCompetitions(tenantId, allowed);
  }

  @Post('competitions/enable-internal')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async enableInternal(@Body() body: { tenantId: string; competition: string; season: number; category?: string | null; scope?: string | null; coordinatorUserId?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.platform.enableInternal(body, userId, allowed, coordinator);
  }

  @Post('competitions/manual')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async createManual(@Body() body: { tenantId: string; name: string; season: string; country?: string | null; organizer?: string | null; category?: string | null; teams?: string[]; coordinatorUserId?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.platform.createManual(body, userId, allowed, coordinator);
  }

  @Get('competitions/selectors')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async selectors(@Query('tenantId') tenantId: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.platform.selectors(tenantId, allowed, coordinator);
  }

  @Get('competitions/ranking.csv')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async crossCsv(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const { allowed, coordinator } = await this.scope(req);
    const csv = await this.ranking.consolidatedCsv(query.tenantId ?? '', query, allowed, coordinator);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.send(csv);
  }

  @Get('competitions/ranking.xlsx')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async crossXlsx(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const { allowed, coordinator } = await this.scope(req);
    const file = await this.ranking.consolidatedXlsx(query.tenantId ?? '', query, allowed, coordinator);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(file);
  }

  @Get('competitions/ranking/print')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async crossPrint(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.ranking.consolidatedPrint(query.tenantId ?? '', query, allowed, coordinator);
  }

  @Get('competitions/ranking')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async crossRanking(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.ranking.consolidated(query.tenantId ?? '', query, allowed, coordinator);
  }

  @Get('competitions/group')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async groupBoard(@Query() query: { tenantId?: string; tenantIds?: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.platform.group(query, allowed, coordinator);
  }

  @Get('competitions/athletes/:athleteId/dossier')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async dossier(@Param('athleteId') athleteId: string, @Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.ranking.dossier(query.tenantId ?? '', athleteId, query, allowed, coordinator);
  }

  @Get('competitions/intelligence')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async intelligence(@Query('tenantId') tenantId: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.platform.dashboard(tenantId, allowed, coordinator);
  }

  @Get('competitions/plan')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async dailyPlan(@Query('tenantId') tenantId: string, @Query('date') date: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.platform.dailyPlan(tenantId, date, allowed, coordinator);
  }

  @Post('competitions/:id/coverage-plan')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async coveragePlan(@Param('id') id: string, @Body() body: CoverageRequest, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.platform.coveragePlan(id, body, userId, allowed, coordinator);
  }

  @Post('competitions/bulk-assign')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async bulkAssign(@Body() body: { fixtureIds: string[]; userIds: string[]; confirm: boolean }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.platform.bulkAssign(body, userId, allowed, coordinator);
  }

  @Patch('competitions/:id/coordinator')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async setCoordinator(
    @Param('id') id: string,
    @Body() body: { coordinatorUserId?: string | null },
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.platform.setCoordinator(id, body.coordinatorUserId ?? null, userId, allowed, coordinator);
  }

  @Post('competitions/:id/sync-manual')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async manualSync(@Param('id') id: string, @Body() body: { confirm?: boolean; token?: string; correction?: import('../federation/fpf/copinha-2027').ScheduleCorrection },
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator, userId } = await this.viewer(req);
    if (body?.confirm === true && !body.token) throw new BadRequestException('Gere uma prévia antes de confirmar.');
    return this.platform.manualSync(id, allowed, coordinator, userId, body?.confirm === true ? body.token : undefined, body?.correction);
  }

  @Post('competitions/athletes/:id/link-player')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async linkAthlete(@Param('id') id: string, @Body() body: { playerId: string; confirmed: boolean }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.platform.linkAthlete({ athleteId: id, playerId: body.playerId, confirmed: body.confirmed }, userId, allowed, coordinator);
  }

  @Get('competitions')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionsList(@Query('tenantId') tenantId: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.list(tenantId, allowed);
  }

  @Get('competitions/mine')
  async myCompetitions(@Query('filter') filter: string | undefined, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId } = await this.scope(req);
    if (!userId) return [];
    return this.competitions.myAssignments(userId, allowed, filter ?? 'all');
  }

  @Get('competitions/editable-schedule')
  async editableSchedule(@Query('tenantId') tenantId: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.viewer(req);
    return this.competitions.editableSchedule(tenantId, allowed, userId, coordinator);
  }

  @Get('competitions/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionDetail(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    return this.competitions.detail(id, allowed, userId, coordinator);
  }

  @Post('competitions/fixtures/:fixtureId/match-edit/preview')
  async previewMatchEdit(
    @Param('fixtureId') fixtureId: string,
    @Body() body: import('./competition-match-edit.util').MatchEditInput & { expectedVersion?: number },
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Sessão inválida.');
    return this.competitions.previewMatchEdit(fixtureId, body, userId, allowed, coordinator);
  }

  @Patch('competitions/fixtures/:fixtureId/match-edit')
  async applyMatchEdit(
    @Param('fixtureId') fixtureId: string,
    @Body() body: import('./competition-match-edit.util').MatchEditInput & { expectedVersion?: number; confirm?: boolean },
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Sessão inválida.');
    return this.competitions.applyMatchEdit(fixtureId, body, userId, allowed, coordinator);
  }

  @Post('competitions/:id/fixtures/document')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async importFixtures(@Param('id') id: string, @Body() body: { text: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId } = await this.viewer(req);
    return this.competitions.importFixtureDocument(id, body.text, allowed, userId);
  }

  @Post('competitions/:id/fixtures/knockout')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async openFixture(@Param('id') id: string, @Body() body: { label: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId } = await this.viewer(req);
    return this.competitions.createOpenFixture(id, body, allowed, userId);
  }

  @Post('competitions/fixtures/:fixtureId/assignments')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async assignFixture(
    @Param('fixtureId') fixtureId: string,
    @Body() body: { userId: string; deadlineAt?: string | null },
    @Req() req: Request & { user: CognitoJwtPayload },
  ) {
    const { allowed, userId } = await this.scope(req);
    return this.competitions.assign(fixtureId, body, userId ?? req.user.sub, allowed);
  }

  @Post('competitions/evaluations')
  async saveCompetitionEvaluation(@Body() body: {
    fixtureId: string;
    viewerId?: string;
    tenantId?: string;
    athleteId: string;
    clubId: string;
    score?: number | null;
    position?: string | null;
    observation?: string | null;
    recommendation?: string | null;
    technicalNotes?: string | null;
    strengths?: string | null;
    improvements?: string | null;
    videoRef?: string | null;
    matchMinute?: number | null;
    participation?: string | null;
    status?: string;
  }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.saveEvaluation(body, userId, allowed, coordinator);
  }

  @Get('competitions/fixtures/:fixtureId/workspace')
  async fixtureWorkspace(@Param('fixtureId') fixtureId: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.workspace(fixtureId, userId, allowed, coordinator);
  }

  @Post('competitions/:id/clubs/:clubId/crest')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async updateCrest(@Param('id') id: string, @Param('clubId') club: string,
    @UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined, @Body('authorized') authorized: string,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.registerCrest(id, club, file, authorized, userId, allowed, coordinator);
  }

  private async viewer(req: Request & { user: CognitoJwtPayload }) {
    const scope = await this.scope(req);
    if (!scope.userId) throw new BadRequestException('Usuário não identificado.');
    return { ...scope, userId: scope.userId };
  }

  @Get('competitions/:id/library')
  async competitionLibrary(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    return this.library.library(id, await this.viewer(req));
  }

  @Post('competitions/fixtures/:id/recording-request')
  async recordingRequest(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload },
    @Body() body: { kind: 'broken' | 'missing'; version: string }) {
    return this.library.request(id, await this.viewer(req), body.kind, body.version);
  }

  @Get('competitions/fixtures/:id/private-videos')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async privateVideos(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    return this.library.videos(id, await this.viewer(req));
  }

  @Get('competitions/fixtures/:id/archive')
  async archive(@Param('id') id: string, @Query('v') version: string, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const file = await this.library.stream(id, await this.viewer(req), version, req.headers.range);
    res.set({ 'Content-Type': file.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff' });
    if (file.length != null) res.setHeader('Content-Length', file.length);
    if (file.range) res.status(206).setHeader('Content-Range', file.range);
    await pipeline(file.stream, res).catch(error => { if (!res.destroyed) throw error; });
  }

  @Post('competitions/fixtures/:id/archive')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async uploadRecording(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }, @Body() body: UploadAction) {
    return this.library.upload(id, await this.viewer(req), body);
  }

  @Post('competitions/fixtures/:id/archive/:part')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PART_BYTES + 1, files: 1, fields: 1 } }))
  async uploadRecordingPart(@Param('id') id: string, @Param('part') part: string, @Req() req: Request & { user: CognitoJwtPayload },
    @Body('ticket') ticket: string, @UploadedFile() file?: { buffer: Buffer }) {
    return this.library.part(id, await this.viewer(req), ticket, Number(part), file?.buffer);
  }

  @Post('competitions/fixtures/:fixtureId/transmission')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async updateTransmission(@Param('fixtureId') id: string, @Body() body: import('../federation/fixture-broadcast').BroadcastEdit,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator, analysis } = await this.viewer(req);
    return this.competitions.updateTransmission(id, body, userId, allowed, coordinator, analysis);
  }

  @Post('competitions/fixtures/:fixtureId/live')
  async updateLive(@Param('fixtureId') id: string, @Body() body: import('./match-coverage').LiveUpdate,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.updateLive(id, body, userId, allowed, coordinator);
  }

  @Post('competitions/fixtures/:fixtureId/monitor')
  async monitorFromMatch(@Param('fixtureId') id: string, @Body('athleteId') athleteId: string, @Body('reason') reason: string,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.fromMatch(id, athleteId, userId, allowed, coordinator, reason);
  }

  @Post('competitions/fixtures/:fixtureId/fpf-review')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async fpfReview(@Param('fixtureId') fixtureId: string,
    @Body() body: import('./external-competition.service').FpfReview,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.reconcileFpf(fixtureId, body, userId, allowed, coordinator);
  }

  @Post('competitions/fixtures/:fixtureId/shirt')
  async selectShirt(@Param('fixtureId') id: string, @Body() body: Parameters<ExternalCompetitionService['selectShirt']>[1],
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.viewer(req);
    return this.competitions.selectShirt(id, body, userId, allowed, coordinator);
  }

  @Get('competitions/:id/identities')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async identities(@Param('id') id: string, @Query('search') search: string | undefined,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.viewer(req);
    return this.competitions.identities(id, userId, allowed, coordinator, search);
  }

  @Post('competitions/fixtures/:fixtureId/identify')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async identify(@Param('fixtureId') id: string, @Body() body: import('./jersey-identity').Identification,
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.viewer(req);
    return this.competitions.identify(id, body, userId, allowed, coordinator);
  }

  @Post('competitions/fixtures/:fixtureId/roster')
  async addRoster(@Param('fixtureId') fixtureId: string, @Body() body: {
    athleteId?: string;
    clubId: string;
    name: string;
    shirtNumber?: number | null;
    role: 'starter' | 'substitute';
    position?: string | null;
  }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.addProvisionalPlayer(fixtureId, body, userId, allowed, coordinator);
  }

  @Post('competitions/fixtures/:fixtureId/observations')
  async addLiveObservation(@Param('fixtureId') fixtureId: string, @Body() body: { athleteId: string; minute: number; text: string; tenantId: string; viewerId: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.addObservation(fixtureId, body.athleteId, body, userId, allowed, coordinator);
  }

  @Post('competitions/assignments/:id/substitution')
  async changeSubstitution(@Param('id') id: string, @Body() body: Parameters<ExternalCompetitionService['changeSubstitution']>[1],
    @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.changeSubstitution(id, body, userId, allowed, coordinator);
  }

  @Post('competitions/fixtures/:fixtureId/status')
  async assignmentStatus(@Param('fixtureId') fixtureId: string, @Body() body: { action: 'start' | 'complete' | 'reopen'; userId?: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.setAssignmentStatus(fixtureId, body.action, userId, allowed, coordinator, body.userId);
  }

  @Get('competitions/:id/ranking')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionRanking(@Param('id') id: string, @Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.ranking.ranking(id, query, allowed, coordinator);
  }

  @Get('competitions/:id/ranking/print')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionRankingPrint(@Param('id') id: string, @Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.ranking.printData(id, query, allowed, coordinator);
  }

  @Get('competitions/:id/ranking.csv')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionRankingCsv(@Param('id') id: string, @Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const { allowed, coordinator } = await this.scope(req);
    const csv = await this.ranking.exportCsv(id, query, allowed, coordinator);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ranking-talentos.csv"');
    res.send(csv);
  }

  @Get('competitions/:id/ranking.xlsx')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionRankingXlsx(@Param('id') id: string, @Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const { allowed, coordinator } = await this.scope(req);
    const file = await this.ranking.exportXlsx(id, query, allowed, coordinator);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="ranking-talentos.xlsx"');
    res.send(file);
  }

  @Get('competitions/:id/athletes/:athleteId')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionAthlete(@Param('id') id: string, @Param('athleteId') athleteId: string, @Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.ranking.profile(id, athleteId, query, allowed, coordinator);
  }

  @Get('monitoring')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringList(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.monitoring.list(query, allowed, coordinator);
  }

  @Post('monitoring')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringStart(@Body() body: { athleteId: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.start(body.athleteId, userId, allowed, coordinator);
  }

  @Post('monitoring/:id/archive')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringArchive(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.archive(id, userId, allowed, coordinator);
  }

  @Post('monitoring/:id/stage')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringStage(@Param('id') id: string, @Body() body: { stage: string; reason?: string | null; nextAction?: string | null; nextReviewAt?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.transition(id, body, userId, allowed, coordinator);
  }

  @Post('monitoring/:id/interests')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringInterests(@Param('id') id: string, @Body() body: { interests: Array<{ kind: string; targetTenantId?: string | null; targetCategory?: string | null; targetPosition?: string | null; justification?: string | null; priority?: string | null; nextAction?: string | null }> }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.saveInterests(id, body.interests ?? [], userId, allowed, coordinator);
  }

  @Post('monitoring/:id/safeguards')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringSafeguards(@Param('id') id: string, @Body() body: { legalStatus?: string; eligibilityStatus?: string; existingRepresentation?: string; guardianAuthorization?: string; notes?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.saveSafeguards(id, body, userId, allowed, coordinator);
  }

  @Post('monitoring/:id/tasks')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringTask(@Param('id') id: string, @Body() body: { title: string; assigneeUserId?: string | null; deadlineAt?: string | null; priority?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.addTask(id, body, userId, allowed, coordinator);
  }

  @Post('monitoring/tasks/:taskId/complete')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringCompleteTask(@Param('taskId') taskId: string, @Body() body: { notes?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.completeTask(taskId, body.notes ?? null, userId, allowed, coordinator);
  }

  @Post('monitoring/:id/second-evaluation')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringSecond(@Param('id') id: string, @Body() body: { userId: string; fixtureId: string; objectives: string; deadlineAt?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.requestSecondEvaluation(id, body, userId, allowed, coordinator);
  }

  @Get('monitoring/:id/upcoming')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringUpcoming(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, coordinator } = await this.scope(req);
    return this.monitoring.upcoming(id, allowed, coordinator);
  }

  @Post('monitoring/:id/handoff')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringHandoff(@Param('id') id: string, @Body() body: { targetTenantId: string; targetCategory?: string | null }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.monitoring.handoff(id, body, userId, allowed, coordinator);
  }

  @Get('monitoring/export.csv')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringCsv(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const { allowed, coordinator } = await this.scope(req);
    const csv = await this.monitoring.export(query, 'csv', allowed, coordinator);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="atletas-monitorados.csv"');
    res.send(csv);
  }

  @Get('monitoring/export.xlsx')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async monitoringXlsx(@Query() query: Record<string, string | undefined>, @Req() req: Request & { user: CognitoJwtPayload }, @Res() res: Response) {
    const { allowed, coordinator } = await this.scope(req);
    const file = await this.monitoring.export(query, 'xlsx', allowed, coordinator);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="atletas-monitorados.xlsx"');
    res.send(file);
  }

  @Get('competitions/:id/evaluation-summary')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async evaluationSummary(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.evaluationSummary(id, allowed);
  }

  @Post('competitions/athletes')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async registerExternalAthlete(@Body() body: { tenantId: string; registrationId?: string; sourceAthleteId?: string; name: string; currentClub?: string; position?: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.registerAthlete(body.tenantId, body, allowed);
  }

  @Post('competitions/athletes/:id/promote')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async promoteAthlete(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.promote(id, allowed);
  }
}

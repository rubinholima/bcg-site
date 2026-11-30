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
    private readonly ranking: CompetitionRankingService,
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
  findProspect(@Param('id') id: string) {
    return this.service.findProspect(id);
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
  uploadProspectPhoto(
    @Param('id') id: string,
    @Param('kind') kind: string,
    @UploadedFile() file?: { buffer: Buffer; mimetype?: string; originalname?: string },
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('Envie o arquivo no campo "file".');
    }
    return this.service.uploadProspectPhoto(id, kind, file);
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
  managerQueue(@Query('tenantId') tenantId?: string) {
    return this.service.findManagerQueue(tenantId);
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
    return { allowed, userId, coordinator: role === 'super_admin' || slugs.includes('futebol_captacao') };
  }

  @Post('competitions/sync-groups')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async syncGroups(@Body() body: { tenantId: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.syncOfficialGroups(body.tenantId, allowed);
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

  @Get('competitions/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async competitionDetail(@Param('id') id: string, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.detail(id, allowed);
  }

  @Post('competitions/:id/fixtures/document')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async importFixtures(@Param('id') id: string, @Body() body: { text: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.importFixtureDocument(id, body.text, allowed);
  }

  @Post('competitions/:id/fixtures/knockout')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('futebol_captacao')
  async openFixture(@Param('id') id: string, @Body() body: { label: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed } = await this.scope(req);
    return this.competitions.createOpenFixture(id, body, allowed);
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
    athleteId: string;
    clubId: string;
    score?: number | null;
    position?: string | null;
    observation?: string | null;
    recommendation?: string | null;
    technicalNotes?: string | null;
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

  @Post('competitions/fixtures/:fixtureId/roster')
  async addRoster(@Param('fixtureId') fixtureId: string, @Body() body: {
    clubId: string;
    sourceAthleteId: string;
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
  async addLiveObservation(@Param('fixtureId') fixtureId: string, @Body() body: { athleteId: string; minute: number; text: string }, @Req() req: Request & { user: CognitoJwtPayload }) {
    const { allowed, userId, coordinator } = await this.scope(req);
    if (!userId) throw new BadRequestException('Usuário não identificado.');
    return this.competitions.addObservation(fixtureId, body.athleteId, body, userId, allowed, coordinator);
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

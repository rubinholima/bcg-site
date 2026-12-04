import { Body, Controller, ForbiddenException, Get, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { JwtAuthGuard, CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { TenantAccessService } from '../auth/tenant-access.service';
import { AthleteContractWorkflowService } from './athlete-contract-workflow.service';
import { DocusignAuthService } from './docusign-auth.service';

@Controller()
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class AthleteContractWorkflowController {
  constructor(
    private readonly workflow: AthleteContractWorkflowService,
    private readonly tenantAccess: TenantAccessService,
    private readonly docusignAuth: DocusignAuthService,
  ) {}

  private async allowed(req: Request & { user: CognitoJwtPayload }) {
    return this.tenantAccess.getAllowedTenantIds(req.user.sub, req.user.role ?? 'user');
  }

  @Get('athlete-contracts/docusign/status')
  docusignStatus() {
    return this.workflow.docusignStatus();
  }

  @Get('athlete-contracts/docusign/admin-status')
  docusignAdminStatus(@Req() req: Request & { user: CognitoJwtPayload }) {
    this.assertDocusignAdmin(req.user.role);
    return this.docusignAuth.adminStatus();
  }

  @Post('athlete-contracts/docusign/test')
  docusignTest(@Req() req: Request & { user: CognitoJwtPayload }) {
    this.assertDocusignAdmin(req.user.role);
    return this.docusignAuth.testConnection();
  }

  private assertDocusignAdmin(role: string | undefined) {
    if (role !== 'super_admin') {
      throw new ForbiddenException('A conta DocuSign do grupo não é compartilhada.');
    }
  }

  @Post('tenants/:tenantId/athlete-legal-templates')
  async createTemplate(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.workflow.createTemplate(tenantId, req.user, await this.allowed(req), body);
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/file')
  @UseInterceptors(FileInterceptor('file'))
  async uploadTemplate(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
    @UploadedFile() file: { buffer: Buffer; originalname?: string; mimetype?: string },
  ) {
    return this.workflow.uploadTemplateFile(tenantId, templateId, req.user, await this.allowed(req), file);
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/approve')
  async approveTemplate(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
  ) {
    return this.workflow.approveTemplate(tenantId, templateId, req.user, await this.allowed(req));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/verify-historical')
  async verifyHistorical(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
    @Body() body: { provenance?: string },
  ) {
    return this.workflow.verifyHistorical(playerId, contractId, req.user, await this.allowed(req), String(body.provenance ?? ''));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/workflow')
  async advance(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
    @Body() body: { stage?: string },
  ) {
    return this.workflow.advance(playerId, contractId, req.user, await this.allowed(req), String(body.stage ?? ''));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/amendment')
  async amendment(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
  ) {
    return this.workflow.createAmendment(playerId, contractId, req.user, await this.allowed(req));
  }

  @Get('players/:playerId/athlete-contracts/:contractId/bonus-rules')
  async rules(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
  ) {
    return this.workflow.listBonusRules(playerId, contractId, req.user, await this.allowed(req));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/bonus-rules')
  async addRule(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.workflow.addBonusRule(playerId, contractId, req.user, await this.allowed(req), body);
  }

  @Post('players/:playerId/athlete-contracts/:contractId/bonus-evidence')
  async evidence(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.workflow.submitEvidence(playerId, contractId, req.user, await this.allowed(req), body);
  }

  @Post('players/:playerId/athlete-contracts/bonus-accruals/:accrualId/validate')
  async validate(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('accrualId') accrualId: string,
  ) {
    return this.workflow.validateAccrual(playerId, accrualId, req.user, await this.allowed(req));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/obligation-approval')
  async approval(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
    @Body() body: { side?: string },
  ) {
    return this.workflow.approveObligationSide(playerId, contractId, req.user, await this.allowed(req), String(body.side ?? ''));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/obligations')
  async obligations(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
  ) {
    return this.workflow.generateObligations(playerId, contractId, req.user, await this.allowed(req));
  }

  @Post('players/:playerId/athlete-contracts/:contractId/docusign/prepare')
  prepare() {
    return this.workflow.prepareEnvelope();
  }
}

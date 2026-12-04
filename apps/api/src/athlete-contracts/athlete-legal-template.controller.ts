import { Body, Controller, Get, Param, Post, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { JwtAuthGuard, CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { TenantAccessService } from '../auth/tenant-access.service';
import { AthleteLegalTemplateService } from './athlete-legal-template.service';
import { docusignConfigStatus } from './docusign-signature.util';

@Controller()
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class AthleteLegalTemplateController {
  constructor(
    private readonly templates: AthleteLegalTemplateService,
    private readonly tenantAccess: TenantAccessService,
  ) {}

  private async allowed(req: Request & { user: CognitoJwtPayload }) {
    return this.tenantAccess.getAllowedTenantIds(req.user.sub, req.user.role ?? 'user');
  }

  @Get('athlete-legal-templates/catalog')
  catalog() {
    return { ...this.templates.catalog(), signature: docusignConfigStatus() };
  }

  @Get('tenants/:tenantId/athlete-legal-templates')
  async list(@Req() req: Request & { user: CognitoJwtPayload }, @Param('tenantId') tenantId: string) {
    return this.templates.list(tenantId, req.user, await this.allowed(req));
  }

  @Post('tenants/:tenantId/athlete-legal-templates/import')
  async importCatalog(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Body() body: { code?: string },
  ) {
    return this.templates.importCatalog(tenantId, String(body.code ?? ''), req.user, await this.allowed(req));
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/docx')
  @UseInterceptors(FileInterceptor('file'))
  async upload(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
    @UploadedFile() file: { buffer: Buffer; originalname?: string; mimetype?: string },
  ) {
    return this.templates.uploadDocx(tenantId, templateId, req.user, await this.allowed(req), file);
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/fields')
  async fields(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.templates.updateFields(tenantId, templateId, req.user, await this.allowed(req), body);
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/duplicate')
  async duplicate(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
  ) {
    return this.templates.duplicate(tenantId, templateId, req.user, await this.allowed(req));
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/approve-docx')
  async approve(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
  ) {
    return this.templates.approve(tenantId, templateId, req.user, await this.allowed(req));
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/version')
  async version(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
  ) {
    return this.templates.newVersion(tenantId, templateId, req.user, await this.allowed(req));
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/archive')
  async archive(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
  ) {
    return this.templates.archive(tenantId, templateId, req.user, await this.allowed(req));
  }

  @Post('tenants/:tenantId/athlete-legal-templates/:templateId/scope')
  async scope(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('tenantId') tenantId: string,
    @Param('templateId') templateId: string,
    @Body() body: { scope?: string },
  ) {
    return this.templates.setScope(tenantId, templateId, String(body.scope ?? ''), req.user, await this.allowed(req));
  }

  @Get('players/:playerId/athlete-contracts/:contractId/document-check')
  async check(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
  ) {
    const rendered = await this.templates.preview(playerId, contractId, req.user, await this.allowed(req));
    return {
      filename: rendered.filename,
      missing: rendered.missing,
      flags: rendered.flags,
      ambiguousAmounts: rendered.ambiguousAmounts,
    };
  }

  @Get('players/:playerId/athlete-contracts/:contractId/document-preview')
  async preview(
    @Req() req: Request & { user: CognitoJwtPayload },
    @Param('playerId') playerId: string,
    @Param('contractId') contractId: string,
  ) {
    const rendered = await this.templates.preview(playerId, contractId, req.user, await this.allowed(req));
    return new StreamableFile(rendered.buffer, {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      disposition: `attachment; filename="${rendered.filename.replace(/"/g, '')}"`,
    });
  }
}

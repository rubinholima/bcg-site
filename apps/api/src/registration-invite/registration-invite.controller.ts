import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { TenantAccessService } from '../auth/tenant-access.service';
import { JwtAuthGuard, type CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { DashboardRolesGuard } from '../auth/roles.guard';
import { RequireModule } from '../auth/require-module.decorator';
import { RejectRegistrationDto } from './dto/reject-registration.dto';
import { RegistrationInviteService } from './registration-invite.service';

class CreateInviteBodyDto {
  sendEmail?: boolean;
  expiresInDays?: number;
}

@Controller('registration-invites')
@UseGuards(JwtAuthGuard, DashboardRolesGuard)
export class RegistrationInviteController {
  constructor(
    private readonly service: RegistrationInviteService,
    private readonly tenants: TenantAccessService,
  ) {}

  private async reviewScope(req: Request) {
    const user = (req as Request & { user?: CognitoJwtPayload }).user;
    if (!user?.sub) return [];
    return this.tenants.getAllowedTenantIds(user.sub, user.role ?? user['cognito:groups']?.[0] ?? 'user');
  }

  @Post('player/:playerId')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('cad_jogadores')
  createForPlayer(
    @Param('playerId') playerId: string,
    @Body() body: CreateInviteBodyDto,
    @Req() req: Request & { user: { sub?: string } },
  ) {
    return this.service.createForPlayer(playerId, {
      sendEmail: body.sendEmail !== false,
      expiresInDays: body.expiresInDays,
      createdByUserId: req.user.sub,
    });
  }

  @Post('employee/:employeeId')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_rh')
  createForEmployee(
    @Param('employeeId') employeeId: string,
    @Body() body: CreateInviteBodyDto,
    @Req() req: Request & { user: { sub?: string } },
  ) {
    return this.service.createForEmployee(employeeId, {
      sendEmail: body.sendEmail !== false,
      expiresInDays: body.expiresInDays,
      createdByUserId: req.user.sub,
    });
  }

  @Post('player/:playerId/whatsapp')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('cad_jogadores')
  createForPlayerWhatsApp(
    @Param('playerId') playerId: string,
    @Body() body: CreateInviteBodyDto,
    @Req() req: Request & { user: { sub?: string } },
  ) {
    return this.service.createForPlayer(playerId, {
      sendEmail: false,
      expiresInDays: body.expiresInDays,
      createdByUserId: req.user.sub,
    });
  }

  @Post('employee/:employeeId/whatsapp')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_rh')
  createForEmployeeWhatsApp(
    @Param('employeeId') employeeId: string,
    @Body() body: CreateInviteBodyDto,
    @Req() req: Request & { user: { sub?: string } },
  ) {
    return this.service.createForEmployee(employeeId, {
      sendEmail: false,
      expiresInDays: body.expiresInDays,
      createdByUserId: req.user.sub,
    });
  }

  @Get('pending')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_rh')
  async listPending(@Req() req: Request, @Query('tenantId') tenantId?: string) {
    const allowed = await this.reviewScope(req);
    if (tenantId) this.tenants.assertCanAccessTenant(allowed, tenantId);
    return this.service.listPendingReviews(tenantId ? [tenantId] : allowed);
  }

  @Get('pending/:id')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_rh')
  async getPendingDetail(@Req() req: Request, @Param('id') id: string) {
    return this.service.getReviewDetail(id, await this.reviewScope(req));
  }

  @Post('pending/:id/approve')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_rh')
  async approve(
    @Param('id') id: string,
    @Req() req: Request & { user: { sub?: string } },
  ) {
    return this.service.approveReview(id, await this.reviewScope(req), req.user.sub);
  }

  @Post('pending/:id/reject')
  @UseGuards(ModuleAccessGuard)
  @RequireModule('adm_rh')
  async reject(
    @Param('id') id: string,
    @Body() body: RejectRegistrationDto,
    @Req() req: Request & { user: { sub?: string } },
  ) {
    return this.service.rejectReview(id, body, await this.reviewScope(req), req.user.sub);
  }
}

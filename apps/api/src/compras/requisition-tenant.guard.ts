import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { TenantAccessService } from '../auth/tenant-access.service';
import { PrismaService } from '../prisma/prisma.service';

export type RequisitionRequest = Request & { user: CognitoJwtPayload; allowedTenants: string[] | null };

@Injectable()
export class RequisitionTenantGuard implements CanActivate {
  constructor(private readonly db: PrismaService, private readonly tenants: TenantAccessService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<RequisitionRequest>();
    const allowed = await this.tenants.getAllowedTenantIds(req.user.sub, req.user.role);
    req.allowedTenants = allowed;
    for (const id of [req.query.tenantId, req.body?.tenantId]) {
      if (id == null || id === '') continue;
      if (typeof id !== 'string' || id.trim() !== id) throw new ForbiddenException('Empresa inválida.');
      this.tenants.assertCanAccessTenant(allowed, id);
    }
    if (req.params.id) {
      const row = await this.db.purchaseRequisition.findFirst({
        where: { id: String(req.params.id), ...(allowed ? { tenantId: { in: allowed } } : {}) }, select: { id: true },
      });
      if (!row) throw new NotFoundException('Requisição indisponível.');
    }
    return true;
  }
}

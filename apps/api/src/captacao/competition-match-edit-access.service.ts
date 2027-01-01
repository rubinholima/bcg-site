import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { isFootballManagementRole } from '../modules/football-domain-access.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  canEditCompetitionMatch,
  isFootballSupervisorJobRole,
  type CompetitionMatchEditAuthInput,
} from './competition-match-edit-access.util';

@Injectable()
export class CompetitionMatchEditAccessService {
  constructor(private readonly prisma: PrismaService) {}

  private async footballLeadership(db: Prisma.TransactionClient, email: string, tenantId: string) {
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const start = new Date(day + 'T00:00:00Z');
    const end = new Date(day + 'T23:59:59.999Z');
    const account = { equals: email, mode: 'insensitive' as const };
    const jobRole = { select: {
      name: true, code: true, isActive: true, tenantId: true, forFootball: true,
      department: { select: { name: true } },
    } };
    const [contracts, staff] = await Promise.all([
      db.employment.findMany({
        where: {
          tenantId, status: 'ativo', employee: { tenantId, email: account }, startDate: { lte: end },
          OR: [{ endDate: null }, { endDate: { gte: start } }],
        },
        select: { jobRole, department: { select: { name: true } } },
      }),
      db.technicalStaff.findMany({
        where: {
          tenantId, email: account,
          AND: [
            { OR: [{ contractStart: null }, { contractStart: { lte: end } }] },
            { OR: [{ contractEnd: null }, { contractEnd: { gte: start } }] },
          ],
        },
        select: { role: true, jobRole },
      }),
    ]);
    const registered = (job: (typeof contracts)[number]['jobRole']) =>
      job.isActive && (job.tenantId == null || job.tenantId === tenantId);
    const supervisor = (job: (typeof contracts)[number]['jobRole']) =>
      registered(job) && isFootballSupervisorJobRole(job);
    const footballSupervisor = contracts.some(c => supervisor({ ...c.jobRole, department: c.department ?? c.jobRole.department }))
      || staff.some(s => s.jobRole ? supervisor(s.jobRole) : s.role.trim().toLowerCase() === 'supervisor');
    const manager = [...contracts, ...staff].some(({ jobRole: job }) => job && registered(job) &&
      (job.forFootball || job.department?.name.toUpperCase().includes('FUTEBOL')) &&
      /^(GESTOR|GERENTE|COORDENADOR)( DE (FUTEBOL|CAPTAÇÃO|CAPTACAO|COMPETIÇÕES|COMPETICOES))?$/.test(job.name.trim().toUpperCase()))
      || staff.some(s => !s.jobRole && isFootballManagementRole(s.role));
    return { footballSupervisor, manager };
  }

  async resolveAuth(
    actorId: string,
    tenantId: string,
    coordinatorModule: boolean,
    competitionCoordinatorUserId: string | null | undefined,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<CompetitionMatchEditAuthInput & { canEdit: boolean }> {
    const account = await db.user.findUnique({
      where: { id: actorId },
      select: {
        email: true, role: true, blocked: true,
        userTenants: { where: { tenantId }, select: { tenantId: true } },
        moduleOverrides: {
          where: { effect: 'deny', module: { slug: { in: [
            'futebol_captacao', 'futebol__futebol_captacao', 'futebol/futebol_captacao__futebol_captacao_competicoes',
          ] } } },
          select: { id: true },
        },
      },
    });
    const authorized = !!account && !account.blocked && (account.role === 'super_admin' ||
      (account.userTenants.length > 0 && !account.moduleOverrides.length));
    const email = account?.email.trim();
    const { footballSupervisor, manager } = authorized && email
      ? await this.footballLeadership(db, email, tenantId)
      : { footballSupervisor: false, manager: false };
    const input: CompetitionMatchEditAuthInput = {
      actorId,
      role: account?.role,
      coordinatorModule,
      competitionCoordinatorUserId,
      footballSupervisor: authorized && (footballSupervisor || account?.role === 'supervisor'),
    };
    return { ...input, canEdit: authorized && (manager || canEditCompetitionMatch(input)) };
  }
}
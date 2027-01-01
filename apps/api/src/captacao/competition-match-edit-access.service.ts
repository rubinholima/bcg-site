import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  canEditCompetitionMatch,
  isFootballSupervisorJobRole,
  type CompetitionMatchEditAuthInput,
} from './competition-match-edit-access.util';

@Injectable()
export class CompetitionMatchEditAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async isActiveFootballSupervisor(userId: string, tenantId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    const email = user?.email?.trim().toLowerCase();
    if (!email) return false;
    const employment = await this.prisma.employment.findFirst({
      where: {
        tenantId,
        status: 'ativo',
        employee: { tenantId, email: { equals: email, mode: 'insensitive' } },
      },
      include: { jobRole: { include: { department: true } } },
    });
    if (!employment?.jobRole) return false;
    return isFootballSupervisorJobRole(employment.jobRole);
  }

  async resolveAuth(
    actorId: string,
    tenantId: string,
    role: string | null | undefined,
    coordinatorModule: boolean,
    competitionCoordinatorUserId: string | null | undefined,
  ): Promise<CompetitionMatchEditAuthInput & { canEdit: boolean }> {
    const footballSupervisor = await this.isActiveFootballSupervisor(actorId, tenantId);
    const input: CompetitionMatchEditAuthInput = {
      actorId,
      role,
      coordinatorModule,
      competitionCoordinatorUserId,
      footballSupervisor,
    };
    return { ...input, canEdit: canEditCompetitionMatch(input) };
  }
}
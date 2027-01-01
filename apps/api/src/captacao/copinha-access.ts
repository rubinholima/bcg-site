import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { COPINHA_KEY } from '../federation/fpf/copinha-2027';

// A club membership alone never grants access to the competition.
export async function assertCompetitionReader(
  db: Prisma.TransactionClient,
  competition: { id: string; sourceKey: string; tenantId: string },
  actorId: string,
  coordinator: boolean,
  assigned = false,
) {
  if (coordinator || assigned) return;
  if (
    competition.sourceKey === COPINHA_KEY &&
    (await db.externalMatchAssignment.findFirst({
      where: { userId: actorId, fixture: { competitionId: competition.id }, user: { blocked: false } },
      select: { id: true },
    }))
  )
    return;
  throw new ForbiddenException('Sem designação nesta competição.');
}

export function originEvent(official: boolean) {
  return { action: 'assessment_origin', kind: official ? 'official' : 'complementary', at: new Date().toISOString() };
}

// Origin survives reassignment. Unmarked historical submissions retain their prior eligibility.
export function assessmentKind(revisions: Prisma.JsonValue) {
  if (
    Array.isArray(revisions) &&
    revisions.some(
      (r) =>
        r &&
        typeof r === 'object' &&
        !Array.isArray(r) &&
        r.action === 'assessment_origin' &&
        r.kind === 'complementary',
    )
  )
    return 'complementary';
  return 'official';
}

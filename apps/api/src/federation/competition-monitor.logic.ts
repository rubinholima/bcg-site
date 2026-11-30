export type RosterSlot = {
  id: string;
  athleteKey: string;
  provisional: boolean;
};

export function externalAthleteKey(input: { registrationId?: string | null; sourceAthleteId?: string | null }): string | null {
  const registration = input.registrationId?.trim();
  const source = input.sourceAthleteId?.trim();
  if (registration) return `reg:${registration}`;
  if (source) return `src:${source}`;
  return null;
}

export function assertSeasonIsolation(targetSeason: string, documentSeason: string) {
  if (targetSeason !== documentSeason) {
    throw new Error(`Temporada ${documentSeason} não entra na competição ${targetSeason}.`);
  }
}

export function planUpsert(existingKeys: string[], incomingKeys: string[]) {
  const existing = new Set(existingKeys);
  return {
    create: incomingKeys.filter((key) => !existing.has(key)),
    update: incomingKeys.filter((key) => existing.has(key)),
  };
}

export function planRosterReconciliation(current: RosterSlot[], officialKeys: string[]) {
  const official = new Set(officialKeys);
  return {
    removeProvisionalIds: current.filter((slot) => slot.provisional && !official.has(slot.athleteKey)).map((slot) => slot.id),
    keepOfficialIds: current.filter((slot) => official.has(slot.athleteKey)).map((slot) => slot.id),
    preservedEvaluations: true,
  };
}

export function scheduleConflict(
  slots: Array<{ userId: string; fixtureId: string; kickoffMs: number | null }>,
  next: { userId: string; fixtureId: string; kickoffMs: number | null },
) {
  if (next.kickoffMs == null) return null;
  const windowMs = 3 * 60 * 60 * 1000;
  return slots.find((slot) =>
    slot.userId === next.userId
    && slot.fixtureId !== next.fixtureId
    && slot.kickoffMs != null
    && Math.abs(slot.kickoffMs - next.kickoffMs!) < windowMs,
  ) ?? null;
}

export function starsFromScore(score: number | null): number | null {
  if (score == null) return null;
  if (score < 0 || score > 10) throw new Error('Nota fora de 0 a 10.');
  return score / 2;
}

export function assignmentNotice(input: { matchLabel: string; deadline: string | null }) {
  return {
    channel: 'in_app' as const,
    dispatch: false,
    title: 'Jogo designado para avaliação',
    body: `${input.matchLabel}${input.deadline ? ` · prazo ${input.deadline}` : ''}`,
  };
}

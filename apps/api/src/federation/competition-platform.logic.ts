export type MatchIdentity = {
  sourceKey?: string | null;
  fmfMatchReportId?: string | null;
  home?: string | null;
  away?: string | null;
  kickoffMs?: number | null;
};

export type FederationAdapter = {
  id: string;
  implemented: boolean;
  capabilities: string[];
};

export const FEDERATION_ADAPTERS: FederationAdapter[] = [
  { id: 'fmf', implemented: true, capabilities: ['competitions', 'fixtures', 'results', 'reports', 'lineups', 'source-id'] },
  { id: 'fpf', implemented: true, capabilities: ['groups', 'teams', 'historical-fixtures'] },
  { id: 'ferj', implemented: false, capabilities: [] },
  { id: 'cbf', implemented: false, capabilities: [] },
];

export function competitionSourceKey(origin: 'internal' | 'external' | 'manual', season: string, name: string) {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  return `${origin}:${season}:${slug}`;
}

export function sameCanonicalMatch(left: MatchIdentity, right: MatchIdentity) {
  if (left.fmfMatchReportId && left.fmfMatchReportId === right.fmfMatchReportId) return true;
  if (left.sourceKey && left.sourceKey === right.sourceKey) return true;
  return false;
}

export function reuseOperationalRating(existing: { playerId: string; matchKey: string; rating: number } | null) {
  if (!existing || existing.rating == null) return { reuse: false as const };
  return { reuse: true as const, rating: existing.rating, matchKey: existing.matchKey };
}

export function linkIdentity(input: { sameSource: boolean; nameSimilar: boolean; confirmed: boolean }) {
  if (input.sameSource) return { link: true, reason: 'identidade da fonte' };
  if (!input.confirmed) throw new Error('Vínculo de identidade exige confirmação.');
  if (input.nameSimilar && !input.confirmed) throw new Error('Nome parecido não une atletas.');
  return { link: true, reason: 'confirmação manual' };
}

export function crossCompetitionAverage(groups: Array<{ competitionId: string; matches: Array<{ matchKey: string; average: number }> }>) {
  const seen = new Set<string>();
  const unique: number[] = [];
  for (const group of groups) {
    for (const match of group.matches) {
      if (seen.has(match.matchKey)) continue;
      seen.add(match.matchKey);
      unique.push(match.average);
    }
  }
  return {
    competitions: new Set(groups.map((group) => group.competitionId)).size,
    matches: unique.length,
    overall: unique.length ? unique.reduce((sum, value) => sum + value, 0) / unique.length : null,
  };
}

export function eligibleStaff(people: Array<{ id: string; name: string; role: string; blocked: boolean; tenantName: string }>) {
  return people.filter((person) => !person.blocked).map((person) => ({
    id: person.id,
    label: `${person.name} · ${person.tenantName} · ${person.role}`,
  }));
}

export function planBulkAssignment(input: { confirm: boolean; coordinator: boolean; conflicts: string[] }) {
  if (!input.coordinator) throw new Error('Designação em lote restrita à coordenação.');
  if (!input.confirm) throw new Error('Confirme a designação em lote.');
  if (input.conflicts.length) throw new Error('Há conflito de agenda.');
  return { assign: true };
}

export function notificationPlan(input: { recipientUserId: string; kind: string; subjectId: string; alreadySent: string[] }) {
  const key = `${input.kind}:${input.subjectId}:${input.recipientUserId}`;
  if (input.alreadySent.includes(key)) return { dispatch: false as const, duplicate: true, key };
  return { dispatch: false as const, duplicate: false, key, recipientUserId: input.recipientUserId };
}

export function claimSync(input: { lockUntilMs: number | null; nowMs: number }) {
  if (input.lockUntilMs != null && input.lockUntilMs > input.nowMs) throw new Error('Sincronização já em andamento.');
  return { lockUntilMs: input.nowMs + 60_000 };
}

export function syncPlan(input: { enabled: boolean; manual: boolean }) {
  if (!input.manual && !input.enabled) throw new Error('A sincronização agendada permanece desligada.');
  return { run: input.manual, schedule: false as const };
}

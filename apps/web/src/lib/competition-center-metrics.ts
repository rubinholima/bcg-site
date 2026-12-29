import type { CalendarMatch } from "@/components/dashboard/futebol/CompetitionCalendar";

const TZ = "America/Sao_Paulo";

export function todayBrazil(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date());
}

export type CompetitionOverviewMetrics = {
  today: number;
  liveCandidate: number;
  upcoming: number;
  latestResults: CalendarMatch[];
  unassigned: number;
  assigned: number;
  evaluationsPending: number;
  evaluationsCompleted: number;
  coveragePct: number;
  finished: number;
  total: number;
};

export function computeOverviewMetrics(fixtures: CalendarMatch[]): CompetitionOverviewMetrics {
  const today = todayBrazil();
  const now = Date.now();
  let todayCount = 0;
  let upcoming = 0;
  let unassigned = 0;
  let assigned = 0;
  let evaluationsPending = 0;
  let evaluationsCompleted = 0;
  let liveCandidate = 0;
  let finished = 0;

  for (const match of fixtures) {
    if (match.dateLabel === today) todayCount += 1;
    const kick = match.kickoffAt ? Date.parse(match.kickoffAt) : NaN;
    if (match.status === "scheduled" && match.dateLabel && match.dateLabel >= today) upcoming += 1;
    if (match.status === "finished") finished += 1;
    if (!Number.isNaN(kick) && Math.abs(kick - now) < 2 * 60 * 60 * 1000 && match.status === "scheduled") {
      liveCandidate += 1;
    }
    const rows = match.assignments ?? [];
    if (!rows.length) unassigned += 1;
    else assigned += 1;
    for (const row of rows) {
      if (row.status === "completed") evaluationsCompleted += 1;
      else evaluationsPending += 1;
    }
  }

  const latestResults = fixtures
    .filter((m) => m.status === "finished" && m.homeScore != null && m.awayScore != null)
    .sort((a, b) => (b.kickoffAt ?? "").localeCompare(a.kickoffAt ?? ""))
    .slice(0, 5);

  const total = fixtures.length;
  const coveragePct = total ? Math.round((assigned / total) * 100) : 0;

  return {
    today: todayCount,
    liveCandidate,
    upcoming,
    latestResults,
    unassigned,
    assigned,
    evaluationsPending,
    evaluationsCompleted,
    coveragePct,
    finished,
    total,
  };
}
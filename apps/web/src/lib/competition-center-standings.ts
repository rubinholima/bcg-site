import type { CalendarMatch } from "@/components/dashboard/futebol/CompetitionCalendar";

export type StandingsRow = {
  clubKey: string;
  clubName: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
};

export type GroupStandings = {
  groupId: string;
  groupName: string;
  rows: StandingsRow[];
  provisional: boolean;
  officialPublished: boolean;
};

function clubName(match: CalendarMatch, side: "home" | "away"): string | null {
  const label = side === "home" ? match.homeLabel : match.awayLabel;
  return label?.trim() || null;
}

export function computeGroupStandings(
  fixtures: CalendarMatch[],
  groups: Array<{ id: string; name: string }>,
): GroupStandings[] {
  const byGroup = new Map<string, Map<string, StandingsRow>>();
  let finishedCount = 0;
  let scheduledGroupMatches = 0;

  for (const group of groups) {
    byGroup.set(group.id, new Map());
  }

  for (const match of fixtures) {
    const phase = (match.phase ?? "").toLowerCase();
    if (phase.includes("mata") || phase.includes("knockout") || phase.includes("elim")) continue;
    if (match.groupId) scheduledGroupMatches += 1;

    if (match.status !== "finished") continue;
    if (match.homeScore == null || match.awayScore == null) continue;

    const groupId = match.groupId ?? "_sem_grupo";
    if (!byGroup.has(groupId)) {
      byGroup.set(groupId, new Map());
    }
    const table = byGroup.get(groupId)!;
    finishedCount += 1;

    const home = clubName(match, "home");
    const away = clubName(match, "away");
    if (!home || !away) continue;

    const upsert = (name: string) => {
      const key = name.toLowerCase();
      const row = table.get(key) ?? {
        clubKey: key,
        clubName: name,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDifference: 0,
        points: 0,
      };
      return row;
    };

    const homeRow = upsert(home);
    const awayRow = upsert(away);
    homeRow.played += 1;
    awayRow.played += 1;
    homeRow.goalsFor += match.homeScore;
    homeRow.goalsAgainst += match.awayScore;
    awayRow.goalsFor += match.awayScore;
    awayRow.goalsAgainst += match.homeScore;

    if (match.homeScore > match.awayScore) {
      homeRow.wins += 1;
      awayRow.losses += 1;
      homeRow.points += 3;
    } else if (match.homeScore < match.awayScore) {
      awayRow.wins += 1;
      homeRow.losses += 1;
      awayRow.points += 3;
    } else {
      homeRow.draws += 1;
      awayRow.draws += 1;
      homeRow.points += 1;
      awayRow.points += 1;
    }

    table.set(homeRow.clubKey, homeRow);
    table.set(awayRow.clubKey, awayRow);
  }

  const groupMeta = new Map(groups.map((g) => [g.id, g.name]));
  return [...byGroup.entries()]
    .filter(([, rows]) => rows.size > 0)
    .map(([groupId, rows]) => {
      const sorted = [...rows.values()]
        .map((row) => ({
          ...row,
          goalDifference: row.goalsFor - row.goalsAgainst,
        }))
        .sort((a, b) =>
          b.points - a.points ||
          b.goalDifference - a.goalDifference ||
          b.goalsFor - a.goalsFor ||
          a.clubName.localeCompare(b.clubName, "pt-BR"),
        );
      const groupFixtures = fixtures.filter((f) => (f.groupId ?? "_sem_grupo") === groupId);
      const groupFinished = groupFixtures.filter(
        (f) => f.status === "finished" && f.homeScore != null && f.awayScore != null,
      ).length;
      const provisional = groupFixtures.length > 0 && groupFinished < groupFixtures.length;
      return {
        groupId,
        groupName: groupMeta.get(groupId) ?? (groupId === "_sem_grupo" ? "Geral" : groupId),
        rows: sorted,
        provisional,
        officialPublished: !provisional && groupFinished > 0,
      };
    });
}
import { replayRisk } from "./match-transmission";
import { blocksLive, coverageWindow, type CoverageWindow } from "../../../api/src/federation/coverage-window";
import type { CalendarMatch } from "@/components/dashboard/futebol/CompetitionCalendar";

const brazilDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
const brazilTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
});

export function kickoffLabels(m: Pick<CalendarMatch, "kickoffAt" | "dateLabel" | "timeLabel">) {
  const ms = Date.parse(m.kickoffAt ?? "");
  return Number.isFinite(ms)
    ? { date: brazilDate.format(ms), time: brazilTime.format(ms) }
    : { date: m.dateLabel, time: m.timeLabel };
}

export function fixtureLabel(m: CalendarMatch) {
  const { date, time } = kickoffLabels(m);
  return [
    m.matchNumber && "#" + m.matchNumber,
    date?.split("-").reverse().join("/") ?? "Sem data",
    time || "Sem horário",
    (m.homeLabel || m.homeClub?.name || "Mandante") + " × " + (m.awayLabel || m.awayClub?.name || "Visitante"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export const COPINHA_PRESET = {
  labels: [
    "Milton",
    "Bernard",
    "Tarley",
    "Leandro",
    "Sampaio",
    "Juninho",
    "Cleber",
    "Caue",
    "Marcio",
    "Matheus",
    "Paulinho",
    "Caique",
    "Adauton",
    "Felipe",
    "Digão",
    "DVD",
  ],
  groups: 32,
  rounds: 3,
  step: 2,
  gamesPerGroupRound: 2,
};

export type Group = { id: string; name: string; sourceKey?: string };
export type Evaluator = { label: string; userId: string; cells: string[] };
export type PlanRow = {
  match: CalendarMatch;
  label: string;
  userId: string;
  round?: number;
  replaceId?: string;
  replay: boolean;
  problem?: string;
};
export type Exception = { userId?: string; replay?: boolean; round?: number };

export function groupCodes(groups: Group[], official: boolean) {
  return new Map(
    groups.map((group, index) => [
      group.id,
      official ? Number(/^grupo-(\d+)$/.exec(group.sourceKey ?? "")?.[1]) : index + 1,
    ]),
  );
}

export function rotate(labels: string[], groups: number, rounds: number, step: number): Evaluator[] {
  return labels.map((label, index) => ({
    label,
    userId: "",
    cells: Array.from({ length: rounds }, (_, round) =>
      Array.from({ length: groups }, (_, i) => i)
        .filter((i) => Math.floor((i * labels.length) / groups) === index)
        .map((i) => String(((((i + step * round) % groups) + groups) % groups) + 1).padStart(2, "0"))
        .join(", "),
    ),
  }));
}

export function planRotation(
  matches: CalendarMatch[],
  codes: Map<string, number>,
  team: Evaluator[],
  rounds: number,
  exceptions: Record<string, Exception>,
  official: boolean,
) {
  const issues: string[] = [];
  const owners = new Map<string, Evaluator[]>();
  const assigned = new Set<string>();
  const groupCount = official ? COPINHA_PRESET.groups : Math.max(codes.size, 1);
  for (const person of team) {
    if (!person.label.trim()) issues.push("Preencha o nome de cada avaliador");
    if (!person.userId) issues.push(`${person.label} sem conta vinculada`);
    else if (assigned.has(person.userId)) issues.push(`Conta repetida em ${person.label}`);
    assigned.add(person.userId);
    person.cells.forEach((cell, i) => {
      for (const code of cell
        .trim()
        .split(/[,\s]+/)
        .filter(Boolean)) {
        if (!/^\d+$/.test(code) || +code < 1 || +code > groupCount) {
          issues.push(`Grupo inválido em ${person.label}, rodada ${i + 1}`);
          continue;
        }
        const key = i + 1 + "/" + Number(code);
        owners.set(key, [...(owners.get(key) ?? []), person]);
      }
    });
  }
  const counts = new Map<string, number>();
  const rows = matches.map((match): PlanRow => {
    const change = exceptions[match.id];
    const round = match.round ?? change?.round;
    const group = codes.get(match.groupId ?? "") ?? (!codes.size ? 1 : undefined);
    const key = round + "/" + group;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const people = owners.get(key) ?? [];
    const problem =
      !round || round > rounds
        ? "Confira a rodada"
        : !group
          ? "Grupo ausente"
          : people.length > 1
            ? "Grupo duplicado"
            : !people.length && !change?.userId
              ? "Grupo sem avaliador"
              : undefined;
    return {
      match,
      round,
      label: people.map((p) => p.label).join(", ") || "Sem escala",
      userId: change?.userId || people[0]?.userId || "",
      replay: change?.replay ?? false,
      problem,
    };
  });
  if (official) {
    for (let round = 1; round <= COPINHA_PRESET.rounds; round++) {
      for (let group = 1; group <= groupCount; group++) {
        if (counts.get(round + "/" + group) !== COPINHA_PRESET.gamesPerGroupRound) {
          issues.push(`Confira a tabela oficial do grupo ${group}, rodada ${round}`);
        }
      }
    }
  }
  return { rows, issues };
}

export const windowLabels = {
  direct: "Conflito direto",
  overlap: "Sobreposição provável",
  attention: "Atenção",
  consecutive: "Cobertura consecutiva",
  conflict: "Conflito de agenda",
};

export function conflicts(rows: PlanRow[], copinha: boolean) {
  const live = rows
    .filter((r) => !r.replay && r.match.kickoffAt && r.userId)
    .sort((a, b) => Date.parse(a.match.kickoffAt!) - Date.parse(b.match.kickoffAt!));
  const pairs: [PlanRow, PlanRow, CoverageWindow][] = [];
  const suggested = new Set<string>();
  const additional = new Set<string>();
  const recommendations = new Map<string, string[]>();
  const byMatch = new Map<string, Set<CoverageWindow>>();
  for (let i = 0; i < live.length; i++) {
    const next = live[i];
    for (let j = i - 1; j >= 0; j--) {
      const prior = live[j];
      const kind = coverageWindow(Date.parse(next.match.kickoffAt!) - Date.parse(prior.match.kickoffAt!), copinha);
      if (kind === "consecutive") break;
      if (next.userId !== prior.userId || next.match.id === prior.match.id) continue;
      pairs.push([prior, next, kind]);
      for (const row of [prior, next]) {
        const key = row.userId + "/" + row.match.id;
        const kinds = byMatch.get(key) ?? new Set<CoverageWindow>();
        kinds.add(kind);
        byMatch.set(key, kinds);
      }
      if (!blocksLive(kind)) continue;
      if (!copinha) {
        if (!suggested.has(prior.match.id)) suggested.add(next.match.id);
        continue;
      }
      const first = replayRisk(prior.match);
      const second = replayRisk(next.match);
      const [keep, defer] = second > first ? [next, prior] : [prior, next];
      const needsHelp = Math.min(first, second) >= 3;
      const name = (r: PlanRow) => (r.match.matchNumber ? "#" + r.match.matchNumber : fixtureLabel(r.match));
      const note = needsHelp
        ? name(prior) + " e " + name(next) + " · dividir entre avaliadores ou reatribuir"
        : name(keep) +
          " ao vivo · " +
          name(defer) +
          " em reprise" +
          (Math.min(first, second) === 2 ? " com prazo limitado" : "");
      for (const r of [prior, next]) {
        if (needsHelp) additional.add(r.match.id);
        recommendations.set(r.match.id, [...(recommendations.get(r.match.id) ?? []), note]);
      }
      if (!needsHelp && !suggested.has(keep.match.id)) suggested.add(defer.match.id);
    }
  }
  // A planned replay is not a live conflict, but it can still leave a match uncovered.
  if (copinha) {
    for (const row of rows) {
      if (!row.replay || replayRisk(row.match) < 2 || !row.match.kickoffAt || !row.userId) continue;
      const blocked = live.filter(
        (s) =>
          s.userId === row.userId &&
          s.match.id !== row.match.id &&
          blocksLive(coverageWindow(Date.parse(s.match.kickoffAt!) - Date.parse(row.match.kickoffAt!), true)),
      );
      if (!blocked.length) continue;
      const other = blocked.map((s) => "#" + s.match.matchNumber).join(", ");
      const canSwap = blocked.every((s) => replayRisk(s.match) < replayRisk(row.match) && replayRisk(s.match) < 3);
      if (!canSwap && replayRisk(row.match) >= 3) additional.add(row.match.id);
      const note = canSwap
        ? "Priorizar este jogo ao vivo e revisar a reprise de " + other
        : replayRisk(row.match) >= 3
          ? "Concorre com " + other + " · designar outro avaliador ou reatribuir"
          : "Concorre com " + other + " · confirmar acesso antes de expirar ou reforçar a equipe";
      recommendations.set(row.match.id, [...(recommendations.get(row.match.id) ?? []), note]);
    }
  }
  return { pairs, byMatch, suggested, additional, recommendations };
}

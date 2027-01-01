import type { CalendarMatch } from "@/components/dashboard/futebol/CompetitionCalendar";

export function fixtureLabel(m: CalendarMatch) {
  return [
    m.matchNumber && "#" + m.matchNumber,
    m.dateLabel?.split("-").reverse().join("/") ?? "Sem data",
    m.timeLabel || "Sem horário",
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

// Mesma janela operacional de scheduleConflict na API. Não estima a duração da partida.
export function conflicts(rows: PlanRow[]) {
  const live = rows
    .filter((r) => !r.replay && r.match.kickoffAt && r.userId)
    .sort((a, b) => Date.parse(a.match.kickoffAt!) - Date.parse(b.match.kickoffAt!));
  const pairs: [PlanRow, PlanRow][] = [];
  const suggested = new Set<string>();
  const byMatch = new Map<string, string[]>();
  for (let i = 0; i < live.length; i++) {
    const next = live[i];
    for (let j = i - 1; j >= 0; j--) {
      const prior = live[j];
      if (Date.parse(next.match.kickoffAt!) - Date.parse(prior.match.kickoffAt!) >= 10800000) break;
      if (next.userId !== prior.userId || next.match.id === prior.match.id) continue;
      pairs.push([prior, next]);
      for (const [a, b] of [
        [prior, next],
        [next, prior],
      ]) {
        const key = a.userId + "/" + a.match.id;
        byMatch.set(key, [
          ...(byMatch.get(key) ?? []),
          b.match.matchNumber ? "#" + b.match.matchNumber : (b.match.timeLabel ?? "outro jogo"),
        ]);
      }
      if (!suggested.has(prior.match.id)) suggested.add(next.match.id);
    }
  }
  return { pairs, byMatch, suggested };
}

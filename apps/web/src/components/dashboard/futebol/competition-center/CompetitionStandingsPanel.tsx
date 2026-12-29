"use client";

import { computeGroupStandings } from "@/lib/competition-center-standings";
import type { CalendarMatch } from "../CompetitionCalendar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Props = {
  fixtures: CalendarMatch[];
  groups: Array<{ id: string; name: string }>;
};

export function CompetitionStandingsPanel({ fixtures, groups }: Props) {
  const standings = computeGroupStandings(fixtures, groups);
  const knockout = fixtures.filter((f) => {
    const p = (f.phase ?? "").toLowerCase();
    return p.includes("mata") || p.includes("knockout") || p.includes("elim");
  });

  if (!standings.length && !knockout.length) {
    return <p className="text-sm text-muted-foreground">Classificação disponível após jogos com placar oficial.</p>;
  }

  return (
    <div className="space-y-6">
      {standings.map((group) => (
        <section key={group.groupId} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">{group.groupName}</h3>
            <span className="text-xs text-muted-foreground">
              {group.officialPublished
                ? "Com base em jogos encerrados"
                : "Cálculo provisório — faltam jogos da fase de grupos"}
            </span>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border/60">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">#</TableHead>
                  <TableHead>Clube</TableHead>
                  <TableHead className="text-right">Pts</TableHead>
                  <TableHead className="text-right">J</TableHead>
                  <TableHead className="text-right">V</TableHead>
                  <TableHead className="text-right">E</TableHead>
                  <TableHead className="text-right">D</TableHead>
                  <TableHead className="text-right">GP</TableHead>
                  <TableHead className="text-right">GC</TableHead>
                  <TableHead className="text-right">SG</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {group.rows.map((row, index) => (
                  <TableRow key={row.clubKey}>
                    <TableCell>{index + 1}</TableCell>
                    <TableCell className="font-medium">{row.clubName}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.points}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.played}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.wins}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.draws}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.losses}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.goalsFor}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.goalsAgainst}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.goalDifference}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ))}
      {knockout.length > 0 ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Mata-mata</h3>
          <ul className="space-y-2 text-sm">
            {knockout.map((m) => (
              <li key={m.id} className="rounded-lg border border-border/60 px-3 py-2">
                {m.homeLabel} × {m.awayLabel}
                {m.homeScore != null && m.awayScore != null ? ` · ${m.homeScore}×${m.awayScore}` : ""}
                <span className="text-muted-foreground"> · {m.dateLabel ?? "Data a definir"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="text-xs text-muted-foreground">Chave eliminatória aparecerá quando a competição publicar confrontos oficiais.</p>
      )}
    </div>
  );
}
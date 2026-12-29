"use client";

import Link from "next/link";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { computeOverviewMetrics } from "@/lib/competition-center-metrics";
import type { CalendarMatch } from "../CompetitionCalendar";

type SummaryRow = {
  fixtureId: string;
  home: string;
  away: string;
  bands: Record<string, number>;
};

type Props = {
  competitionId: string;
  tenantId: string;
  fixtures: CalendarMatch[];
  summary: SummaryRow[];
  onFilterTab?: (tab: string, patch?: Record<string, string>) => void;
};

export function CompetitionOverviewPanel({ competitionId, tenantId, fixtures, summary, onFilterTab }: Props) {
  const metrics = computeOverviewMetrics(fixtures);
  let above7 = 0;
  let evaluatedAthletes = 0;
  for (const row of summary) {
    above7 += row.bands.above_7 ?? 0;
    evaluatedAthletes +=
      (row.bands.above_7 ?? 0) + (row.bands.from_5_to_7 ?? 0) + (row.bands.below_5 ?? 0);
  }

  const cards: Array<{ label: string; value: string | number; href?: string; onClick?: () => void }> = [
    { label: "Jogos hoje", value: metrics.today, onClick: () => onFilterTab?.("jogos", { date: "today" }) },
    { label: "Em andamento (janela)", value: metrics.liveCandidate, onClick: () => onFilterTab?.("jogos") },
    { label: "Próximos", value: metrics.upcoming, onClick: () => onFilterTab?.("jogos", { state: "next" }) },
    { label: "Sem avaliador", value: metrics.unassigned, onClick: () => onFilterTab?.("jogos", { state: "free" }) },
    { label: "Avaliações pendentes", value: metrics.evaluationsPending, onClick: () => onFilterTab?.("avaliadores") },
    { label: "Avaliações concluídas", value: metrics.evaluationsCompleted, onClick: () => onFilterTab?.("avaliadores") },
    { label: "Cobertura", value: `${metrics.coveragePct}%`, onClick: () => onFilterTab?.("cobertura") },
    {
      label: "Atletas avaliados",
      value: evaluatedAthletes,
      href: `/dashboard/futebol/captacao/competicoes/ranking?tenantId=${tenantId}&competition=${competitionId}`,
    },
    { label: "Nota acima de 7", value: above7, href: `/dashboard/futebol/captacao/competicoes/ranking?tenantId=${tenantId}&competition=${competitionId}&band=above_7` },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) =>
          card.href ? (
            <Link key={card.label} href={card.href} className="block text-left">
              <KpiCard label={card.label} value={card.value} />
            </Link>
          ) : (
            <button key={card.label} type="button" className="text-left" onClick={card.onClick}>
              <KpiCard label={card.label} value={card.value} />
            </button>
          ),
        )}
      </div>
      {metrics.latestResults.length > 0 ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Últimos resultados</h3>
          <ul className="space-y-2">
            {metrics.latestResults.map((m) => (
              <li key={m.id}>
                <Link
                  className="block rounded-lg border border-border/60 px-3 py-2 text-sm hover:bg-muted/20"
                  href={`/dashboard/futebol/captacao/competicoes/jogos/${m.id}`}
                >
                  {m.homeLabel} {m.homeScore} × {m.awayScore} {m.awayLabel}
                  <span className="text-muted-foreground"> · {m.dateLabel}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
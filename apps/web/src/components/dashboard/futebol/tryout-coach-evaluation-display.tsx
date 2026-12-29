"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDateDayMonYear } from "@/lib/format-date";
import {
  type TryoutWeeklyEvaluationRow,
  labelTryoutCoachOutcome,
} from "@/lib/tryout-workflow-types";
import { CoachTeamReportStarRating } from "@/components/dashboard/futebol/treinadores/CoachTeamReportStarRating";
import {
  formatScoutingRating,
  labelForRecommendation,
  type ScoutingProspect,
} from "@/lib/captacao-types";

const COACH_DIMENSIONS: { key: keyof Pick<
  TryoutWeeklyEvaluationRow,
  "technicalRating" | "physicalRating" | "tacticalRating" | "cognitiveRating"
>; label: string }[] = [
  { key: "technicalRating", label: "Técnica" },
  { key: "physicalRating", label: "Física" },
  { key: "tacticalRating", label: "Tática" },
  { key: "cognitiveRating", label: "Cognitiva" },
];

export function isTryoutCoachScoreMissing(value: number | null | undefined): boolean {
  return value == null || Number.isNaN(value);
}

export function formatTryoutCoachScoreFraction(value: number | null | undefined): string {
  if (isTryoutCoachScoreMissing(value)) return "Não informado";
  const n = Number(value);
  if (Number.isInteger(n)) return `${n}/5`;
  return `${n.toFixed(1).replace(/\.0$/, "")}/5`;
}

export function sortWeeklyEvaluationsNewestFirst(
  rows: TryoutWeeklyEvaluationRow[] | null | undefined,
): TryoutWeeklyEvaluationRow[] {
  if (!rows?.length) return [];
  return [...rows].sort((a, b) => {
    if (b.cycleNumber !== a.cycleNumber) return b.cycleNumber - a.cycleNumber;
    return new Date(b.evaluatedAt).getTime() - new Date(a.evaluatedAt).getTime();
  });
}

export function TryoutCoachDimensionScoreRow({
  label,
  value,
}: {
  label: string;
  value: number | null | undefined;
}) {
  const missing = isTryoutCoachScoreMissing(value);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="min-w-[5.5rem] font-medium text-foreground/90">{label}</span>
      {missing ? (
        <span className="text-muted-foreground">Não informado</span>
      ) : (
        <>
          <CoachTeamReportStarRating value={value} size="sm" readOnly />
          <span className="tabular-nums text-muted-foreground">{formatTryoutCoachScoreFraction(value)}</span>
        </>
      )}
    </div>
  );
}

export function TryoutCoachEvaluationCard({
  evaluation,
  defaultOpen = true,
  expandable = false,
}: {
  evaluation: TryoutWeeklyEvaluationRow;
  defaultOpen?: boolean;
  expandable?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const title = `Semana ${evaluation.cycleNumber} — ${labelTryoutCoachOutcome(evaluation.outcome)}`;
  const meta = [
    `Semana de avaliação: ${evaluation.cycleNumber}`,
    evaluation.staffName?.trim() ? `Treinador: ${evaluation.staffName}` : null,
    evaluation.evaluatedAt
      ? `Data: ${formatDateDayMonYear(new Date(evaluation.evaluatedAt))}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const body = (
    <div className="space-y-3 pt-2">
      {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
      <div className="space-y-2 rounded-md border border-border/50 bg-zinc-950/30 p-3">
        {COACH_DIMENSIONS.map(({ key, label }) => (
          <TryoutCoachDimensionScoreRow key={key} label={label} value={evaluation[key]} />
        ))}
      </div>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Observação
        </p>
        <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/95">
          {evaluation.descriptiveObservation?.trim()
            ? evaluation.descriptiveObservation
            : "Não informado"}
        </p>
      </div>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Recomendação final
        </p>
        <p className="mt-1 text-sm font-medium text-foreground">
          {labelTryoutCoachOutcome(evaluation.outcome)}
        </p>
        {evaluation.justification?.trim() ? (
          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
            {evaluation.justification}
          </p>
        ) : null}
      </div>
    </div>
  );

  if (!expandable) {
    return (
      <div className="rounded-lg border border-border/60 bg-card/40 p-3">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {body}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border/60 bg-card/40 p-1">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm font-medium hover:bg-muted/20"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span>{title}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open ? <div className="px-2 pb-2">{body}</div> : null}
    </div>
  );
}

export function TryoutCoachEvaluationsHistory({
  evaluations,
  className,
}: {
  evaluations: TryoutWeeklyEvaluationRow[] | null | undefined;
  className?: string;
}) {
  const sorted = sortWeeklyEvaluationsNewestFirst(evaluations);
  if (!sorted.length) {
    return <p className="text-sm text-muted-foreground">Nenhuma avaliação do treinador registrada.</p>;
  }
  const [latest, ...previous] = sorted;
  return (
    <div className={cn("space-y-3", className)}>
      <TryoutCoachEvaluationCard evaluation={latest} />
      {previous.length > 0 ? (
        <details className="rounded-lg border border-border/50 bg-zinc-950/20 p-3">
          <summary className="cursor-pointer text-sm font-medium text-foreground/90">
            Semanas anteriores ({previous.length})
          </summary>
          <div className="mt-3 space-y-3">
            {previous.map((ev) => (
              <TryoutCoachEvaluationCard key={ev.id} evaluation={ev} />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

const SCOUTING_DIMENSIONS: { key: keyof Pick<
  ScoutingProspect,
  "overallRating" | "technicalRating" | "tacticalRating" | "physicalRating" | "cognitiveRating"
>; label: string }[] = [
  { key: "overallRating", label: "Geral" },
  { key: "technicalRating", label: "Técnica" },
  { key: "tacticalRating", label: "Tática" },
  { key: "physicalRating", label: "Física" },
  { key: "cognitiveRating", label: "Cognitiva" },
];

export function TryoutScoutingEvaluationSection({ prospect }: { prospect: ScoutingProspect }) {
  return (
    <div className="space-y-3">
      {prospect.scout?.name ? (
        <p className="text-xs text-muted-foreground">Captador: {prospect.scout.name}</p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {SCOUTING_DIMENSIONS.map(({ key, label }) => (
          <div
            key={key}
            className="flex items-center justify-between gap-2 rounded-md border border-border/50 bg-zinc-950/30 px-3 py-2 text-sm"
          >
            <span className="font-medium text-foreground/90">{label}</span>
            <span className="tabular-nums text-muted-foreground">
              {prospect[key] == null || Number.isNaN(prospect[key] as number)
                ? "Não informado"
                : formatScoutingRating(prospect[key] as number | null)}
            </span>
          </div>
        ))}
      </div>
      {prospect.recommendation ? (
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Recomendação
          </p>
          <p className="mt-1 text-sm">{labelForRecommendation(prospect.recommendation)}</p>
        </div>
      ) : null}
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Observação
        </p>
        <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/95">
          {prospect.descriptiveObservation?.trim() ||
            prospect.observationText?.trim() ||
            prospect.notes?.trim() ||
            "Não informado"}
        </p>
      </div>
      {prospect.strengths?.trim() ? (
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Pontos fortes
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/90">{prospect.strengths}</p>
        </div>
      ) : null}
    </div>
  );
}
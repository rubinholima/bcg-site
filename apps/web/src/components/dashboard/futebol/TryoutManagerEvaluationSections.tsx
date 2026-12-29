"use client";

import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ScoutingProspect } from "@/lib/captacao-types";
import {
  TryoutCoachEvaluationsHistory,
  TryoutScoutingEvaluationSection,
} from "./tryout-coach-evaluation-display";
import type { TryoutCoachEvaluationsLoadState } from "./useTryoutManagerCoachEvaluations";

type Props = {
  prospect: ScoutingProspect;
  coachState: TryoutCoachEvaluationsLoadState;
  onRetryCoachEvaluations: () => void;
  showScouting?: boolean;
  showCoach?: boolean;
  className?: string;
};

export function TryoutManagerEvaluationSections({
  prospect,
  coachState,
  onRetryCoachEvaluations,
  showScouting = true,
  showCoach = true,
  className,
}: Props) {
  return (
    <div className={className ?? "space-y-6"}>
      {showScouting ? (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-amber-200/90">
            Avaliação da Captação
          </h3>
          <TryoutScoutingEvaluationSection prospect={prospect} />
        </section>
      ) : null}
      {showCoach ? (
        <section className="space-y-2 border-t border-border/60 pt-6">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-sky-200/90">
            Avaliação do Treinador
          </h3>
          <CoachEvaluationsStatusPanel state={coachState} onRetry={onRetryCoachEvaluations} />
        </section>
      ) : null}
    </div>
  );
}

function CoachEvaluationsStatusPanel({
  state,
  onRetry,
}: {
  state: TryoutCoachEvaluationsLoadState;
  onRetry: () => void;
}) {
  if (state.status === "loading") {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-6 w-6 animate-spin" />
        Carregando avaliações do treinador…
      </div>
    );
  }
  if (state.status !== "ready") {
    return (
      <div className="space-y-3">
        {state.status === "blocked" && state.weeklyEvaluations.length > 0 ? (
          <TryoutCoachEvaluationsHistory evaluations={state.weeklyEvaluations} />
        ) : null}
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm" role="alert">
          <p className="font-medium text-destructive">
            {state.status === "forbidden" ? "Acesso negado" : state.status === "blocked" ? "Decisão bloqueada" : "Falha ao carregar"}
          </p>
          <p className="mt-1 text-muted-foreground">{state.message}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3 min-h-[44px]" onClick={onRetry}>
            <RotateCcw className="mr-2 h-4 w-4" />
            Tentar novamente
          </Button>
        </div>
      </div>
    );
  }
  return <TryoutCoachEvaluationsHistory evaluations={state.weeklyEvaluations} />;
}

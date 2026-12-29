"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ScoutingProspect } from "@/lib/captacao-types";
import { TryoutManagerEvaluationSections } from "./TryoutManagerEvaluationSections";
import { useTryoutManagerCoachEvaluations } from "./useTryoutManagerCoachEvaluations";

type Props = {
  prospect: ScoutingProspect;
  prospectId: string;
};

export function TryoutManagerEvaluationReview({ prospect, prospectId }: Props) {
  const tryoutPending = prospect.tryoutWorkflowStage === "aguardando_gerencia";
  const { state, reload } = useTryoutManagerCoachEvaluations(prospectId, tryoutPending);

  if (!tryoutPending) return null;

  return (
    <Card className="border-violet-500/30 bg-violet-500/[0.03]">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Avaliações para decisão do gerente</CardTitle>
      </CardHeader>
      <CardContent>
        <TryoutManagerEvaluationSections
          prospect={prospect}
          coachState={state}
          onRetryCoachEvaluations={() => void reload()}
        />
      </CardContent>
    </Card>
  );
}
"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import type { ScoutingProspect } from "@/lib/captacao-types";
import type { TryoutDossier } from "@/lib/tryout-workflow-types";
import {
  TryoutCoachEvaluationsHistory,
  TryoutScoutingEvaluationSection,
} from "./tryout-coach-evaluation-display";

type Props = {
  prospect: ScoutingProspect;
  prospectId: string;
};

export function TryoutManagerEvaluationReview({ prospect, prospectId }: Props) {
  const [loading, setLoading] = useState(true);
  const [weeklyEvaluations, setWeeklyEvaluations] = useState<
    TryoutDossier["weeklyEvaluations"] | null
  >(null);

  const load = useCallback(async () => {
    if (!prospectId) return;
    setLoading(true);
    try {
      const { data } = await api.get<TryoutDossier>(`/tryout-workflow/prospects/${prospectId}/dossier`);
      setWeeklyEvaluations(data.weeklyEvaluations ?? []);
    } catch {
      setWeeklyEvaluations(null);
    } finally {
      setLoading(false);
    }
  }, [prospectId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (prospect.tryoutWorkflowStage !== "aguardando_gerencia") return null;

  return (
    <Card className="border-violet-500/30 bg-violet-500/[0.03]">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Avaliações para decisão do gerente</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-amber-200/90">
            Avaliação da Captação
          </h3>
          <TryoutScoutingEvaluationSection prospect={prospect} />
        </section>
        <section className="space-y-2 border-t border-border/60 pt-6">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-sky-200/90">
            Avaliação do Treinador
          </h3>
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <TryoutCoachEvaluationsHistory evaluations={weeklyEvaluations} />
          )}
        </section>
      </CardContent>
    </Card>
  );
}
"use client";

import { Button } from "@/components/ui/button";
import { CaptacaoManagerDecisionPanel } from "./CaptacaoManagerDecisionPanel";
import { useTryoutProspect } from "./useTryoutProspect";

type Props = {
  prospectId: string;
  tenantId: string;
  onUpdated: () => void;
};

export function TryoutManagerEvaluationReview({ prospectId, tenantId, onUpdated }: Props) {
  const { data: prospect, loading, reload } = useTryoutProspect(prospectId, tenantId);
  if (loading) return <p role="status">Carregando ficha do atleta…</p>;
  if (!prospect || prospect.tryoutWorkflowStage !== "aguardando_gerencia") {
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p>{prospect ? "O atleta não está mais aguardando decisão." : "Não foi possível carregar a ficha do atleta."}</p>
        <Button type="button" variant="outline" onClick={reload}>Tentar novamente</Button>
      </div>
    );
  }
  return (
    <CaptacaoManagerDecisionPanel
      key={prospect.id}
      prospect={prospect}
      onUpdated={onUpdated}
      onReload={reload}
    />
  );
}

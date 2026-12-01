"use client";

import { useParams } from "next/navigation";
import { TreinadoresShell } from "@/components/dashboard/futebol/treinadores/TreinadoresShell";
import { CoachTryoutEvaluationDetail } from "@/components/dashboard/futebol/treinadores/CoachTryoutEvaluationDetail";

export default function CoachTryoutEvaluationPage() {
  const params = useParams<{ prospectId: string }>();
  const prospectId = params?.prospectId ?? "";
  return (
    <TreinadoresShell title="Avaliação de Tryout" showFilters={false}>
      {prospectId ? <CoachTryoutEvaluationDetail prospectId={prospectId} /> : null}
    </TreinadoresShell>
  );
}

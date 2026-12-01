"use client";

import { Suspense } from "react";
import { TreinadoresShell } from "@/components/dashboard/futebol/treinadores/TreinadoresShell";
import { CoachTryoutEvaluationList } from "@/components/dashboard/futebol/treinadores/CoachTryoutEvaluationList";

export default function CoachTryoutEvaluationsPage() {
  return (
    <TreinadoresShell title="Avaliações de Tryouts" showFilters={false}>
      <Suspense fallback={null}>
        <CoachTryoutEvaluationList />
      </Suspense>
    </TreinadoresShell>
  );
}

"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { CompetitionCommandCenter } from "@/components/dashboard/futebol/competition-center/CompetitionCommandCenter";

function CompetitionWorkspacePageInner() {
  const params = useParams<{ competitionId: string }>();
  const search = useSearchParams();
  const tenantId = search.get("tenantId") ?? "";

  if (!tenantId) {
    return <p className="p-6 text-sm text-muted-foreground">Selecione o clube no diretório de competições.</p>;
  }

  return <CompetitionCommandCenter competitionId={params.competitionId} tenantId={tenantId} />;
}

export default function CompetitionWorkspacePage() {
  return (
    <Suspense>
      <CompetitionWorkspacePageInner />
    </Suspense>
  );
}
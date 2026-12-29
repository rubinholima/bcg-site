"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { MatchEvaluationBoard } from "@/components/dashboard/futebol/MatchEvaluationBoard";

export default function MatchEvaluationPage() {
  const params = useParams<{ fixtureId: string }>();
  return (
    <Suspense>
      <MatchEvaluationBoard fixtureId={params.fixtureId} />
    </Suspense>
  );
}

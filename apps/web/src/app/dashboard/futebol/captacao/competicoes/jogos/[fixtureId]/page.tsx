"use client";

import { useParams } from "next/navigation";
import { MatchEvaluationBoard } from "@/components/dashboard/futebol/MatchEvaluationBoard";

export default function MatchEvaluationPage() {
  const params = useParams<{ fixtureId: string }>();
  return <MatchEvaluationBoard fixtureId={params.fixtureId} />;
}

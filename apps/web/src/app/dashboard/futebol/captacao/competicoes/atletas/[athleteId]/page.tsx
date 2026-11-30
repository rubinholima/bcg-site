"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { AthleteScoutingProfile } from "@/components/dashboard/futebol/AthleteScoutingProfile";

export default function ExternalAthletePage() {
  const params = useParams<{ athleteId: string }>();
  return <Suspense><AthleteScoutingProfile athleteId={params.athleteId} /></Suspense>;
}

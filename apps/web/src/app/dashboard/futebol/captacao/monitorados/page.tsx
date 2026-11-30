"use client";

import { Suspense } from "react";
import { TalentMonitorBoard } from "@/components/dashboard/futebol/TalentMonitorBoard";

export default function MonitoredAthletesPage() {
  return <Suspense><TalentMonitorBoard /></Suspense>;
}

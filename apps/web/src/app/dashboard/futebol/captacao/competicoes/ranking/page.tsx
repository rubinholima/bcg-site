"use client";

import { Suspense } from "react";
import { TalentRankingBoard } from "@/components/dashboard/futebol/TalentRankingBoard";

export default function TalentRankingPage() {
  return <Suspense><TalentRankingBoard /></Suspense>;
}

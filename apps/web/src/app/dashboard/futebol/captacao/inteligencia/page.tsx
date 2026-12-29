"use client";

import { Suspense } from "react";
import { ExecutiveIntelligenceCenter } from "@/components/dashboard/futebol/executive-intelligence/ExecutiveIntelligenceCenter";

export default function ExecutiveIntelligencePage() {
  return (
    <Suspense>
      <ExecutiveIntelligenceCenter />
    </Suspense>
  );
}
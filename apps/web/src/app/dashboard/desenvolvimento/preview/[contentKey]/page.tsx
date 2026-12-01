"use client";

import { use } from "react";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { DesenvolvimentoCoursePlayer } from "@/components/dashboard/desenvolvimento/DesenvolvimentoCoursePlayer";

export default function DesenvolvimentoPreviewPage({
  params,
}: {
  params: Promise<{ contentKey: string }>;
}) {
  const { contentKey } = use(params);
  return (
    <Cup360PageShell className="max-w-none">
      <DesenvolvimentoCoursePlayer previewKey={contentKey} />
    </Cup360PageShell>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { TryoutProspectWorkflowPanel } from "@/components/dashboard/futebol/TryoutProspectWorkflowPanel";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { COACH_TRYOUT_LIST_PATH } from "@/lib/tryout-notice";

type Assignment = {
  prospectId: string;
  tenantId: string;
  athleteName: string;
  statusLabel: string;
  week: number | null;
};

export function CoachTryoutEvaluationDetail({ prospectId }: { prospectId: string }) {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get<Assignment>(`/tryout-workflow/coach-inbox/${prospectId}`)
      .then(({ data }) => {
        if (!cancelled) {
          setAssignment(data);
          setDenied(false);
        }
      })
      .catch(() => {
        if (!cancelled) setDenied(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [prospectId, revision]);

  if (loading && !assignment) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Carregando avaliação…
      </p>
    );
  }

  if (denied || !assignment) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-foreground">Esta avaliação não está atribuída a você.</p>
        <Button type="button" variant="outline" className="min-h-11" asChild>
          <Link href={COACH_TRYOUT_LIST_PATH}>Ver avaliações</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-base font-medium text-foreground">{assignment.athleteName}</p>
          <p className="text-sm text-muted-foreground">
            Semana {assignment.week ?? 1} · {assignment.statusLabel}
          </p>
        </div>
        <Button type="button" variant="outline" className="min-h-11" asChild>
          <Link href={COACH_TRYOUT_LIST_PATH}>Ver avaliações</Link>
        </Button>
      </div>
      <TryoutProspectWorkflowPanel
        key={revision}
        prospectId={assignment.prospectId}
        tenantId={assignment.tenantId}
        mode="coach"
        onUpdated={() => setRevision((value) => value + 1)}
      />
    </div>
  );
}

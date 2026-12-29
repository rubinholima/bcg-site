"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import {
  type ScoutingProspect,
  labelForPriority,
  priorityBadgeClass,
} from "@/lib/captacao-types";
import { cn } from "@/lib/utils";
import { canDecideAsGerente } from "./CaptacaoManagerDecisionPanel";
import { TryoutManagerEvaluationReview } from "./TryoutManagerEvaluationReview";
import { useTryoutRequest } from "./useTryoutRequest";

export function CaptacaoGerenteQueue({ tenantId }: { tenantId: string }) {
  const { role } = useAuth();
  if (!canDecideAsGerente(role)) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Decisões de integração são exclusivas do gerente de futebol.
      </p>
    );
  }
  return <ManagerQueue key={tenantId} tenantId={tenantId} />;
}

function ManagerQueue({ tenantId }: { tenantId: string }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fetchRows = useCallback(async (signal: AbortSignal) => {
    const params = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    const { data } = await api.get<ScoutingProspect[]>(`/captacao/manager-queue${params}`, { signal });
    if (!Array.isArray(data) || data.some((row) =>
      !row?.id || !row.name?.trim() || !row.tenantId || (tenantId && row.tenantId !== tenantId) ||
      row.tryoutWorkflowStage !== "aguardando_gerencia"
    )) {
      throw new Error("Fila da gerência inválida.");
    }
    return data;
  }, [tenantId]);
  const { data: rows, loading, reload } = useTryoutRequest(fetchRows);

  if (loading) {
    return (
      <div className="flex justify-center py-10" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        <span className="sr-only">Carregando fila da gerência…</span>
      </div>
    );
  }
  if (!rows) {
    return (
      <div role="alert" className="space-y-2 py-6 text-center text-sm">
        <p>Não foi possível carregar a fila da gerência.</p>
        <Button type="button" variant="outline" onClick={reload}>Tentar novamente</Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-1 xl:grid-cols-2">
      {saved ? <p role="status" className="col-span-full text-sm">Decisão registrada.</p> : null}
      {rows.length === 0 ? (
        <p className="col-span-full py-6 text-center text-sm text-muted-foreground">
          Nenhum atleta aguardando decisão da gerência.
        </p>
      ) : null}
      {rows.map((row) => {
        const expanded = activeId === row.id;
        return (
          <div key={row.id} className="space-y-3 rounded-xl border border-border/60 p-4 md:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">{row.name}</p>
                <p className="text-sm text-muted-foreground">{row.position ?? "—"}</p>
                <span className={cn("mt-1 inline-block rounded border px-2 py-0.5 text-xs", priorityBadgeClass(row.priority))}>
                  {labelForPriority(row.priority)}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant={expanded ? "default" : "outline"}
                className="min-h-[44px]"
                aria-expanded={expanded}
                onClick={() => {
                  setSaved(false);
                  setActiveId(expanded ? null : row.id);
                }}
              >
                <ShieldCheck className="mr-1 h-4 w-4" />
                {expanded ? "Fechar" : "Decidir"}
              </Button>
            </div>
            {expanded ? (
              <>
                <TryoutManagerEvaluationReview
                  prospectId={row.id}
                  tenantId={row.tenantId}
                  onUpdated={() => {
                    setActiveId(null);
                    setSaved(true);
                    reload();
                  }}
                />
                <Button variant="link" size="sm" className="h-auto p-0" asChild>
                  <Link href={`/dashboard/futebol/captacao/prospects/${row.id}?tenantId=${row.tenantId}`}>
                    Abrir ficha completa
                  </Link>
                </Button>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

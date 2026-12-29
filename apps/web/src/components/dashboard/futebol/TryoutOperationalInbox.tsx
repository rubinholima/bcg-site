"use client";

import { useCallback, useEffect } from "react";
import { useTryoutRequest } from "./useTryoutRequest";
import Link from "next/link";
import { ClipboardList, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { COACH_TRYOUT_LIST_PATH } from "@/lib/tryout-notice";

type InboxItem = {
  prospectId: string;
  tenantId: string;
  athleteName: string;
  category: string | null;
  position: string | null;
  week: number | null;
  assignedAt: string | null;
  status?: string;
  statusLabel: string;
  coachName?: string | null;
  recommendation?: string | null;
  summary?: string | null;
  completedAt?: string | null;
  href: string;
};

type InboxResponse = {
  count: number;
  pendingAthleteCount?: number;
  items: InboxItem[];
  unresolved?: string | null;
  eligible?: boolean;
};

export function TryoutOperationalInbox({
  mode,
  tenantId,
}: {
  mode: "coach" | "manager";
  tenantId?: string;
}) {
  const fetchInbox = useCallback(async (signal: AbortSignal) => {
    const path = mode === "coach" ? "/tryout-workflow/coach-inbox" : "/tryout-workflow/manager-inbox";
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    const { data } = await api.get<InboxResponse>(`${path}${q}`, { signal });
    if (!Array.isArray(data?.items) || !Number.isInteger(data.count)) {
      throw new Error("Resposta inválida da caixa de entrada.");
    }
    if (mode === "manager" && (data.count !== data.items.length || data.items.some((item) =>
      !item?.prospectId || !item.tenantId || (tenantId && item.tenantId !== tenantId) ||
      !item.athleteName?.trim()
    ))) {
      throw new Error("Pendências incompatíveis com o clube selecionado.");
    }
    return data;
  }, [mode, tenantId]);
  const { data, loading, failed, reload } = useTryoutRequest(fetchInbox);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") reload();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  if (mode === "manager" && !loading && data && data.count === 0 && !data.unresolved && !failed) {
    return null;
  }

  const pending = data?.pendingAthleteCount ?? data?.count ?? 0;
  const title = mode === "coach" ? "Avaliações de Tryouts" : "Tryouts aguardando decisão";
  const summary =
    mode === "coach"
      ? pending === 0
        ? "Nenhum atleta aguardando avaliação."
        : `${pending} atleta${pending === 1 ? "" : "s"} aguardando avaliação`
      : `${pending} atleta${pending === 1 ? "" : "s"} aprovado${pending === 1 ? "" : "s"} aguarda${pending === 1 ? "" : "m"} sua decisão.`;
  const listHref = tenantId
    ? `${COACH_TRYOUT_LIST_PATH}?tenantId=${encodeURIComponent(tenantId)}`
    : COACH_TRYOUT_LIST_PATH;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="h-4 w-4 text-violet-400" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando tryouts…
          </p>
        ) : failed ? (
          <div role="alert" className="space-y-2 text-sm">
            <p>Não foi possível carregar as avaliações.</p>
            <Button type="button" variant="outline" onClick={reload}>Tentar novamente</Button>
          </div>
        ) : (
          <p className="text-sm text-foreground">{summary}</p>
        )}
        {data?.unresolved ? (
          <p className="text-sm text-amber-600 dark:text-amber-400">{data.unresolved}</p>
        ) : null}
        {mode === "coach" ? (
          <Button type="button" className="min-h-11" asChild>
            <Link href={listHref}>Ver avaliações</Link>
          </Button>
        ) : (
          <ul className="space-y-2">
            {(data?.items ?? []).map((item) => (
              <li key={item.prospectId} className="flex flex-col gap-2 rounded-lg border border-border/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-foreground">{item.athleteName}</p>
                  <p className="text-muted-foreground">{item.statusLabel}</p>
                </div>
                <Button type="button" className="min-h-11 shrink-0" asChild>
                  <Link href={`/dashboard/futebol/captacao/prospects/${encodeURIComponent(item.prospectId)}?tenantId=${encodeURIComponent(item.tenantId)}`}>
                    Revisar decisão
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

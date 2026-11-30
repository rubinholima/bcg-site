"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { formatDateDayMonYear } from "@/lib/format-date";
import { TryoutProspectWorkflowPanel } from "./TryoutProspectWorkflowPanel";

type InboxItem = {
  prospectId: string;
  tenantId: string;
  athleteName: string;
  category: string | null;
  position: string | null;
  week: number | null;
  assignedAt: string | null;
  statusLabel: string;
  coachName?: string | null;
  recommendation?: string | null;
  summary?: string | null;
  completedAt?: string | null;
  href: string;
};

type InboxResponse = {
  count: number;
  items: InboxItem[];
  unresolved?: string | null;
};

export function TryoutOperationalInbox({
  mode,
  tenantId,
}: {
  mode: "coach" | "manager";
  tenantId?: string;
}) {
  const [data, setData] = useState<InboxResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<InboxItem | null>(null);

  const path =
    mode === "coach" ? "/tryout-workflow/coach-inbox" : "/tryout-workflow/manager-inbox";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    api
      .get<InboxResponse>(`${path}${q}`)
      .then(({ data: body }) => {
        if (!cancelled) setData(body);
      })
      .catch(() => {
        if (!cancelled) setData({ count: 0, items: [] });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, tenantId, openId]);

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando tryouts…
        </CardContent>
      </Card>
    );
  }

  if (!data || (data.count === 0 && !data.unresolved)) return null;

  const title = mode === "coach" ? "Avaliações de Tryouts" : "Tryouts aguardando decisão";
  const summary =
    mode === "coach"
      ? `${data.count} atleta${data.count === 1 ? "" : "s"} aguardando sua avaliação.`
      : `${data.count} atleta${data.count === 1 ? "" : "s"} aprovado${data.count === 1 ? "" : "s"} aguarda${data.count === 1 ? "" : "m"} sua decisão.`;

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ClipboardList className="h-4 w-4 text-violet-400" />
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-foreground">{summary}</p>
          {data.unresolved ? (
            <p className="text-sm text-amber-600 dark:text-amber-400">{data.unresolved}</p>
          ) : null}
          <ul className="space-y-2">
            {data.items.map((item) => (
              <li
                key={item.prospectId}
                className="flex flex-col gap-2 rounded-lg border border-border/70 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-foreground">{item.athleteName}</p>
                  <p className="text-muted-foreground">
                    {[item.category, item.position].filter(Boolean).join(" · ") || "—"}
                    {item.week ? ` · Semana ${item.week}` : ""}
                    {item.assignedAt ? ` · ${formatDateDayMonYear(item.assignedAt)}` : ""}
                  </p>
                  <p className="text-muted-foreground">
                    {item.statusLabel}
                    {item.coachName ? ` · ${item.coachName}` : ""}
                    {item.recommendation ? ` · ${item.recommendation}` : ""}
                  </p>
                  {item.summary ? <p className="text-muted-foreground">{item.summary}</p> : null}
                </div>
                {mode === "coach" ? (
                  <Button type="button" className="min-h-11 shrink-0" onClick={() => setOpenId(item)}>
                    Finalizar avaliações
                  </Button>
                ) : (
                  <Button type="button" className="min-h-11 shrink-0" asChild>
                    <Link href={item.href}>Revisar decisão</Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Dialog open={!!openId} onOpenChange={(open) => !open && setOpenId(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {openId ? `Avaliação — ${openId.athleteName}` : "Avaliação"}
            </DialogTitle>
          </DialogHeader>
          {openId ? (
            <TryoutProspectWorkflowPanel
              prospectId={openId.prospectId}
              tenantId={openId.tenantId}
              mode="coach"
              onUpdated={() => setOpenId(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

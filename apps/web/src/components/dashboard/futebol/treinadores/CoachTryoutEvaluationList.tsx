"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { getPublicImageUrl } from "@/lib/media-url";
import { coachEvaluationPath } from "@/lib/tryout-notice";

type TaskStatus = "awaiting" | "in_progress" | "submitted" | "additional";

type CoachTask = {
  prospectId: string;
  athleteName: string;
  photoUrl?: string | null;
  category: string | null;
  position: string | null;
  week: number | null;
  assignedAt: string | null;
  status: TaskStatus;
  statusLabel: string;
};

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "awaiting", label: "Aguardando avaliação" },
  { value: "in_progress", label: "Em andamento" },
  { value: "submitted", label: "Concluídas" },
  { value: "additional", label: "Nova semana" },
];

function actionLabel(status: TaskStatus) {
  if (status === "submitted") return "Revisar";
  if (status === "in_progress" || status === "additional") return "Continuar";
  return "Iniciar";
}

export function CoachTryoutEvaluationList() {
  const searchParams = useSearchParams();
  const tenantId = searchParams.get("tenantId")?.trim() || "";
  const [status, setStatus] = useState("all");
  const [items, setItems] = useState<CoachTask[]>([]);
  const [unresolved, setUnresolved] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (tenantId) params.set("tenantId", tenantId);
    if (status !== "all") params.set("status", status);
    const query = params.toString();
    api
      .get<{ items: CoachTask[]; unresolved?: string | null }>(
        `/tryout-workflow/coach-inbox${query ? `?${query}` : ""}`,
      )
      .then(({ data }) => {
        if (cancelled) return;
        setItems(data.items ?? []);
        setUnresolved(data.unresolved ?? null);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status, tenantId]);

  const visible = useMemo(() => items, [items]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:max-w-xs">
        <label className="text-sm font-medium text-foreground" htmlFor="tryout-status">
          Situação
        </label>
        <NativeSelect
          id="tryout-status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          {FILTERS.map((filter) => (
            <option key={filter.value} value={filter.value}>
              {filter.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando avaliações…
        </p>
      ) : null}
      {failed ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          Não foi possível carregar as avaliações.
        </p>
      ) : null}
      {unresolved ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">{unresolved}</p>
      ) : null}
      {!loading && !failed && visible.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            Nenhum atleta aguardando avaliação.
          </CardContent>
        </Card>
      ) : null}
      <ul className="space-y-2">
        {visible.map((item) => (
          <li key={`${item.prospectId}-${item.week}`}>
            <Card>
              <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  {item.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={getPublicImageUrl(item.photoUrl)}
                      alt=""
                      className="h-12 w-12 rounded-full object-cover"
                    />
                  ) : (
                    <div className="h-12 w-12 shrink-0 rounded-full bg-muted" />
                  )}
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-foreground">{item.athleteName}</p>
                    <p className="text-muted-foreground">
                      {[item.category, item.position].filter(Boolean).join(" · ") || "Sem categoria"}
                    </p>
                    <p className="text-muted-foreground">
                      Semana {item.week ?? 1}
                      {item.assignedAt
                        ? ` · Atribuído em ${new Date(item.assignedAt).toLocaleDateString("pt-BR")}`
                        : ""}
                    </p>
                    <p className="text-foreground">{item.statusLabel}</p>
                  </div>
                </div>
                <Button type="button" className="min-h-11 shrink-0" asChild>
                  <Link href={coachEvaluationPath(item.prospectId)}>{actionLabel(item.status)}</Link>
                </Button>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

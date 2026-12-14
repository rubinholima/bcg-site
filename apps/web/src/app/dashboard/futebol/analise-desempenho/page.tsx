"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, ListVideo, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ClickableTableRow } from "@/components/ui/clickable-table-row";
import { AnaliseDesempenhoShell } from "@/components/dashboard/futebol/analise-desempenho/AnaliseDesempenhoShell";
import {
  ANALISE_DESEMPENHO_BASE,
  useAnaliseDesempenhoQuery,
} from "@/components/dashboard/futebol/analise-desempenho/AnaliseDesempenhoFilters";
import { api } from "@/lib/api";
import type { AnalysisSessionListItem } from "@/lib/performance-analysis-types";

const KIND_LABEL: Record<string, string> = {
  MATCH: "Jogo",
  TRAINING: "Treino",
  OPPONENT: "Adversário",
  OTHER: "Outro",
};

export default function AnaliseDesempenhoOverviewPage() {
  const { tenantId, category, qs } = useAnaliseDesempenhoQuery();
  const [sessions, setSessions] = useState<AnalysisSessionListItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!tenantId) {
      setSessions([]);
      return;
    }
    setLoading(true);
    const params = new URLSearchParams({ tenantId, limit: "20" });
    if (category) params.set("category", category);
    api
      .get<AnalysisSessionListItem[]>(`/performance-analysis/sessions?${params}`)
      .then(({ data }) => setSessions(Array.isArray(data) ? data : []))
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, [tenantId, category]);

  const totalEvents = sessions.reduce((acc, s) => acc + s.eventCount, 0);
  const suffix = qs ? `?${qs}` : "";

  return (
    <AnaliseDesempenhoShell title="Análise de desempenho">
      <div className="mt-4 flex flex-wrap gap-3">
        <Button asChild>
          <Link href={`${ANALISE_DESEMPENHO_BASE}/nova${suffix}`}>
            <Plus className="mr-2 h-4 w-4" />
            Nova análise
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href={`${ANALISE_DESEMPENHO_BASE}/sessoes${suffix}`}>
            <ListVideo className="mr-2 h-4 w-4" />
            Sessões
          </Link>
        </Button>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Sessões" value={String(sessions.length)} />
        <KpiCard label="Eventos marcados" value={String(totalEvents)} />
        <KpiCard
          label="Com vídeo"
          value={String(sessions.filter((s) => s.videoSourceCount > 0).length)}
        />
        <KpiCard label="Tipo jogo" value={String(sessions.filter((s) => s.kind === "MATCH").length)} />
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Análises recentes
        </h2>
        {loading ? (
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Título</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead className="text-right">Eventos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((s) => (
                <ClickableTableRow
                  key={s.id}
                  href={`${ANALISE_DESEMPENHO_BASE}/sessoes/${s.id}${suffix}`}
                >
                  <TableCell className="font-medium">{s.title}</TableCell>
                  <TableCell>{KIND_LABEL[s.kind] ?? s.kind}</TableCell>
                  <TableCell>{s.category ?? "—"}</TableCell>
                  <TableCell className="text-right">{s.eventCount}</TableCell>
                </ClickableTableRow>
              ))}
              {sessions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Nenhuma sessão neste clube.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        )}
      </div>
    </AnaliseDesempenhoShell>
  );
}

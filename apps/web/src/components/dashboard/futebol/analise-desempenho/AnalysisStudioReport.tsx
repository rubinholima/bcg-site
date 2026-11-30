"use client";

import { useEffect, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { api } from "@/lib/api";
import { chartRows, chartSvg, heatmapCounts, moveItem, spatialPoints, teamTotals, type ChartConfig } from "@/lib/analysis-studio-082";
import type { StudioEvent } from "@/lib/analysis-studio-completion";
import type { AnalysisTagDefinition, TeamMetrics } from "@/lib/performance-analysis-types";
import { AnalysisPitchHeatmap } from "./AnalysisPitchHeatmap";
import type { AnalysisPitchZoneKey } from "@/lib/analysis-pitch-zones";

type TemplateRow = { id: string; name: string };
type CollectionRow = { id: string; title: string; notes?: string | null; items: Array<{ id: string; clipId: string; sortOrder: number; clip?: { sourceEventId?: string | null } }> };

type Props = {
  tenantId: string;
  sessionId: string;
  tags: AnalysisTagDefinition[];
  events: StudioEvent[];
  metrics: TeamMetrics | null;
  onPlay: (eventId: string) => void;
  onPlayMany: (eventIds: string[]) => void;
  onChanged: () => void;
};

export function AnalysisStudioReport({ tenantId, sessionId, tags, events, metrics, onPlay, onPlayMany, onChanged }: Props) {
  const [charts, setCharts] = useState<ChartConfig[]>([
    { id: "acoes", title: "Ações", type: "bar" },
  ]);
  const [title, setTitle] = useState("Relatório");
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [shotTag, setShotTag] = useState("");
  const [crossTag, setCrossTag] = useState("");
  const [passTag, setPassTag] = useState("");
  const [message, setMessage] = useState("");
  const team = teamTotals(events);
  const zones = heatmapCounts(events);

  useEffect(() => {
    void api.get<TemplateRow[]>(`/performance-analysis/codeboard-templates?tenantId=${tenantId}`).then((res) => setTemplates(res.data ?? [])).catch(() => setTemplates([]));
    void api.get<CollectionRow[]>(`/performance-analysis/sessions/${sessionId}/collections`).then((res) => setCollections(res.data ?? [])).catch(() => setCollections([]));
  }, [tenantId, sessionId]);

  async function saveReport() {
    await api.post(`/performance-analysis/sessions/${sessionId}/studio-report`, {
      report: { title, charts, spatial: { shotTag, crossTag, passTag } },
    });
    setMessage("Relatório salvo na sessão.");
  }

  function addChart(type: ChartConfig["type"]) {
    setCharts((current) => [...current, { id: `${type}-${current.length + 1}`, title: "Novo gráfico", type }]);
  }

  function downloadSvg(chart: ChartConfig) {
    const svg = chartSvg(chartRows(events, chart));
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${chart.title}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const map = (tagId: string) => spatialPoints(events, tagId ? [tagId] : []);

  return (
    <div className="space-y-3">
      <p className="font-semibold uppercase text-muted-foreground">Time</p>
      <div className="grid grid-cols-3 gap-1">
        <KpiCard label="Ações" value={team.total} />
        <KpiCard label="Certas" value={team.correct} />
        <KpiCard label="Erradas" value={team.incorrect} />
        <KpiCard label="Sem resultado" value={team.unclassified} />
        <KpiCard label="Aproveitamento" value={team.successPct != null ? `${team.successPct}%` : "—"} />
        <KpiCard label="Passes" value={metrics ? `${metrics.passSuccess}/${metrics.passAttempts}` : "—"} />
        <KpiCard label="Finalizações" value={metrics?.shots ?? 0} />
        <KpiCard label="Gols" value={metrics?.goals ?? 0} />
      </div>
      <AnalysisPitchHeatmap title="Mapa manual das ações" counts={zones as Partial<Record<AnalysisPitchZoneKey, number>>} />

      <p className="font-semibold uppercase text-muted-foreground">Gráficos</p>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 text-foreground" />
      <div className="flex flex-wrap gap-1">
        {(["bar", "pie", "donut", "table", "time", "players"] as const).map((type) => (
          <Button key={type} type="button" size="sm" variant="outline" onClick={() => addChart(type)}>{type}</Button>
        ))}
        <Button type="button" size="sm" onClick={() => void saveReport()}>Salvar relatório</Button>
      </div>
      {charts.map((chart, index) => {
        const rows = chartRows(events, chart);
        return (
          <div key={chart.id} className="rounded border border-white/10 p-2">
            <Input value={chart.title} onChange={(e) => setCharts((current) => current.map((item) => item.id === chart.id ? { ...item, title: e.target.value } : item))} className="mb-1 h-8 text-foreground" />
            <select
              value={chart.tagId ?? ""}
              onChange={(e) => setCharts((current) => current.map((item) => item.id === chart.id ? { ...item, tagId: e.target.value } : item))}
              className="mb-1 h-8 w-full rounded bg-background text-foreground"
            >
              <option value="">Todas as tags</option>
              {tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.label}</option>)}
            </select>
            {chart.type === "table" ? (
              rows.map((row) => (
                <button key={row.name} type="button" className="block w-full text-left" onClick={() => onPlayMany(row.eventIds)}>{row.name}: {row.total}</button>
              ))
            ) : chart.type === "pie" || chart.type === "donut" ? (
              <div className="h-36">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={rows} dataKey="total" nameKey="name" innerRadius={chart.type === "donut" ? 28 : 0} onClick={(_, pieIndex) => onPlayMany(rows[pieIndex]?.eventIds ?? [])}>
                      {rows.map((row) => <Cell key={row.name} fill="#7c3aed" />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              rows.map((row) => (
                <button key={row.name} type="button" className="block w-full text-left" onClick={() => onPlayMany(row.eventIds)}>{row.name}: {row.total}</button>
              ))
            )}
            <div className="mt-1 flex gap-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => setCharts((current) => moveItem(current, index, Math.max(0, index - 1)))}>Subir</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => downloadSvg(chart)}>Imagem</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCharts((current) => current.filter((item) => item.id !== chart.id))}>Remover</Button>
            </div>
          </div>
        );
      })}

      <p className="font-semibold uppercase text-muted-foreground">Mapas manuais</p>
      <div className="grid grid-cols-3 gap-1">
        <select value={shotTag} onChange={(e) => setShotTag(e.target.value)} className="h-8 rounded bg-background text-foreground"><option value="">Finalização</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.label}</option>)}</select>
        <select value={crossTag} onChange={(e) => setCrossTag(e.target.value)} className="h-8 rounded bg-background text-foreground"><option value="">Cruzamento</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.label}</option>)}</select>
        <select value={passTag} onChange={(e) => setPassTag(e.target.value)} className="h-8 rounded bg-background text-foreground"><option value="">Passe</option>{tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.label}</option>)}</select>
      </div>
      {[
        ["Finalizações", map(shotTag)],
        ["Cruzamentos", map(crossTag)],
        ["Passes", map(passTag)],
      ].map(([name, points]) => (
        <div key={String(name)}>
          <p>{String(name)}: {Array.isArray(points) ? points.length : 0}</p>
          {Array.isArray(points) ? points.map((point) => (
            <button key={point.id} type="button" className="block text-left" onClick={() => onPlay(point.id)}>
              {point.x.toFixed(2)}, {point.y.toFixed(2)}{point.destX != null ? ` → ${point.destX.toFixed(2)}, ${point.destY?.toFixed(2)}` : ""}
            </button>
          )) : null}
        </div>
      ))}

      <p className="font-semibold uppercase text-muted-foreground">Modelos</p>
      {templates.map((template) => (
        <div key={template.id} className="flex flex-wrap gap-1">
          <span>{template.name}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void api.post(`/performance-analysis/codeboard-templates/${template.id}/apply`, {}).then(() => onChanged())}>Aplicar</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void api.post(`/performance-analysis/codeboard-templates/${template.id}/duplicate`, {})}>Duplicar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void api.post(`/performance-analysis/codeboard-templates/${template.id}/archive`, {})}>Arquivar</Button>
        </div>
      ))}

      <p className="font-semibold uppercase text-muted-foreground">Coleções</p>
      {collections.map((collection) => (
        <div key={collection.id}>
          <p>{collection.title} ({collection.items.length})</p>
          <Button type="button" size="sm" variant="outline" onClick={() => onPlayMany(collection.items.map((item) => item.clip?.sourceEventId).filter((id): id is string => Boolean(id)))}>Reproduzir</Button>
        </div>
      ))}
      {message ? <p className="text-amber-200">{message}</p> : null}
    </div>
  );
}

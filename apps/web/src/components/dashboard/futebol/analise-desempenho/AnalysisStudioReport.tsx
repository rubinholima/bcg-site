"use client";

import { useEffect, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { api } from "@/lib/api";
import { chartRows, chartSvg, heatmapCounts, moveItem, spatialPoints, teamTotals, type ChartConfig } from "@/lib/analysis-studio-082";
import { analysisReportHtml, reorderCollection } from "@/lib/analysis-studio-083";
import { printReportDocument } from "@/lib/report-print-engine";
import { wrapPrintRootDocument } from "@/lib/report-print-layout";
import type { StudioEvent } from "@/lib/analysis-studio-completion";
import type { AnalysisTagDefinition, TeamMetrics } from "@/lib/performance-analysis-types";
import { AnalysisPitchHeatmap } from "./AnalysisPitchHeatmap";
import type { AnalysisPitchZoneKey } from "@/lib/analysis-pitch-zones";

type TemplateRow = { id: string; name: string; board?: unknown; shared?: boolean };
type CollectionRow = {
  id: string;
  title: string;
  notes?: string | null;
  items: Array<{ id: string; clipId: string; sortOrder: number; groupKey?: string; clip?: { sourceEventId?: string | null; notes?: string | null } }>;
};

type Props = {
  tenantId: string;
  sessionId: string;
  tags: AnalysisTagDefinition[];
  events: StudioEvent[];
  metrics: TeamMetrics | null;
  onPlay: (eventId: string) => void;
  onPlayMany: (eventIds: string[]) => void;
  onPlayClips: (clipIds: string[]) => void;
  onChanged: () => void;
};

export function AnalysisStudioReport({ tenantId, sessionId, tags, events, metrics, onPlay, onPlayMany, onPlayClips, onChanged }: Props) {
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
  const [clubName, setClubName] = useState("CUP360");
  const [clubLogo, setClubLogo] = useState("");
  const team = teamTotals(events);
  const zones = heatmapCounts(events);

  useEffect(() => {
    void api.get<{ session?: { studioReport?: { title?: string; charts?: ChartConfig[]; spatial?: { shotTag?: string; crossTag?: string; passTag?: string } } | null } }>(
      `/performance-analysis/sessions/${sessionId}`,
    ).then((res) => {
      const saved = res.data?.session?.studioReport;
      if (!saved || typeof saved !== "object") return;
      if (typeof saved.title === "string") setTitle(saved.title);
      if (Array.isArray(saved.charts)) {
        setCharts(saved.charts.flatMap((chart, index) => {
          if (!chart || typeof chart !== "object" || typeof chart.type !== "string") return [];
          const type = chart.type as ChartConfig["type"];
          if (!["bar", "pie", "donut", "table", "time", "players"].includes(type)) return [];
          return [{
            id: chart.id || `${type}-${index + 1}`,
            title: chart.title || "Gráfico",
            type,
            tagId: chart.tagId,
            playerId: chart.playerId,
            period: chart.period,
            outcome: chart.outcome,
            label: chart.label,
          }];
        }));
      }
      if (saved.spatial) {
        setShotTag(saved.spatial.shotTag ?? "");
        setCrossTag(saved.spatial.crossTag ?? "");
        setPassTag(saved.spatial.passTag ?? "");
      }
    }).catch(() => undefined);
    void api.get<TemplateRow[]>(`/performance-analysis/codeboard-templates?tenantId=${tenantId}`).then((res) => setTemplates(res.data ?? [])).catch(() => setTemplates([]));
    void api.get<CollectionRow[]>(`/performance-analysis/sessions/${sessionId}/collections`).then((res) => setCollections(res.data ?? [])).catch(() => setCollections([]));
    void api.get<{ name?: string; logoUrl?: string | null }>(`/tenants/${tenantId}`).then((res) => {
      if (res.data?.name) setClubName(res.data.name);
      const logo = res.data?.logoUrl ?? "";
      if (logo && !logo.includes("video")) setClubLogo(logo);
    }).catch(() => undefined);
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
          <Input defaultValue={template.name} onBlur={(event) => {
            const name = event.target.value.trim();
            if (!name || name === template.name) return;
            void api.post(`/performance-analysis/codeboard-templates`, {
              id: template.id,
              tenantId,
              name,
              board: template.board ?? { tags },
              shared: Boolean(template.shared),
            }).then(() => setTemplates((current) => current.map((item) => item.id === template.id ? { ...item, name } : item)));
          }} className="h-8 text-foreground" />
          <Button type="button" size="sm" variant="outline" onClick={() => void api.post(`/performance-analysis/codeboard-templates`, { id: template.id, tenantId, name: template.name, board: { tags }, shared: Boolean(template.shared) }).then(() => setMessage("Modelo atualizado sem alterar eventos antigos."))}>Salvar quadro</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void api.post(`/performance-analysis/codeboard-templates/${template.id}/apply`, {}).then(() => onChanged())}>Aplicar</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void api.post(`/performance-analysis/codeboard-templates/${template.id}/duplicate`, {})}>Duplicar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => void api.post(`/performance-analysis/codeboard-templates/${template.id}/archive`, {})}>Arquivar</Button>
        </div>
      ))}

      <p className="font-semibold uppercase text-muted-foreground">Coleções</p>
      {collections.map((collection) => (
        <div key={collection.id} className="space-y-1">
          <Input defaultValue={collection.title} onBlur={(event) => void api.patch(`/performance-analysis/clip-collections/${collection.id}`, { title: event.target.value })} className="h-8 text-foreground" />
          <Input defaultValue={collection.notes ?? ""} placeholder="Observação da coleção" onBlur={(event) => void api.patch(`/performance-analysis/clip-collections/${collection.id}`, { notes: event.target.value })} className="h-8 text-foreground" />
          {collection.items.map((item, index) => (
            <div
              key={item.id}
              draggable
              onDragStart={(event) => event.dataTransfer.setData("text/plain", String(index))}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const next = reorderCollection(collection.items, Number(event.dataTransfer.getData("text/plain")), index);
                setCollections((current) => current.map((row) => row.id === collection.id ? { ...row, items: next } : row));
                void api.post(`/performance-analysis/clip-collections/${collection.id}/reorder`, {
                  items: next.map((clip, order) => ({ id: clip.id, groupKey: clip.groupKey || "geral", sortOrder: order })),
                });
              }}
              className="flex items-center gap-1"
            >
              <span className="flex-1 truncate">{item.clip?.notes || item.clipId}</span>
              <Input
                defaultValue={item.clip?.notes ?? ""}
                placeholder="Nota do clipe"
                onBlur={(event) => void api.patch(`/performance-analysis/clips/${item.clipId}`, { notes: event.target.value })}
                className="h-8 text-foreground"
              />
              <Button type="button" size="sm" variant="ghost" onClick={() => {
                void api.delete(`/performance-analysis/clip-collection-items/${item.id}`);
                setCollections((current) => current.map((row) => row.id === collection.id ? { ...row, items: row.items.filter((clip) => clip.id !== item.id) } : row));
              }}>Tirar</Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => onPlayClips(collection.items.map((item) => item.clipId))}>Reproduzir</Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => {
        const html = wrapPrintRootDocument({
          title,
          styles: "h3{margin:8px 0} td{padding:4px;border:1px solid #ccc}",
          headerHtml: `${clubLogo ? `<img src="${clubLogo}" alt="" style="height:32px" />` : ""}<strong>${clubName}</strong>`,
          metaHtml: "Mapa manual. Sem rastreamento contínuo.",
          bodyHtml: analysisReportHtml({
            clubName,
            title,
            analyst: "Analista da sessão",
            date: new Date().toISOString().slice(0, 10),
            filters: [
              shotTag ? "Finalização selecionada" : "",
              crossTag ? "Cruzamento selecionado" : "",
              passTag ? "Passe selecionado" : "",
              ...charts.filter((chart) => chart.tagId).map((chart) => chart.title),
            ].filter(Boolean).join(" · ") || "Sem filtro adicional",
            observations: "",
            eventNote: `Total de eventos: ${team.total}`,
            charts: charts.map((chart) => ({ title: chart.title, type: chart.type, rows: chartRows(events, chart) })),
            zones: Object.entries(zones).map(([zone, total]) => ({ zone, total })),
          }),
          footerHtml: "CUP360",
        });
        printReportDocument(html);
      }}>Imprimir relatório</Button>
      {message ? <p className="text-amber-200">{message}</p> : null}
    </div>
  );
}

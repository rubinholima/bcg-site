"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, nativeSelectClassName } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DEFAULT_REPORT_PRINT_CONFIG, printReportDocument } from "@/lib/report-print-engine";
import { wrapPrintRootDocument } from "@/lib/report-print-layout";

type HighlightGroup = { name: string; athletes: Array<{ athleteId: string; name: string; displayAverage: string | null; matches: number }> };

type RankingResponse = {
  competition: { id: string; name: string; season: string };
  methodology: string;
  preliminary: boolean;
  total: number;
  page: number;
  pageSize: number;
  rows: Array<{
    positionRank: number;
    athleteId: string;
    name: string;
    clubName: string | null;
    position: string | null;
    positionKnown: boolean;
    age: number | null;
    ageKnown: boolean;
    matches: number;
    evaluations: number;
    evaluators: number;
    displayAverage: string | null;
    stars: number | null;
    competitions?: number;
    competitionAverages?: Array<{ name: string; season: string | null; category: string | null; displayAverage: string | null }>;
    monitoring?: string;
    highest: number | null;
    lowest: number | null;
    latest: number | null;
    lastEvaluationMs: number | null;
    review: boolean;
  }>;
  metrics: Record<string, number>;
  charts: {
    distribution: Array<{ key: string; label: string; value: number }>;
    positions: Array<{ label: string; value: number }>;
    clubs: Array<{ label: string; value: number }>;
    timeline: Array<{ label: string; value: number }>;
    coverage: Array<{ key: string; label: string; value: number }>;
  };
  coverage: Array<{ fixtureId: string; label: string; assigned: number; completed: number; state: string }>;
  evaluators: Array<{ id: string; name: string | null }>;
  highlights: { position: HighlightGroup[]; club: HighlightGroup[]; age: HighlightGroup[] };
};

const BANDS = [
  ["", "Todas as faixas"],
  ["above_7", "Acima de 7"],
  ["from_5_to_7", "De 5 a 7"],
  ["below_5", "Abaixo de 5"],
  ["unevaluated", "Sem avaliação"],
  ["custom", "Faixa informada"],
] as const;

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function TalentRankingBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState("");
  const [competitions, setCompetitions] = useState<Array<{ id: string; name: string; season: string }>>([]);
  const [data, setData] = useState<RankingResponse | null>(null);
  const [error, setError] = useState("");
  const competitionId = params.get("competition") ?? "";
  const query = params.toString();

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      setTenants(res.data ?? []);
      if (res.data?.[0]) setTenantId(res.data[0].id);
    }).catch(() => setTenants([]));
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Array<{ id: string; name: string; season: string }>>(`/captacao/competitions?tenantId=${tenantId}`).then((res) => {
      setCompetitions(res.data ?? []);
    }).catch(() => setCompetitions([]));
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    const search = new URLSearchParams(params.toString());
    search.set("tenantId", tenantId);
    const selected = params.get("competitions") || competitionId;
    if (selected) search.set("competitions", selected);
    void api.get<RankingResponse>(`/captacao/competitions/ranking?${search.toString()}`).then((res) => {
      setData(res.data);
      setError("");
    }).catch((reason: Error) => setError(reason.message));
  }, [competitionId, query, tenantId]);

  function replace(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    router.replace(`/dashboard/futebol/captacao/competicoes/ranking?${next.toString()}`);
  }

  const pages = useMemo(() => Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 25))), [data]);
  const suffix = query ? `?${query}` : "";

  async function printReport() {
    if (!tenantId) return;
    const search = new URLSearchParams(params.toString());
    search.set('tenantId', tenantId);
    if (competitionId) search.set('competitions', params.get('competitions') || competitionId);
    const res = await api.get<{ competition: { name: string; season: string }; methodology: string; preliminary: boolean; rows: Array<Record<string, string | number>> }>(`/captacao/competitions/ranking/print?${search.toString()}`);
    const body = res.data.rows.map((row) => `<tr><td>${escapeHtml(String(row.posicao))}</td><td>${escapeHtml(String(row.atleta))}</td><td>${escapeHtml(String(row.clube))}</td><td>${escapeHtml(String(row.posicaoCampo))}</td><td>${escapeHtml(String(row.jogos))}</td><td>${escapeHtml(String(row.avaliacoes))}</td><td>${escapeHtml(String(row.media))}</td></tr>`).join("");
    printReportDocument(wrapPrintRootDocument({
      title: res.data.competition.name,
      styles: "table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:4px;text-align:left;font-size:11px}",
      headerHtml: `<strong>${escapeHtml(res.data.competition.name)}</strong>`,
      metaHtml: `<p>${res.data.preliminary ? "Relatório preliminar" : "Relatório consolidado"} · temporada ${escapeHtml(res.data.competition.season)}</p><p>${escapeHtml(res.data.methodology)}</p><p>Filtros ativos: ${escapeHtml(query || "nenhum")}</p>`,
      bodyHtml: `<table><thead><tr><th>#</th><th>Atleta</th><th>Clube</th><th>Posição</th><th>Jogos</th><th>Avaliações</th><th>Média</th></tr></thead><tbody>${body}</tbody></table>`,
      footerHtml: "<span>CUP360 · captação</span>",
      config: { ...DEFAULT_REPORT_PRINT_CONFIG, orientation: "landscape" },
    }));
  }

  async function download(kind: "csv" | "xlsx") {
    if (!tenantId) return;
    const search = new URLSearchParams(params.toString());
    search.set("tenantId", tenantId);
    const selected = params.get("competitions") || competitionId;
    if (selected) search.set("competitions", selected);
    const res = await fetch(`/api/captacao/competitions/ranking.${kind}?${search.toString()}`, { credentials: "include" });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ranking-talentos.${kind}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Cup360PageShell actions={
      <>
        <NativeSelect value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
          {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
        </NativeSelect>
        <select
          multiple
          className={nativeSelectClassName("h-28 max-w-md")}
          value={(params.get("competitions") || competitionId).split(",").filter(Boolean)}
          onChange={(event) => {
            const values = Array.from(event.target.selectedOptions).map((option) => option.value);
            replace({ competitions: values.join(",") || null, competition: values.length === 1 ? values[0] : null });
          }}
        >
          {competitions.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.season}</option>)}
        </select>
        <Button type="button" variant="outline" onClick={() => void printReport()}>PDF</Button>
        <Button type="button" variant="outline" onClick={() => void download("xlsx")}>XLSX</Button>
        <Button type="button" variant="outline" onClick={() => void download("csv")}>CSV</Button>
      </>
    }>
      {error ? <p className="text-sm text-amber-200">{error}</p> : null}
      <PageSection title={data?.preliminary ? "Preliminar" : "Consolidado"}>
        <p className="text-sm text-muted-foreground">{data?.methodology}</p>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <button type="button" className="text-left" onClick={() => replace({ band: null })}><KpiCard label="Jogos oficiais" value={data?.metrics.officialMatches ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ band: null })}><KpiCard label="Com designação" value={data?.metrics.assignedMatches ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ coverage: "unassigned" })}><KpiCard label="Sem designação" value={data?.metrics.unassignedMatches ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ coverage: "open" })}><KpiCard label="Em avaliação" value={data?.metrics.inEvaluation ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ coverage: "complete" })}><KpiCard label="Designações concluídas" value={data?.metrics.completedMatches ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ coverage: "partial" })}><KpiCard label="Conclusão parcial" value={data?.metrics.partialMatches ?? 0} /></button>
          <KpiCard label="Atletas avaliados" value={data?.metrics.athletesEvaluated ?? 0} />
          <KpiCard label="Avaliações" value={data?.metrics.individualEvaluations ?? 0} />
          <button type="button" className="text-left" onClick={() => replace({ band: "above_7" })}><KpiCard label="Acima de 7" value={data?.metrics.above7 ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ band: "from_5_to_7" })}><KpiCard label="De 5 a 7" value={data?.metrics.from5to7 ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ band: "below_5" })}><KpiCard label="Abaixo de 5" value={data?.metrics.below5 ?? 0} /></button>
          <button type="button" className="text-left" onClick={() => replace({ band: "unevaluated", minMatches: null })}><KpiCard label="Sem avaliação" value={data?.metrics.unevaluated ?? 0} /></button>
        </div>
      </PageSection>
      <PageSection title="Filtros">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <NativeSelect value={params.get("mode") ?? "finalized"} onChange={(event) => replace({ mode: event.target.value === "finalized" ? null : event.target.value })}>
            <option value="finalized">Consolidado</option>
            <option value="preliminary">Preliminar</option>
          </NativeSelect>
          <NativeSelect value={params.get("band") ?? ""} onChange={(event) => replace({ band: event.target.value || null })}>
            {BANDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </NativeSelect>
          <NativeSelect value={params.get("sort") ?? "average"} onChange={(event) => replace({ sort: event.target.value === "average" ? null : event.target.value })}>
            <option value="average">Média</option>
            <option value="highest">Maior nota</option>
            <option value="matches">Jogos</option>
            <option value="evaluations">Avaliações</option>
            <option value="latest">Avaliação mais recente</option>
            <option value="name">Nome</option>
          </NativeSelect>
          <Input value={params.get("name") ?? ""} onChange={(event) => replace({ name: event.target.value || null })} placeholder="Atleta" className="h-11 text-foreground" />
          <Input value={params.get("club") ?? ""} onChange={(event) => replace({ club: event.target.value || null })} placeholder="Clube" className="h-11 text-foreground" />
          <Input value={params.get("position") ?? ""} onChange={(event) => replace({ position: event.target.value || null })} placeholder="Posição ou unknown" className="h-11 text-foreground" />
          <Input value={params.get("group") ?? ""} onChange={(event) => replace({ group: event.target.value || null })} placeholder="Grupo" className="h-11 text-foreground" />
          <NativeSelect value={params.get("phase") ?? ""} onChange={(event) => replace({ phase: event.target.value || null })}>
            <option value="">Fase</option>
            <option value="group">Grupos</option>
            <option value="knockout">Mata-mata</option>
          </NativeSelect>
          <Input value={params.get("season") ?? ""} onChange={(event) => replace({ season: event.target.value || null })} placeholder="Temporada" className="h-11 text-foreground" />
          <Input value={params.get("seasons") ?? ""} onChange={(event) => replace({ seasons: event.target.value || null })} placeholder="Temporadas, separadas por vírgula" className="h-11 text-foreground" />
          <Input value={params.get("category") ?? ""} onChange={(event) => replace({ category: event.target.value || null })} placeholder="Categoria" className="h-11 text-foreground" />
          <Input value={params.get("minCompetitions") ?? ""} onChange={(event) => replace({ minCompetitions: event.target.value || null })} placeholder="Mínimo de competições" className="h-11 text-foreground" />
          <NativeSelect value={params.get("athleteKind") ?? ""} onChange={(event) => replace({ athleteKind: event.target.value || null })}>
            <option value="">Atletas internos e externos</option>
            <option value="internal">Atletas internos</option>
            <option value="external">Atletas externos</option>
          </NativeSelect>
          <NativeSelect value={params.get("origin") ?? ""} onChange={(event) => replace({ origin: event.target.value || null })}>
            <option value="">Origem da competição</option>
            <option value="internal">Interna</option>
            <option value="external">Externa</option>
            <option value="manual">Manual</option>
          </NativeSelect>
          <NativeSelect value={params.get("evaluatorId") ?? ""} onChange={(event) => replace({ evaluatorId: event.target.value || null })}>
            <option value="">Todos os avaliadores</option>
            {data?.evaluators.map((person) => <option key={person.id} value={person.id}>{person.name ?? "Treinador"}</option>)}
          </NativeSelect>
          <Input type="date" value={params.get("from") ?? ""} onChange={(event) => replace({ from: event.target.value || null })} className="h-11 text-foreground" />
          <Input type="date" value={params.get("to") ?? ""} onChange={(event) => replace({ to: event.target.value || null })} className="h-11 text-foreground" />
          <Input value={params.get("minMatches") ?? ""} onChange={(event) => replace({ minMatches: event.target.value || null })} placeholder="Mínimo de jogos" className="h-11 text-foreground" />
          <Input value={params.get("minEvaluations") ?? ""} onChange={(event) => replace({ minEvaluations: event.target.value || null })} placeholder="Mínimo de avaliações" className="h-11 text-foreground" />
          <NativeSelect value={params.get("age") ?? ""} onChange={(event) => replace({ age: event.target.value || null })}>
            <option value="">Idade verificada ou não</option>
            <option value="unknown">Idade não verificada</option>
          </NativeSelect>
          <Input value={params.get("ageMin") ?? ""} onChange={(event) => replace({ ageMin: event.target.value || null })} placeholder="Idade mínima" className="h-11 text-foreground" />
          <Input value={params.get("ageMax") ?? ""} onChange={(event) => replace({ ageMax: event.target.value || null })} placeholder="Idade máxima" className="h-11 text-foreground" />
          <Input value={params.get("customMin") ?? ""} onChange={(event) => replace({ band: "custom", customMin: event.target.value || null })} placeholder="Faixa inicial" className="h-11 text-foreground" />
          <Input value={params.get("customMax") ?? ""} onChange={(event) => replace({ band: "custom", customMax: event.target.value || null })} placeholder="Faixa final" className="h-11 text-foreground" />
        </div>
      </PageSection>
      <PageSection title="Distribuição">
        <div className="grid gap-3 lg:grid-cols-2">
          {([
            ["Faixas", data?.charts.distribution ?? [], "band"],
            ["Posições", data?.charts.positions ?? [], "position"],
            ["Clubes", data?.charts.clubs ?? [], "club"],
            ["Tempo", data?.charts.timeline ?? [], "time"],
            ["Cobertura", data?.charts.coverage ?? [], "coverage"],
          ] as const).map(([title, chart, key]) => (
            <div key={title} className="h-48">
              <p className="mb-1 text-sm">{title}</p>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} onClick={(state) => {
                  const index = Number(state?.activeTooltipIndex ?? -1);
                  const item = chart[index];
                  if (!item) return;
                  if (key === "band" && "key" in item && item.key) replace({ band: item.key });
                  if (key === "position") replace({ position: item.label === "Posição não informada" ? "unknown" : item.label });
                  if (key === "club" && item.label !== "Clube não informado") replace({ club: item.label });
                  if (key === "coverage" && "key" in item && item.key) replace({ coverage: item.key });
                }}>
                  <XAxis dataKey="label" hide />
                  <YAxis allowDecimals={false} width={28} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#a78bfa" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ))}
        </div>
      </PageSection>
      <PageSection title="Ranking">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Atleta</TableHead>
              <TableHead>Clube</TableHead>
              <TableHead>Idade</TableHead>
              <TableHead>Posição</TableHead>
              <TableHead>Competições</TableHead>
              <TableHead>Jogos</TableHead>
              <TableHead>Avaliações</TableHead>
              <TableHead>Avaliadores</TableHead>
              <TableHead>Média</TableHead>
              <TableHead>Maior</TableHead>
              <TableHead>Menor</TableHead>
              <TableHead>Última</TableHead>
              <TableHead>Monitoramento</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.rows.map((row) => (
              <TableRow key={row.athleteId}>
                <TableCell>{row.positionRank}</TableCell>
                <TableCell><Link className="underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${row.athleteId}?tenantId=${tenantId}&competition=${competitionId}`}>{row.name}</Link>{row.review ? " · em revisão" : ""} <button type="button" className="underline" onClick={() => void api.post("/captacao/monitoring", { athleteId: row.athleteId })}>Monitorar</button></TableCell>
                <TableCell>{row.clubName ?? "Clube não informado"}</TableCell>
                <TableCell>{row.ageKnown ? row.age : "Idade não verificada"}</TableCell>
                <TableCell>{row.positionKnown ? row.position : "Posição não informada"}</TableCell>
                <TableCell>{row.competitions ?? "—"}{row.competitionAverages?.length ? ` · ${row.competitionAverages.map((item) => `${item.name} ${item.displayAverage ?? "—"}`).join(", ")}` : ""}</TableCell>
                <TableCell>{row.matches}</TableCell>
                <TableCell>{row.evaluations}</TableCell>
                <TableCell>{row.evaluators}</TableCell>
                <TableCell>{row.displayAverage ?? "—"}{row.stars != null ? ` · ${row.stars.toFixed(2)}★` : ""}</TableCell>
                <TableCell>{row.highest?.toFixed(2) ?? "—"}</TableCell>
                <TableCell>{row.lowest?.toFixed(2) ?? "—"}</TableCell>
                <TableCell>{row.latest?.toFixed(2) ?? "—"}{row.lastEvaluationMs ? ` · ${new Date(row.lastEvaluationMs).toLocaleDateString("pt-BR")}` : ""}</TableCell>
                <TableCell>{row.monitoring ?? "sem monitoramento"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={(data?.page ?? 1) <= 1} onClick={() => replace({ page: String((data?.page ?? 1) - 1) })}>Anterior</Button>
          <Button type="button" variant="outline" className="min-h-11" disabled={(data?.page ?? 1) >= pages} onClick={() => replace({ page: String((data?.page ?? 1) + 1) })}>Próxima</Button>
        </div>
      </PageSection>
      <PageSection title="Recortes">
        <div className="grid gap-3 lg:grid-cols-3">
          {(["position", "club", "age"] as const).map((key) => (
            <div key={key}>
              <p className="mb-1 text-sm font-medium">{key === "position" ? "Por posição" : key === "club" ? "Por clube" : "Por idade verificada"}</p>
              {data?.highlights[key].map((group) => (
                <div key={group.name} className="mb-2 text-sm">
                  <p>{group.name}</p>
                  {group.athletes.map((athlete) => (
                    <Link key={athlete.athleteId} className="block underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${athlete.athleteId}${suffix}`}>{athlete.name} · {athlete.displayAverage ?? "—"} · {athlete.matches} jogos</Link>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </PageSection>
      <PageSection title="Cobertura">
        {data?.coverage.filter((item) => !params.get("coverage") || item.state === params.get("coverage")).map((item) => (
          <Link key={item.fixtureId} className="block text-sm underline" href={`/dashboard/futebol/captacao/competicoes/jogos/${item.fixtureId}`}>{item.label} · {item.completed}/{item.assigned} concluídas · {item.state === "partial" ? "parcial" : item.state === "complete" ? "completa" : item.state === "unassigned" ? "sem designação" : "em aberto"}</Link>
        ))}
      </PageSection>
    </Cup360PageShell>
  );
}

"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Bar, BarChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { User } from "lucide-react";
import { api } from "@/lib/api";
import { getPublicImageUrl } from "@/lib/media-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, nativeSelectClassName } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { DEFAULT_REPORT_PRINT_CONFIG, printReportDocument } from "@/lib/report-print-engine";
import { wrapPrintRootDocument } from "@/lib/report-print-layout";
import {
  EXECUTIVE_VISUAL_BAND_OPTIONS,
  executiveBandLabel,
  executiveBandTone,
  executiveVisualBand,
  parseDisplayAverage,
  type ExecutiveVisualBandId,
} from "@/lib/executive-rating-bands";
import { cn } from "@/lib/utils";

import { ClubCrest } from "../competition-center/ClubCrest";

type HighlightGroup = { name: string; athletes: Array<{ athleteId: string; name: string; displayAverage: string | null; matches: number }> };

type RankingRow = {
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
  average?: number | null;
  stars: number | null;
  crestUrl?: string | null;
  photoUrl?: string | null;
  competitions?: number;
  competitionAverages?: Array<{ name: string; season: string | null; category: string | null; displayAverage: string | null }>;
  monitoring?: string;
  highest: number | null;
  lowest: number | null;
  latest: number | null;
  review: boolean;
  preliminary?: boolean;
};

type RankingResponse = {
  competition: { id: string; name: string; season: string };
  methodology: string;
  preliminary: boolean;
  total: number;
  page: number;
  pageSize: number;
  rows: RankingRow[];
  metrics: Record<string, number>;
  charts: {
    distribution: Array<{ key: string; label: string; value: number }>;
    positions: Array<{ label: string; value: number }>;
    clubs: Array<{ label: string; value: number }>;
    coverage: Array<{ key: string; label: string; value: number }>;
  };
  coverage: Array<{ fixtureId: string; label: string; assigned: number; completed: number; state: string }>;
  reviews: Pick<RankingRow, "athleteId" | "name" | "displayAverage" | "highest" | "lowest">[];
  evaluators: Array<{ id: string; name: string | null; assigned: number; complementary?: number; completed: number; pending: number; athletes: number; percentage: number }>;
  highlights: { position: HighlightGroup[]; club: HighlightGroup[]; age: HighlightGroup[] };
};

type DossierProfile = {
  preliminary: boolean;
  athlete: {
    name: string;
    clubName: string | null;
    position: string | null;
    positionKnown: boolean;
    age: number | null;
    ageKnown: boolean;
    displayAverage: string | null;
    matches: number;
    evaluations: number;
    evaluators: number;
    review: boolean;
    matchRatings: Array<{
      fixtureId: string;
      matchLabel: string;
      dateLabel: string | null;
      average: number;
      spread: number | null;
      scores: Array<{
        evaluatorName: string | null;
        assessmentKind?: string;
        highlight?: string;
        technicalNotes?: string | null;
        observations?: { minute: number; text: string }[] | null;
        score: number;
        observation: string | null;
        strengths?: string | null;
        improvements?: string | null;
        recommendation?: string | null;
      }>;
    }>;
  };
};

const TABS = [
  ["painel", "Painel"],
  ["descoberta", "Descoberta"],
  ["comparar", "Comparar"],
  ["equipe", "Avaliadores"],
] as const;

const GROUP_CARDS = [
  ["competitions", "Competições monitoradas"],
  ["matches", "Jogos no recorte"],
  ["assignedMatches", "Com designação"],
  ["unassignedMatches", "Designações pendentes"],
  ["evaluatedMatches", "Jogos avaliados"],
  ["above7", "Destaques (>7)"],
  ["monitored", "Atletas monitorados"],
  ["pendingSecond", "Segunda avaliação pendente"],
  ["recruitmentInterests", "Oportunidades de captação"],
  ["representationInterests", "Potencial agenciamento"],
  ["overdueTasks", "Tarefas atrasadas"],
] as const;

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function groupLink(base: string, tenantId: string, key: string) {
  const root = `${base}?tenantId=${tenantId}`;
  if (key === "competitions" || key === "matches" || key === "assignedMatches" || key === "evaluatedMatches") {
    return `/dashboard/futebol/captacao/competicoes?tenantId=${tenantId}`;
  }
  if (key === "unassignedMatches") return `${root}&tab=equipe&coverage=unassigned`;
  if (key === "above7") return `${root}&tab=descoberta&band=above_7`;
  if (key === "monitored") return `/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}`;
  if (key === "pendingSecond") return `/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&stage=segunda_avaliacao`;
  if (key === "recruitmentInterests") return `/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&interest=captacao_bcg`;
  if (key === "representationInterests") return `/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&interest=agenciamento`;
  if (key === "overdueTasks") return `/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&overdue=1`;
  return root;
}

export function ExecutiveIntelligenceCenter() {
  const router = useRouter();
  const params = useSearchParams();
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState(params.get("tenantId") ?? "");
  const [competitions, setCompetitions] = useState<Array<{ id: string; name: string; season: string }>>([]);
  const [ranking, setRanking] = useState<RankingResponse | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState({ open: false, title: "", message: "" });
  const [compareProfiles, setCompareProfiles] = useState<Record<string, DossierProfile | "loading" | "error">>({});
  const [showExecBands, setShowExecBands] = useState(params.get("execBand") !== "");

  const tab = (params.get("tab") ?? "painel") as (typeof TABS)[number][0];
  const query = params.toString();
  const basePath = "/dashboard/futebol/captacao/inteligencia";
  const compareIds = (params.get("compare") ?? "").split(",").filter(Boolean).slice(0, 4);

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      setTenants(res.data ?? []);
      if (!tenantId && res.data?.[0]) setTenantId(res.data[0].id);
    }).catch(() => setTenants([]));
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    const controller = new AbortController();
    setCompetitions([]);
    void api.get<Array<{ id: string; name: string; season: string }>>(`/captacao/competitions?tenantId=${tenantId}`, { signal: controller.signal }).then((res) => {
      if (!controller.signal.aborted) setCompetitions(res.data ?? []);
    }).catch(() => { if (!controller.signal.aborted) setCompetitions([]); });
    return () => controller.abort();
  }, [tenantId]);


  useEffect(() => {
    if (!tenantId) return;
    const search = new URLSearchParams(params.toString());
    search.set("tenantId", tenantId);
    const controller = new AbortController();
    setRanking(null);
    if (tab === "descoberta" && !search.get("pageSize")) search.set("pageSize", "24");
    if (tab === "descoberta" && !search.get("sort")) search.set("sort", "average");
    const selected = params.get("competitions") || params.get("competition") || "";
    if (selected) search.set("competitions", selected);
    void api.get<RankingResponse>(`/captacao/competitions/ranking?${search.toString()}`, { signal: controller.signal }).then((res) => {
      if (controller.signal.aborted) return;
      setRanking(res.data);
      setError("");
    }).catch((reason: Error) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [query, tenantId, tab]);

  useEffect(() => {
    setCompareProfiles({});
    const controller = new AbortController();
    if (tab !== "comparar" || !tenantId || compareIds.length === 0) return;
    for (const athleteId of compareIds) {
      if (!athleteId) continue;
      setCompareProfiles((current) => ({ ...current, [athleteId]: "loading" }));
      const filters = new URLSearchParams(params.toString());
      filters.set("tenantId", tenantId);
      void api.get<DossierProfile>(`/captacao/competitions/athletes/${athleteId}/dossier?${filters.toString()}`, { signal: controller.signal })
        .then((res) => !controller.signal.aborted && setCompareProfiles((current) => ({ ...current, [athleteId]: res.data })))
        .catch(() => !controller.signal.aborted && setCompareProfiles((current) => ({ ...current, [athleteId]: "error" })));
    }
    return () => controller.abort();
  }, [tab, tenantId, compareIds.join(","), query]);

  function patch(nextPatch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    next.set("tenantId", tenantId);
    for (const [key, value] of Object.entries(nextPatch)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in nextPatch)) next.delete("page");
    router.replace(`${basePath}?${next.toString()}`);
  }

  function setTab(nextTab: string) {
    patch({ tab: nextTab === "painel" ? null : nextTab });
  }

  function toggleCompare(athleteId: string) {
    const set = new Set(compareIds);
    if (set.has(athleteId)) set.delete(athleteId);
    else if (set.size < 4) set.add(athleteId);
    patch({ compare: set.size ? [...set].join(",") : null, tab: set.size ? "comparar" : tab });
  }

  const execBand = (params.get("execBand") ?? "") as ExecutiveVisualBandId | "";
  const discoveryRows = ranking?.rows ?? [];
  const reviewRows = ranking?.reviews ?? [];

  async function printRanking() {
    if (!tenantId) return;
    const search = new URLSearchParams(params.toString());
    search.set("tenantId", tenantId);
    const res = await api.get<{ competition: { name: string; season: string }; methodology: string; preliminary: boolean; rows: Array<Record<string, string | number>> }>(`/captacao/competitions/ranking/print?${search.toString()}`);
    const body = res.data.rows.map((row) => `<tr><td>${escapeHtml(String(row.posicao))}</td><td>${escapeHtml(String(row.atleta))}</td><td>${escapeHtml(String(row.clube))}</td><td>${escapeHtml(String(row.media))}</td></tr>`).join("");
    printReportDocument(wrapPrintRootDocument({
      title: "Central de Inteligência",
      styles: "table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:4px;text-align:left;font-size:11px}",
      headerHtml: "<strong>Central de Inteligência · captação</strong>",
      metaHtml: `<p>${res.data.competition.name} · ${res.data.preliminary ? "Preliminar" : "Consolidado"}</p><p>${escapeHtml(res.data.methodology)}</p>`,
      bodyHtml: `<table><thead><tr><th>#</th><th>Atleta</th><th>Clube</th><th>Média</th></tr></thead><tbody>${body}</tbody></table>`,
      footerHtml: "<span>CUP360</span>",
      config: { ...DEFAULT_REPORT_PRINT_CONFIG, orientation: "landscape" },
    }));
  }

  async function download(kind: "csv" | "xlsx") {
    if (!tenantId) return;
    const search = new URLSearchParams(params.toString());
    search.set("tenantId", tenantId);
    const res = await fetch(`/api/captacao/competitions/ranking.${kind}?${search.toString()}`, { credentials: "include" });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `inteligencia-executiva.${kind}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function monitorAthlete(athleteId: string) {
    try {
      await api.post("/captacao/monitoring", { athleteId });
      setFeedback({ open: true, title: "Monitoramento", message: "Atleta incluído no monitoramento. Nenhum contato externo foi realizado." });
    } catch (reason) {
      setFeedback({ open: true, title: "Não foi possível monitorar", message: reason instanceof Error ? reason.message : "Erro ao registrar." });
    }
  }

  const pages = Math.max(1, Math.ceil((ranking?.total ?? 0) / (ranking?.pageSize ?? 25)));

  return (
    <Cup360PageShell actions={
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect value={tenantId} onChange={(event) => {
          setRanking(null);
          setCompareProfiles({});
          setTenantId(event.target.value);
          router.replace(basePath + "?tenantId=" + encodeURIComponent(event.target.value));
        }} className="min-h-11">
          {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
        </NativeSelect>
        <select
          multiple
          className={nativeSelectClassName("h-24 max-w-xs min-h-11")}
          value={(params.get("competitions") || params.get("competition") || "").split(",").filter(Boolean)}
          onChange={(event) => {
            const values = Array.from(event.target.selectedOptions).map((option) => option.value);
            patch({ competitions: values.join(",") || null, competition: values.length === 1 ? values[0] : null });
          }}
        >
          {competitions.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.season}</option>)}
        </select>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void printRanking()}>PDF</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void download("xlsx")}>XLSX</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void download("csv")}>CSV</Button>
      </div>
    }>
      {error ? <p className="text-sm text-amber-200">{error}</p> : null}

      <div className="mb-4 flex flex-wrap gap-2 border-b border-border pb-2">
        {TABS.map(([id, label]) => (
          <Button key={id} type="button" variant={tab === id ? "default" : "ghost"} className="min-h-11" onClick={() => setTab(id)}>{label}</Button>
        ))}
        {compareIds.length ? <span className="self-center text-sm text-muted-foreground">{compareIds.length} selecionado(s) para comparar</span> : null}
      </div>

      <PageSection title={ranking?.preliminary ? "Base preliminar" : "Base consolidada"}>
        <p className="text-sm text-muted-foreground">{ranking?.methodology}</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          <NativeSelect value={params.get("mode") ?? "finalized"} onChange={(event) => patch({ mode: event.target.value === "finalized" ? null : event.target.value })} className="min-h-11">
            <option value="finalized">Avaliação consolidada</option>
            <option value="preliminary">Avaliação preliminar</option>
          </NativeSelect>
          <Input value={params.get("season") ?? ""} onChange={(event) => patch({ season: event.target.value || null })} placeholder="Temporada" className="h-11 text-foreground" />
          <Input value={params.get("category") ?? ""} onChange={(event) => patch({ category: event.target.value || null })} placeholder="Categoria" className="h-11 text-foreground" />
          <Input value={params.get("club") ?? ""} onChange={(event) => patch({ club: event.target.value || null })} placeholder="Clube" className="h-11 text-foreground" />
          <Input value={params.get("position") ?? ""} onChange={(event) => patch({ position: event.target.value || null })} placeholder="Posição" className="h-11 text-foreground" />
          <Input value={params.get("ageMin") ?? ""} onChange={(event) => patch({ ageMin: event.target.value || null })} placeholder="Idade mín." className="h-11 text-foreground" />
          <Input value={params.get("ageMax") ?? ""} onChange={(event) => patch({ ageMax: event.target.value || null })} placeholder="Idade máx." className="h-11 text-foreground" />
          <NativeSelect value={params.get("evaluatorId") ?? ""} onChange={(event) => patch({ evaluatorId: event.target.value || null })} className="min-h-11">
            <option value="">Todos os avaliadores</option>
            {ranking?.evaluators.map((person) => <option key={person.id} value={person.id}>{person.name ?? "Avaliador"}</option>)}
          </NativeSelect>
          <Input type="date" value={params.get("from") ?? ""} onChange={(event) => patch({ from: event.target.value || null })} className="h-11 text-foreground" />
          <Input type="date" value={params.get("to") ?? ""} onChange={(event) => patch({ to: event.target.value || null })} className="h-11 text-foreground" />
          <NativeSelect value={params.get("band") ?? ""} onChange={(event) => patch({ band: event.target.value || null, execBand: null })} className="min-h-11">
            <option value="">Faixa canônica</option>
            <option value="above_7">Acima de 7</option>
            <option value="from_5_to_7">De 5 a 7</option>
            <option value="below_5">Abaixo de 5</option>
            <option value="unevaluated">Sem avaliação</option>
          </NativeSelect>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={showExecBands} onChange={(event) => { setShowExecBands(event.target.checked); if (!event.target.checked) patch({ execBand: null }); }} />
            Faixas executivas
          </label>
          {showExecBands ? (
            <NativeSelect value={execBand} onChange={(event) => patch({ execBand: event.target.value || null, band: null })} className="min-h-11">
              {EXECUTIVE_VISUAL_BAND_OPTIONS.map((item) => <option key={item.id || "all"} value={item.id}>{item.label}</option>)}
            </NativeSelect>
          ) : null}
        </div>
      </PageSection>

      {tab === "painel" ? (
        <>
          <PageSection title="Indicadores executivos">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {GROUP_CARDS.map(([key, label]) => (
                <Link key={key} href={groupLink(basePath, tenantId, key)} className="text-left">
                  <KpiCard label={label} value={ranking?.metrics[key] ?? "—"} />
                </Link>
              ))}
              <button type="button" className="text-left" onClick={() => patch({ tab: "descoberta" })}><KpiCard label="Atletas avaliados" value={ranking?.metrics.athletesEvaluated ?? "—"} /></button>
              <button type="button" className="text-left" onClick={() => patch({ tab: "equipe", coverage: "open" })}><KpiCard label="Jogos em avaliação" value={ranking?.metrics.inEvaluation ?? "—"} /></button>
              <button type="button" className="text-left" onClick={() => patch({ tab: "equipe", coverage: "unassigned" })}><KpiCard label="Sem designação" value={ranking?.metrics.unassignedMatches ?? "—"} /></button>
            </div>
          </PageSection>
          <PageSection title="Cobertura da competição">
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="h-52">
                <p className="mb-1 text-sm">Faixas canônicas</p>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ranking?.charts.distribution ?? []} onClick={(state) => {
                    const index = Number(state?.activeTooltipIndex ?? -1);
                    const item = ranking?.charts.distribution[index];
                    if (item?.key) patch({ tab: "descoberta", band: item.key, execBand: null });
                  }}>
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
                    <YAxis allowDecimals={false} width={28} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#a78bfa" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="h-52">
                <p className="mb-1 text-sm">Progresso de designações</p>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ranking?.charts.coverage ?? []}>
                    <XAxis dataKey="label" hide />
                    <YAxis allowDecimals={false} width={28} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#38bdf8" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </PageSection>
          <PageSection title="Destaques por recorte">
            <div className="grid gap-3 lg:grid-cols-3">
              {(["position", "club", "age"] as const).map((key) => (
                <div key={key}>
                  <p className="mb-2 text-sm font-medium">{key === "position" ? "Posição" : key === "club" ? "Clube" : "Idade"}</p>
                  {ranking?.highlights[key].slice(0, 4).map((group) => (
                    <div key={group.name} className="mb-3 text-sm">
                      <button type="button" className="font-medium underline" onClick={() => patch({ tab: "descoberta", [key === "position" ? "position" : key === "club" ? "club" : "age"]: key === "age" && group.name !== "Idade não verificada" ? group.name : key === "club" ? group.name : group.name })}>{group.name}</button>
                      {group.athletes.slice(0, 3).map((athlete) => (
                        <Link key={athlete.athleteId} className="block underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${athlete.athleteId}?tenantId=${tenantId}`}>{athlete.name} · {athlete.displayAverage ?? "—"}</Link>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </PageSection>
        </>
      ) : null}

      {tab === "descoberta" ? (
        <>
          <PageSection title="Ranking visual">
            <div className="mb-2 flex flex-wrap gap-2">
              <NativeSelect value={params.get("sort") ?? "average"} onChange={(event) => patch({ sort: event.target.value === "average" ? null : event.target.value })} className="min-h-11">
                <option value="average">Por média</option>
                <option value="matches">Por jogos</option>
                <option value="evaluations">Por avaliações</option>
                <option value="name">Por nome</option>
              </NativeSelect>
              <Button type="button" variant="outline" className="min-h-11" disabled={(ranking?.page ?? 1) <= 1} onClick={() => patch({ page: String((ranking?.page ?? 1) - 1) })}>Anterior</Button>
              <Button type="button" variant="outline" className="min-h-11" disabled={(ranking?.page ?? 1) >= pages} onClick={() => patch({ page: String((ranking?.page ?? 1) + 1) })}>Próxima</Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {discoveryRows.map((row) => {
                const avg = row.average ?? parseDisplayAverage(row.displayAverage);
                const band = executiveVisualBand(avg);
                const photo = getPublicImageUrl(row.photoUrl ?? null);
                const selected = compareIds.includes(row.athleteId);
                return (
                  <article key={row.athleteId} className={cn("flex flex-col rounded-lg border p-3", selected ? "border-violet-500 ring-1 ring-violet-500/40" : "border-border bg-card/40")}>
                    <div className="flex gap-3">
                      <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-muted">
                        {photo ? <Image src={photo} alt="" width={64} height={64} className="size-16 object-cover" unoptimized /> : <User className="m-4 size-8 text-muted-foreground" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{row.positionRank}. {row.name}</p>
                        <p className="flex items-center gap-2 text-sm text-muted-foreground"><ClubCrest url={row.crestUrl} />{row.clubName ?? "Clube não informado"}</p>
                        <p className="text-sm">{row.positionKnown ? row.position : "Posição não informada"} · {row.ageKnown ? `${row.age} anos` : "Idade não verificada"}</p>
                      </div>
                    </div>
                    {showExecBands ? (
                      <p className={cn("mt-2 rounded border px-2 py-1 text-xs", executiveBandTone(band))}>{executiveBandLabel(band)}</p>
                    ) : null}
                    <p className="mt-2 text-lg font-semibold tabular-nums">{row.displayAverage ?? "—"}<span className="text-sm font-normal text-muted-foreground"> · {row.matches} jogos · {row.evaluators} aval.</span></p>
                    <p className="text-xs text-muted-foreground">{ranking?.preliminary ? "Preliminar" : "Consolidado"}{row.review ? " · divergência" : ""} · {row.monitoring ?? "sem monitoramento"}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant={selected ? "default" : "outline"} className="min-h-9" onClick={() => toggleCompare(row.athleteId)}>{selected ? "Na comparação" : "Comparar"}</Button>
                      <Button type="button" size="sm" variant="outline" className="min-h-9" onClick={() => void monitorAthlete(row.athleteId)}>Monitorar</Button>
                      <Link className="inline-flex min-h-9 items-center text-sm underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${row.athleteId}?tenantId=${tenantId}`}>Dossiê</Link>
                      <Link className="inline-flex min-h-9 items-center text-sm underline" href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}`}>Oportunidades</Link>
                    </div>
                  </article>
                );
              })}
            </div>
            {!discoveryRows.length ? <p className="text-sm text-muted-foreground">Nenhum atleta no recorte atual.</p> : null}
          </PageSection>
        </>
      ) : null}

      {tab === "comparar" ? (
        <PageSection title="Comparação (até 4 atletas)">
          {!compareIds.length ? <p className="text-sm text-muted-foreground">Selecione atletas na aba Descoberta.</p> : null}
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
            {compareIds.map((athleteId) => {
              const entry = compareProfiles[athleteId];
              if (entry === "loading" || !entry) return <div key={athleteId} className="rounded border border-border p-4 text-sm">Carregando…</div>;
              if (entry === "error") return <div key={athleteId} className="rounded border border-border p-4 text-sm text-amber-200">Informação insuficiente ou sem permissão.</div>;
              const chartData = entry.athlete.matchRatings.map((match) => ({
                label: match.dateLabel ?? match.matchLabel,
                value: Number(match.average.toFixed(2)),
              }));
              const latestScores = entry.athlete.matchRatings.flatMap((match) => match.scores).slice(-6);
              return (
                <article key={athleteId} className="space-y-2 rounded-lg border border-border p-3">
                  <p className="font-medium">{entry.athlete.name}</p>
                  <p className="text-sm">{entry.athlete.clubName ?? "—"} · {entry.athlete.positionKnown ? entry.athlete.position : "Posição não informada"}</p>
                  <p className="text-sm">{entry.athlete.ageKnown ? `${entry.athlete.age} anos` : "Idade não verificada"} · {entry.preliminary ? "Preliminar" : "Consolidado"}</p>
                  <p className="text-lg tabular-nums">Média {entry.athlete.displayAverage ?? "—"}</p>
                  <p className="text-sm">{entry.athlete.matches} jogos avaliados · {entry.athlete.evaluators} avaliadores</p>
                  {chartData.length > 1 ? (
                    <div className="h-32">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <XAxis dataKey="label" hide />
                          <YAxis domain={[0, 10]} width={24} />
                          <Tooltip />
                          <Line type="monotone" dataKey="value" stroke="#fbbf24" dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <p className="text-xs text-muted-foreground">Evolução indisponível (menos de 2 jogos comparáveis).</p>}
                  <div className="space-y-1 text-sm">
                    <p className="font-medium">Últimas notas individuais</p>
                    {latestScores.length ? latestScores.map((score, index) => (
                      <p key={`${score.evaluatorName}-${index}`}>{score.evaluatorName ?? "Avaliador"} · {score.score.toFixed(1)}</p>
                    )) : <p className="text-muted-foreground">Sem notas individuais registradas.</p>}
                    {entry.athlete.matchRatings.map(m => m.scores.map((s, i) => (
                      <div key={m.fixtureId + "-" + i} className="space-y-1 break-words border-t border-border py-2">
                        <strong>{m.matchLabel} · {s.evaluatorName ?? "Avaliador"} · {s.score.toFixed(1)}</strong>
                        <p>{s.assessmentKind === "complementary" ? "Avaliação complementar" : "Avaliação oficial"} · Média do jogo {m.average.toFixed(2)} · {m.scores.length} avaliadores{m.spread != null && " · Diferença " + m.spread.toFixed(2)}</p>
                        {s.highlight && <p>Monitoramento · {s.highlight}</p>}
                        {s.observation && <p>{s.observation}</p>}
                        {s.technicalNotes && <p>{s.technicalNotes}</p>}
                        {s.observations?.map((note, index) => <p key={index}>{note.minute} min · {note.text}</p>)}
                        <p>Pontos fortes · {s.strengths || "Não informado"}</p>
                        <p>Melhorias · {s.improvements || "Não informado"}</p>
                        <p>Recomendação · {s.recommendation || "Não informada"}</p>
                      </div>
                    )))}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Link className="text-sm underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${athleteId}?tenantId=${tenantId}`}>Dossiê</Link>
                    <Button type="button" size="sm" variant="outline" onClick={() => void monitorAthlete(athleteId)}>Monitorar</Button>
                  </div>
                </article>
              );
            })}
          </div>
          {compareIds.length > 1 ? (
            <div className="mt-4">
              <p className="mb-2 text-sm font-medium">Médias comparáveis</p>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={compareIds.map((id) => {
                    const entry = compareProfiles[id];
                    if (!entry || entry === "loading" || entry === "error") return { name: id.slice(0, 6), value: 0 };
                    return { name: entry.athlete.name.split(" ")[0], value: parseDisplayAverage(entry.athlete.displayAverage) ?? 0 };
                  })}>
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 10]} width={28} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#c4b5fd" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}
          <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={() => void printRanking()}>Imprimir resumo do recorte</Button>
        </PageSection>
      ) : null}

      {tab === "equipe" ? (
        <>
          <PageSection title="Avaliadores">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Avaliador</TableHead>
                  <TableHead>Jogos atribuídos</TableHead><TableHead>Jogos complementares</TableHead><TableHead>Concluídos</TableHead>
                  <TableHead>Pendentes</TableHead><TableHead>Atletas avaliados</TableHead>
                  <TableHead>Conclusão</TableHead>
                  <TableHead>Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ranking?.evaluators.map((person) => (
                  <TableRow key={person.id}>
                    <TableCell>{person.name ?? "Treinador"}</TableCell>
                    <TableCell>{person.assigned}</TableCell><TableCell>{person.complementary ?? 0}</TableCell><TableCell>{person.completed}</TableCell>
                    <TableCell>{person.pending}</TableCell><TableCell>{person.athletes}</TableCell>
                    <TableCell>{person.assigned ? person.percentage + "%" : "—"}</TableCell>
                    <TableCell>
                      <button type="button" className="underline" onClick={() => patch({ tab: "descoberta", evaluatorId: person.id })}>Ver atletas avaliados</button>
                      {" · "}
                      <button type="button" className="underline" onClick={() => patch({ tab: "equipe", evaluatorId: person.id })}>Filtrar cobertura</button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </PageSection>
          <PageSection title="Cobertura de jogos">
            {ranking?.coverage.filter((item) => !params.get("coverage") || item.state === params.get("coverage")).map((item) => (
              <Link key={item.fixtureId} className="block py-1 text-sm underline" href={`/dashboard/futebol/captacao/competicoes/jogos/${item.fixtureId}`}>
                {item.label} · {item.completed}/{item.assigned} concluídas · {item.state}
              </Link>
            ))}
          </PageSection>
          <PageSection title="Divergências relevantes">
            {ranking && !reviewRows.length ? <p className="text-sm text-muted-foreground">Nenhuma divergência no recorte atual.</p> : null}
            {reviewRows.map((row) => (
              <Link key={row.athleteId} className="block min-h-11 text-sm underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${row.athleteId}?tenantId=${tenantId}`}>
                {row.name} · média {row.displayAverage ?? "—"} · maior {row.highest?.toFixed(2) ?? "—"} / menor {row.lowest?.toFixed(2) ?? "—"}
              </Link>
            ))}
          </PageSection>
        </>
      ) : null}

      <FeedbackModal open={feedback.open} onOpenChange={(open) => setFeedback((current) => ({ ...current, open }))} title={feedback.title} message={feedback.message} />
    </Cup360PageShell>
  );
}

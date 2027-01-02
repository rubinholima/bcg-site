"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { DEFAULT_REPORT_PRINT_CONFIG, printReportDocument } from "@/lib/report-print-engine";
import { wrapPrintRootDocument } from "@/lib/report-print-layout";

const STAGES = [
  ["identificado", "Identificado"],
  ["monitoramento", "Em monitoramento"],
  ["segunda_avaliacao", "Segunda avaliação"],
  ["analise", "Análise da coordenação"],
  ["interesse", "Interesse estratégico"],
  ["contato", "Contato autorizado"],
  ["negociacao", "Em negociação"],
  ["encaminhado", "Encaminhado para captação"],
  ["concluido", "Concluído"],
  ["encerrado", "Encerrado sem interesse"],
] as const;

type Row = {
  history?: Array<{ action?: string; fixtureId?: string; reason?: string; at?: string }> | null;
  id: string;
  athleteId: string;
  name: string;
  clubName: string | null;
  position: string | null;
  stage: string;
  priority: string;
  kinds: string[];
  displayAverage: string | null;
  matches: number;
  evaluators: number;
  stars: number | null;
  nextAction: string | null;
  overdue: boolean;
  coordinatorUserId: string | null;
  tasks: Array<{ id: string; title: string; status: string; deadlineAt: string | null }>;
  interests: Array<{ kind: string; targetCategory: string | null; justification: string | null }>;
  guardianAuthorization: string;
  legalStatus: string;
  closeReason: string | null;
};

type Payload = {
  rows: Row[];
  preliminary?: Array<{ id: string; name: string; club: string | null; reasons: string[]; fixtureId?: string }>;
  metrics: Record<string, number>;
  clubs: Array<{ id: string; name: string; categories: string[] | null }>;
};

const label = (stage: string) => STAGES.find(([value]) => value === stage)?.[1] ?? stage;

export function TalentMonitorBoard() {
  const params = useSearchParams();
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState(params.get("tenantId") ?? "");
  const [view, setView] = useState<"kanban" | "tabela">("kanban");
  const [data, setData] = useState<Payload | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [upcoming, setUpcoming] = useState<Array<{ fixtureId: string; competition: string; dateLabel: string | null; timeLabel: string | null; opponent: string; evaluators: Array<string | null>; participation: string }>>([]);
  const [stage, setStage] = useState("");
  const [reason, setReason] = useState("");
  const [interest, setInterest] = useState("captacao_bcg");
  const [targetClub, setTargetClub] = useState("");
  const [category, setCategory] = useState("");
  const [coachId, setCoachId] = useState("");
  const [fixtureId, setFixtureId] = useState("");
  const [selectors, setSelectors] = useState<{ coaches: Array<{ id: string; label: string }>; matches: Array<{ id: string; label: string }> }>({ coaches: [], matches: [] });
  const [objectives, setObjectives] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState({ open: false, title: "", message: "" });
  const filters = ["stage", "interest", "priority", "overdue", "name"].map((key) => [key, params.get(key) ?? ""] as const);

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      setTenants(res.data ?? []);
      if (!tenantId && res.data?.[0]) setTenantId(res.data[0].id);
    }).catch(() => setTenants([]));
  }, [tenantId]);

  function load(id = tenantId) {
    if (!id) return;
    const search = new URLSearchParams({ tenantId: id });
    for (const [key, value] of filters) if (value) search.set(key, value);
    void api.get<Payload>(`/captacao/monitoring?${search.toString()}`).then((res) => setData(res.data)).catch((reason: Error) => setMessage(reason.message));
  }

  useEffect(() => { load(); }, [tenantId, params]);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<typeof selectors>(`/captacao/competitions/selectors?tenantId=${tenantId}`).then((res) => setSelectors(res.data ?? { coaches: [], matches: [] })).catch(() => setSelectors({ coaches: [], matches: [] }));
  }, [tenantId]);

  useEffect(() => {
    if (!selected) return;
    void api.get<typeof upcoming>(`/captacao/monitoring/${selected.id}/upcoming`).then((res) => setUpcoming(res.data ?? [])).catch(() => setUpcoming([]));
  }, [selected?.id]);

  async function move(row: Row, next: string) {
    try {
      await api.post(`/captacao/monitoring/${row.id}/stage`, { stage: next, reason: reason || null });
      setReason("");
      load();
    } catch (reason) {
      setFeedback({ open: true, title: "Transição recusada", message: reason instanceof Error ? reason.message : "Não foi possível mover." });
    }
  }

  function printReport() {
    const body = (data?.rows ?? []).map((row) => `<tr><td>${row.name}</td><td>${row.clubName ?? "Clube não informado"}</td><td>${label(row.stage)}</td><td>${row.displayAverage ?? "—"}</td><td>${row.matches}</td><td>${row.kinds.join(", ")}</td></tr>`).join("");
    printReportDocument(wrapPrintRootDocument({
      title: "Atletas monitorados",
      styles: "td,th{border-bottom:1px solid #ccc;padding:4px;text-align:left;font-size:11px}",
      headerHtml: "<strong>Atletas monitorados</strong>",
      metaHtml: "<p>A média usa a consolidação da competição: cada jogo tem o mesmo peso. Interesse interno não é acordo de representação.</p>",
      bodyHtml: `<table><thead><tr><th>Atleta</th><th>Clube</th><th>Etapa</th><th>Média</th><th>Jogos</th><th>Interesses</th></tr></thead><tbody>${body}</tbody></table>`,
      footerHtml: "<span>CUP360 · captação</span>",
      config: { ...DEFAULT_REPORT_PRINT_CONFIG, orientation: "landscape" },
    }));
  }

  async function download(kind: "csv" | "xlsx") {
    const search = new URLSearchParams({ tenantId });
    for (const [key, value] of filters) if (value) search.set(key, value);
    const res = await fetch(`/api/captacao/monitoring/export.${kind}?${search.toString()}`, { credentials: "include" });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `atletas-monitorados.${kind}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const categories = Array.isArray(data?.clubs.find((club) => club.id === targetClub)?.categories) ? data?.clubs.find((club) => club.id === targetClub)?.categories ?? [] : [];

  return (
    <Cup360PageShell actions={
      <>
        <NativeSelect value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
          {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
        </NativeSelect>
        <Button type="button" variant={view === "kanban" ? "default" : "outline"} onClick={() => setView("kanban")}>Kanban</Button>
        <Button type="button" variant={view === "tabela" ? "default" : "outline"} onClick={() => setView("tabela")}>Tabela</Button>
        <Button type="button" variant="outline" onClick={printReport}>PDF</Button>
        <Button type="button" variant="outline" onClick={() => void download("xlsx")}>XLSX</Button>
        <Button type="button" variant="outline" onClick={() => void download("csv")}>CSV</Button>
      </>
    }>
      {message ? <p className="text-sm text-amber-200">{message}</p> : null}
      {!!data?.preliminary?.length && <PageSection title="Monitoramento preliminar">
        {data.preliminary.map(row => <div key={row.id} className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b py-2 text-sm">
          <div className="min-w-0 break-words">
            {row.club} · {row.name} · Identificação pendente
            {row.reasons.map((reason, i) => <p key={i} className="text-muted-foreground">{reason}</p>)}
          </div>
          {row.fixtureId && <Button asChild variant="outline" className="min-h-11"><Link href={`/dashboard/futebol/captacao/competicoes/jogos/${row.fixtureId}?tab=avaliar`}>Abrir partida</Link></Button>}
        </div>)}
      </PageSection>}
      <PageSection title="Indicadores">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}`}><KpiCard label="Monitorados" value={data?.metrics.monitored ?? 0} /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&stage=identificado`}><KpiCard label="Identificados" value={data?.metrics.identified ?? 0} /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&stage=segunda_avaliacao`}><KpiCard label="Segunda avaliação" value={data?.metrics.secondEvaluation ?? 0} /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&stage=analise`}><KpiCard label="Análise" value={data?.metrics.review ?? 0} /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&interest=captacao_bcg`}><KpiCard label="Interesse BCG" value={data?.metrics.captacao ?? 0} hint="Pode coincidir com outro interesse" /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&interest=agenciamento`}><KpiCard label="Agenciamento" value={data?.metrics.agenciamento ?? 0} hint="Não é contrato" /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&interest=monitoramento_futuro`}><KpiCard label="Monitoramento futuro" value={data?.metrics.futuro ?? 0} /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&overdue=1`}><KpiCard label="Atrasos" value={data?.metrics.overdue ?? 0} /></Link>
          <Link href={`/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}&stage=encaminhado`}><KpiCard label="Na captação" value={data?.metrics.forwarded ?? 0} /></Link>
        </div>
      </PageSection>
      {view === "kanban" ? (
        <div className="flex gap-2 overflow-x-auto pb-2">
          {STAGES.map(([value, name]) => (
            <div key={value} className="min-w-[240px] rounded border border-border" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
              const id = event.dataTransfer.getData("text/plain");
              const row = data?.rows.find((item) => item.id === id);
              if (row) void move(row, value);
            }}>
              <p className="border-b border-border px-2 py-2 text-sm font-medium">{name} · {data?.rows.filter((row) => row.stage === value).length ?? 0}</p>
              <div className="flex max-h-[480px] flex-col gap-2 overflow-y-auto p-2">
                {data?.rows.filter((row) => row.stage === value).map((row) => (
                  <button key={row.id} type="button" draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", row.id)} onClick={() => { setSelected(row); setStage(row.stage); }} className={`rounded border p-2 text-left text-sm ${row.overdue ? "border-amber-500/40" : "border-border"}`}>
                    <p className="font-medium">{row.name}</p>
                    <p>{row.clubName ?? "Clube não informado"} · {row.position ?? "Posição não informada"}</p>
                    <p>{row.displayAverage ?? "Sem média"} · {row.matches} jogos · {row.evaluators} avaliadores{row.stars != null ? ` · ${row.stars.toFixed(2)}★` : ""}</p>
                    <p>{row.priority} · {row.kinds.join(", ") || "Sem interesse"}{row.overdue ? " · prazo vencido" : ""}</p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Table>
          <TableHeader><TableRow><TableHead>Atleta</TableHead><TableHead>Clube</TableHead><TableHead>Etapa</TableHead><TableHead>Média</TableHead><TableHead>Jogos</TableHead><TableHead>Interesses</TableHead><TableHead>Próxima ação</TableHead></TableRow></TableHeader>
          <TableBody>
            {data?.rows.map((row) => (
              <TableRow key={row.id} onClick={() => setSelected(row)}>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.clubName ?? "Clube não informado"}</TableCell>
                <TableCell>{label(row.stage)}{row.overdue ? " · atrasado" : ""}</TableCell>
                <TableCell>{row.displayAverage ?? "—"}</TableCell>
                <TableCell>{row.matches}</TableCell>
                <TableCell>{row.kinds.join(", ") || "—"}</TableCell>
                <TableCell>{row.nextAction ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {selected ? (
        <PageSection title={selected.name}>
          {Array.isArray(selected.history) && selected.history.filter(h => h?.action === "highlight" && h.fixtureId).map((h, i) =>
            <p key={i} className="break-words text-sm"><Link className="underline" href={`/dashboard/futebol/captacao/competicoes/jogos/${h.fixtureId}`}>
              Destaque da partida {h.at?.slice(0, 10)}</Link> · {h.reason || "Sem motivo informado"}</p>)}
          <p className="text-sm"><Link className="underline" href={`/dashboard/futebol/captacao/competicoes/atletas/${selected.athleteId}`}>Ficha e avaliações</Link></p>
          <div className="grid gap-2 sm:grid-cols-2">
            <NativeSelect value={stage || selected.stage} onChange={(event) => setStage(event.target.value)}>
              {STAGES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </NativeSelect>
            <Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motivo, obrigatório ao encerrar" className="h-11 text-foreground" />
            <Button type="button" className="min-h-11" onClick={() => void move(selected, stage || selected.stage)}>Registrar transição</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.post(`/captacao/monitoring/${selected.id}/archive`).then(() => load())}>Arquivar</Button>
            <NativeSelect value={interest} onChange={(event) => setInterest(event.target.value)}>
              <option value="captacao_bcg">Captação BCG</option>
              <option value="agenciamento">Potencial agenciamento</option>
              <option value="monitoramento_futuro">Monitoramento futuro</option>
            </NativeSelect>
            <NativeSelect value={targetClub} onChange={(event) => setTargetClub(event.target.value)}>
              <option value="">Clube de destino</option>
              {data?.clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
            </NativeSelect>
            <NativeSelect value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">Categoria</option>
              {categories.map((item) => <option key={item} value={item}>{item}</option>)}
            </NativeSelect>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.post(`/captacao/monitoring/${selected.id}/interests`, { interests: [{ kind: interest, targetTenantId: targetClub || null, targetCategory: category || null, justification: "Interesse interno" }] }).then(() => load())}>Salvar interesse</Button>
            <Input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Tarefa interna" className="h-11 text-foreground" />
            <Button type="button" variant="outline" className="min-h-11" disabled={!taskTitle.trim()} onClick={() => void api.post(`/captacao/monitoring/${selected.id}/tasks`, { title: taskTitle }).then(() => { setTaskTitle(""); load(); })}>Criar tarefa</Button>
            <NativeSelect value={coachId} onChange={(event) => setCoachId(event.target.value)}>
              <option value="">Treinador</option>
              {selectors.coaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.label}</option>)}
            </NativeSelect>
            <NativeSelect value={fixtureId} onChange={(event) => setFixtureId(event.target.value)}>
              <option value="">Jogo</option>
              {selectors.matches.map((match) => <option key={match.id} value={match.id}>{match.label}</option>)}
            </NativeSelect>
            <Input value={objectives} onChange={(event) => setObjectives(event.target.value)} placeholder="Objetivo da observação" className="h-11 text-foreground" />
            <Button type="button" variant="outline" className="min-h-11" disabled={!coachId || !fixtureId || !objectives.trim()} onClick={() => void api.post(`/captacao/monitoring/${selected.id}/second-evaluation`, { userId: coachId, fixtureId, objectives }).then(() => setFeedback({ open: true, title: "Segunda avaliação", message: "Pedido registrado. Nenhuma notificação foi enviada." })).catch((reason: Error) => setFeedback({ open: true, title: "Não foi possível pedir", message: reason.message }))}>Pedir segunda avaliação</Button>
            <Button type="button" className="min-h-11" disabled={!targetClub} onClick={() => void api.post(`/captacao/monitoring/${selected.id}/handoff`, { targetTenantId: targetClub, targetCategory: category || null }).then(() => { load(); setFeedback({ open: true, title: "Captação", message: "Encaminhado no prospecto existente, sem aprovar admissão." }); })}>Encaminhar para captação</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.post(`/captacao/monitoring/${selected.id}/safeguards`, { guardianAuthorization: "registrada" }).then(() => load())}>Registrar autorização do responsável</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.post(`/captacao/monitoring/${selected.id}/safeguards`, { guardianAuthorization: "nao_se_aplica", legalStatus: "pendente" }).then(() => load())}>Marcar que autorização não se aplica</Button>
          </div>
          <p className="text-sm">Jurídico {selected.legalStatus} · autorização {selected.guardianAuthorization}. Interesse interno não gera contato nem contrato.</p>
          {upcoming.map((match) => <p key={match.fixtureId} className="text-sm">{match.competition} · {match.dateLabel ?? "Data não publicada"} {match.timeLabel ?? ""} · {match.opponent} · avaliadores {match.evaluators.filter(Boolean).join(", ") || "nenhum"} · {match.participation === "confirmado" ? "na súmula" : "participação não confirmada"}</p>)}
          {selected.tasks.map((task) => <p key={task.id} className="text-sm">{task.title} · {task.status}{task.deadlineAt ? ` · ${task.deadlineAt.slice(0, 10)}` : ""}</p>)}
        </PageSection>
      ) : null}
      <FeedbackModal open={feedback.open} onOpenChange={(open) => setFeedback((current) => ({ ...current, open }))} title={feedback.title} message={feedback.message} />
    </Cup360PageShell>
  );
}

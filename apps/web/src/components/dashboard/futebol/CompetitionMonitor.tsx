"use client";

import { todayBrazil } from "@/lib/competition-center-metrics";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { isLive, classifyMatchTransmission, type BroadcastInfo } from "@/lib/match-transmission";
import { kickoffLabels } from "@/lib/coverage-rotation";
import type { Substitution } from "./CompetitionCalendar";
import { CopinhaLibrary } from "./CopinhaLibrary";
import { ClubCrest } from "./competition-center/ClubCrest";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
type EventInfo = { id: string; name: string; sourceKey: string; tenantId: string };
type Assignment = {
  notice?: { scheduleChange?: { before: string; after: string; announcementId?: string } } | null;
  replay?: boolean;
  substitution?: Substitution | null;
  evaluated: Array<{ id: string; name: string; status: string }>;
  highlighted: Array<{ id: string; name: string }>;
  id: string;
  status: string;
  deadlineAt?: string | null;
  objectives?: string | null;
  evaluatedCount?: number;
  remainingCount?: number;
  targetAthlete?: { id: string; name: string } | null;
  fixture: BroadcastInfo & {
    id: string;
    matchNumber?: string | null;
    city?: string;
    round?: number;
    phase?: string;
    status?: string;
    venue?: string | null;
    dateLabel?: string | null;
    timeLabel?: string | null;
    homeLabel?: string | null;
    awayLabel?: string | null;
    homeClub?: { name: string; crestUrl?: string | null } | null;
    awayClub?: { name: string; crestUrl?: string | null } | null;
    group?: { name?: string | null } | null;
    competition: EventInfo;
    kickoffAt?: string | null;
  };
};

function assignmentLabel(status: string) {
  if (status === "pending") return "Pendente";
  if (status === "in_progress") return "Em avaliação";
  if (status === "completed") return "Concluída";
  if (status === "reopened") return "Reaberta para revisão";
  return status;
}

function actionLabel(status: string) {
  if (status === "in_progress" || status === "reopened") return "Continuar avaliação";
  if (status === "completed") return "Avaliação concluída";
  return "Iniciar avaliação";
}

const FILTERS = [
  ["all", "Todos"],
  ["upcoming", "Próximos"],
  ["today", "Hoje"],
  ["in_progress", "Em avaliação"],
  ["pending", "Pendentes"],
  ["completed", "Concluídos"],
  ["replay", "Reprises pendentes"],
] as const;


function ReplacementRequest({ item, refresh }: { item: Assignment; refresh: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (item.substitution?.state === "requested") return <p role="status">Substituição solicitada</p>;
  if (item.substitution?.state === "approved") return <p role="status">Aprovada · aguardando novo avaliador</p>;
  return <div className="text-sm">
    {item.substitution?.state === "rejected" && <p>Solicitação recusada</p>}
    <details>
    <summary className="min-h-11 cursor-pointer py-3">Solicitar substituição</summary>
    <form className="space-y-2" onSubmit={async e => {
      e.preventDefault();
      if (busy || !reason.trim()) return;
      setBusy(true);
      try {
        await api.post(`/captacao/competitions/assignments/${item.id}/substitution`, { action: "request", reason: reason.trim() });
        refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Não foi possível enviar a solicitação.");
      } finally { setBusy(false); }
    }}>
      <label>Motivo<Input required value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></label>
      <Button className="min-h-11" disabled={busy || !reason.trim()}>Enviar solicitação</Button>
      {error && <p role="alert">{error}</p>}
    </form>
  </details></div>;
}

function ScheduleUpdate({ item }: { item: Assignment }) {
  const change = item.notice?.scheduleChange;
  if (!change?.announcementId) return null;
  return <p className="text-sm text-amber-600">
    Agenda alterada · Antes {change.before} · Agora {change.after}{" "}
    <Link className="underline" href={`/dashboard/futebol/captacao/competicoes/jogos/${item.fixture.id}`}>Abrir partida</Link>
  </p>;
}

function MatchActions({ item, refresh }: { item: Assignment; refresh: () => void }) {
  const game = item.fixture;
  const view = classifyMatchTransmission({ ...game, myReplay: item.replay });
  const href = `/dashboard/futebol/captacao/competicoes/jogos/${game.id}`;
  const completed = item.status === "completed";
  const started = item.status === "in_progress" || item.status === "reopened";
  return <div className="flex min-w-0 flex-col gap-1 sm:w-56">
    {view.recording && view.externalUrl && <p className="text-sm text-emerald-600">{view.label}</p>}
    {!completed && game.competition.sourceKey === "fpf:copinha-sil:2027" && <Button className="min-h-11" asChild>
      <Link href={href + "?tab=avaliar" + (view.externalUrl ? "&view=assistir" : "") + (item.replay ? "&replay=1" : "")}>Avaliar por camisa</Link>
    </Button>}
    {!completed && view.externalUrl && <>
      {!view.recording && (game.competition.sourceKey !== "fpf:copinha-sil:2027" || isLive(game)) && <Button variant="outline" className="min-h-11" asChild>
        <a target="_blank" rel="noreferrer" href={view.externalUrl}>Assistir ao vivo</a>
      </Button>}
      <Button className="min-h-11" asChild>
        <Link href={href + "?view=assistir&tab=avaliar"}>{view.recording ? "Assistir posteriormente" : "Assistir e avaliar"}</Link>
      </Button>
    </>}
    {!completed && !view.externalUrl && <p className="py-2 text-sm text-muted-foreground">{view.label}</p>}
    <Button variant="outline" className="min-h-11" asChild>
      <Link href={href + (started && view.externalUrl ? "?view=assistir&tab=avaliar" : "?tab=avaliar")}>{actionLabel(item.status)}</Link>
    </Button>
    {!completed && game.competition.sourceKey === "fpf:copinha-sil:2027" && <ReplacementRequest item={item} refresh={refresh} />}
  </div>;
}

export function AssignedMatches({ inboxTenant, tenantId, competition }: { inboxTenant?: string; tenantId?: string; competition?: EventInfo }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (inboxTenant !== undefined) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [inboxTenant]);
  const [eventId, setEventId] = useState("");
  const [revision, setRevision] = useState(0);
  const [mine, setMine] = useState<Assignment[] | null>(null);
  const [matchFilter, setMatchFilter] = useState("all");
  const [mineError, setMineError] = useState(false);
  const refresh = () => setRevision(v => v + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setMine(null);
    setMineError(false);
    void api.get<Assignment[]>("/captacao/competitions/mine", { signal })
      .then(({ data }) => { if (!signal.aborted) setMine(tenantId ? data.filter(m => m.fixture.competition.tenantId === tenantId) : data); })
      .catch(() => { if (!signal.aborted) setMineError(true); });
    return () => controller.abort();
  }, [revision, tenantId]);

  if (mineError) return <Button variant="outline" onClick={refresh}>Falha ao abrir meus jogos. Tentar novamente</Button>;
  if (!mine) return <p role="status">Buscando jogos designados…</p>;
  if (inboxTenant !== undefined) {
    const pending = mine.filter(m => m.status !== "completed" && m.fixture.competition.tenantId === inboxTenant);
    return pending.length ? (
      <section className="space-y-2 rounded-xl border border-border p-4">
        <h3 className="font-semibold">Jogos designados para avaliação</h3>
        {pending.map(item => {
          const { id, fixture, targetAthlete } = item;
          return <div key={id}>
          <ScheduleUpdate item={item} />
          <Link className="flex min-h-11 items-center text-sm text-primary underline"
            href={`/dashboard/futebol/captacao/competicoes/jogos/${fixture.id}?view=assistir&tab=avaliar`}>
            {kickoffLabels(fixture).date?.split("-").reverse().join("/")} {kickoffLabels(fixture).time} · {fixture.homeLabel} × {fixture.awayLabel}
            {targetAthlete && " · Observar " + targetAthlete.name}
          </Link>
          </div>;
        })}
      </section>
    ) : null;
  }
  const events = new Map(mine.map(a => [a.fixture.competition.id, a.fixture.competition]));
  const event = competition ?? events.get(eventId) ?? mine[0]?.fixture.competition;
  const all = mine.filter(a => a.fixture.competition.id === event?.id).sort((a, b) =>
    (a.fixture.kickoffAt ? Date.parse(a.fixture.kickoffAt) : Infinity) -
    (b.fixture.kickoffAt ? Date.parse(b.fixture.kickoffAt) : Infinity));
  const next = all.find(a => a.status !== "completed" && a.fixture.status === "scheduled" &&
    a.fixture.kickoffAt && Date.parse(a.fixture.kickoffAt) > now);
  const nextKickoff = next && kickoffLabels(next.fixture);
  const minutes = next ? Math.ceil((Date.parse(next.fixture.kickoffAt!) - now) / 60000) : 0;
  const done = all.filter(a => a.status === "completed").length;
  const athletes = new Map(all.flatMap(a => a.evaluated.map(p => [p.id, p.name] as const)));
  const highlights = new Map(all.flatMap(a => a.highlighted.map(p => [p.id, p.name] as const)));
  const today = todayBrazil();
  const visible = (a: Assignment, filter: string) => {
    if (filter === "today") return kickoffLabels(a.fixture).date === today;
    if (filter === "replay") return !!a.replay && a.status !== "completed";
    if (filter === "upcoming") return a.status !== "completed" && (!a.fixture.kickoffAt || Date.parse(a.fixture.kickoffAt) >= now);
    if (filter === "pending") return a.status !== "completed";
    if (filter === "in_progress") return a.status === "in_progress" || a.status === "reopened";
    return filter === "all" || filter === a.status;
  };
  const personal = <>
      <PageSection title={event ? (event.sourceKey === "fpf:copinha-sil:2027" ? "Minha Copinha" : "Minha " + event.name) : "Meus jogos"}>
        <div className="mb-3 flex flex-wrap gap-2">
        <NativeSelect className="max-w-xs" aria-label="Filtrar meus jogos" value={matchFilter} onChange={(event) => setMatchFilter(event.target.value)}>
          {FILTERS.map(([value, label]) => <option key={value} value={value}>{label} ({all.filter(a => visible(a, value)).length})</option>)}
        </NativeSelect>
        </div>
        {all.length > 0 && <div className="mb-3 space-y-2 text-sm">
          {next && nextKickoff && <div className="rounded-lg border border-border p-3">
            <p className="font-semibold">Próximo jogo · em {Math.floor(minutes / 60)}h {minutes % 60}min</p>
            <p>{next.fixture.homeLabel} × {next.fixture.awayLabel} · {nextKickoff.date?.split("-").reverse().join("/")} às {nextKickoff.time} (Brasília) · {next.replay ? "Reprise planejada" : "Ao vivo"}</p>
          </div>}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <button type="button" className="text-left" onClick={() => setMatchFilter("today")}><KpiCard label="Hoje" value={all.filter(a => visible(a, "today")).length} /></button>
            <button type="button" className="text-left" onClick={() => setMatchFilter("replay")}><KpiCard label="Reprises pendentes" value={all.filter(a => visible(a, "replay")).length} /></button>
            <button type="button" className="text-left" onClick={() => setMatchFilter("pending")}><KpiCard label="Avaliações pendentes" value={all.length - done} /></button>
            <button type="button" className="text-left" onClick={() => setMatchFilter("completed")}><KpiCard label="Avaliações concluídas" value={done + "/" + all.length} hint={Math.round(100 * done / all.length) + "%"} /></button>
          </div>
          <progress className="w-full accent-violet-500" aria-label="Progresso da cobertura" value={done} max={all.length} />
          {[...new Set(all.map(a => a.fixture.round))].map(round => <p key={round ?? 0}>
            {round ? "Rodada " + round : "Sem rodada"} · {[...new Set(all.filter(a => a.fixture.round === round)
              .map(a => a.fixture.group?.name ?? "Sem grupo"))].join(", ")}
          </p>)}
          <details><summary className="cursor-pointer">Atletas com nota ({athletes.size})</summary>{[...athletes.values()].join(", ") || "—"}</details>
          <p>Talentos destacados ({highlights.size}) · {[...highlights.values()].join(", ") || "—"}</p>
        </div>}
        {all.some(a => visible(a, matchFilter)) ? all.filter(a => visible(a, matchFilter))
          .sort((a,b) => Number(visible(b, "today")) - Number(visible(a, "today"))).map((item) => (
          <div key={item.id} className="mb-2 flex flex-col gap-2 rounded border border-border p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <ScheduleUpdate item={item} />
              <p className="font-medium">{item.fixture.matchNumber && "#" + item.fixture.matchNumber + " · "}{visible(item, "today") ? "Hoje · " : ""}{kickoffLabels(item.fixture).date?.split("-").reverse().join("/") ?? "Sem data"} · {kickoffLabels(item.fixture).time ?? "Horário pendente"} (Brasília)</p>
              <p className="flex flex-wrap items-center gap-1 py-2 font-semibold">
                <ClubCrest url={item.fixture.homeClub?.crestUrl} />{item.fixture.homeLabel ?? item.fixture.homeClub?.name ?? "A definir"} ×
                <ClubCrest url={item.fixture.awayClub?.crestUrl} />{item.fixture.awayLabel ?? item.fixture.awayClub?.name ?? "A definir"}
              </p>
              <p>{item.fixture.group?.name ?? item.fixture.phase} {item.fixture.round && " · Rodada " + item.fixture.round} · {item.fixture.city} {item.fixture.venue}</p>
              <p>{item.replay ? "Reprise planejada" : "Cobertura ao vivo"} · {item.fixture.broadcaster || "Emissora a definir"} · {assignmentLabel(item.status)}</p>
              {item.evaluated.map(p => <p key={p.id}>{p.name} · {p.status === "completed" ? "Avaliação salva" : "Rascunho com nota"}</p>)}
              <p>Avaliados {item.evaluatedCount ?? 0} · Restantes {item.remainingCount ?? 0}{item.deadlineAt ? ` · prazo ${new Date(item.deadlineAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}</p>
              {item.targetAthlete ? <p>Observar {item.targetAthlete.name}{item.objectives ? ` · ${item.objectives}` : ""}</p> : null}
            </div>
            <MatchActions item={item} refresh={refresh} />
          </div>
        )) : <p className="text-sm text-muted-foreground">Nenhum jogo neste filtro.</p>}
      </PageSection>
    </>;
  return <>
        <div className="mb-3 flex flex-wrap gap-2">
        {!competition && events.size > 1 && <NativeSelect className="max-w-sm" aria-label="Competição" value={event?.id ?? ""} onChange={e => { setEventId(e.target.value); setMatchFilter("all"); }}>
          {[...events.values()].map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>}
        </div>
    {event?.sourceKey === "fpf:copinha-sil:2027" ?
      <CopinhaLibrary key={event.id} id={event.id}>{personal}</CopinhaLibrary> : personal}
  </>;
}

export function MonitoringActivation({ tenantId, refresh }: { tenantId: string; refresh: () => void }) {
  const [coaches, setCoaches] = useState<Array<{ id: string; label: string }>>([]);
  const [internal, setInternal] = useState<Array<{ competition: string; season: number; category: string; matches: number }>>([]);
  const [manualName, setManualName] = useState("");
  const [manualSeason, setManualSeason] = useState(String(new Date().getFullYear()));
  const [activationCoordinatorId, setActivationCoordinatorId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    Promise.all([
      api.get<{ coaches: typeof coaches }>(`/captacao/competitions/selectors?tenantId=${tenantId}`, { signal }),
      api.get<typeof internal>(`/captacao/competitions/internal?tenantId=${tenantId}`, { signal }),
    ]).then(([people, list]) => {
      if (signal.aborted) return;
      setCoaches(people.data.coaches);
      setInternal(list.data);
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [tenantId, revision]);

  async function activate(row?: typeof internal[number]) {
    setBusy(true);
    const common = { tenantId, ...(activationCoordinatorId ? { coordinatorUserId: activationCoordinatorId } : {}) };
    try {
      if (row) {
        await api.post("/captacao/competitions/enable-internal", { ...common, competition: row.competition, season: row.season, scope: "both" });
      } else {
        await api.post("/captacao/competitions/manual", { ...common, name: manualName.trim(), season: manualSeason.trim() });
        setManualName("");
      }
      setMessage(row ? "Monitoramento ativado." : "Competição manual registrada, sem verificação da federação.");
      refresh();
    } catch {
      setMessage("Falha ao ativar. Confira os dados e tente novamente.");
    } finally { setBusy(false); }
  }
  return (
    <details className="rounded-xl border border-border p-3">
      <summary className="cursor-pointer py-3 font-semibold">Ativar monitoramento de atletas</summary>
      {failed && <Button variant="outline" onClick={() => setRevision(v => v + 1)}>Falha ao buscar opções. Tentar novamente</Button>}
      <fieldset disabled={busy} className="space-y-2">
        <label className="mb-2 block text-sm" htmlFor="activation-coordinator">Coordenador responsável (opcional)</label>
        <NativeSelect id="activation-coordinator" value={activationCoordinatorId} onChange={(event) => setActivationCoordinatorId(event.target.value)} className="mb-2 max-w-md">
          <option value="">Sem coordenador</option>
          {coaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.label}</option>)}
        </NativeSelect>
        {activationCoordinatorId ? null : <p className="mb-3 text-sm text-muted-foreground">O monitoramento poderá ser ativado agora. O coordenador responsável poderá ser definido posteriormente.</p>}
        {internal.map((row) => (
          <div key={`${row.season}-${row.competition}-${row.category}`} className="flex flex-col gap-2 rounded border border-border p-2 text-sm sm:flex-row sm:items-center">
            <p className="flex-1">{row.competition} · {row.season} · {row.category} · {row.matches} jogos já importados</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void activate(row)}>Ativar monitoramento de atletas</Button>
          </div>
        ))}
        <div className="mt-3 flex flex-wrap gap-2">
          <Input value={manualName} onChange={(event) => setManualName(event.target.value)} placeholder="Competição manual" className="h-11 max-w-xs text-foreground" />
          <Input value={manualSeason} onChange={(event) => setManualSeason(event.target.value)} placeholder="Temporada" className="h-11 w-28 text-foreground" />
          <Button type="button" variant="outline" className="min-h-11" disabled={!manualName.trim() || !manualSeason.trim()} onClick={() => void activate()}>Registrar competição manual</Button>
        </div>
      </fieldset>
      {message && <p role="status">{message}</p>}
    </details>
  );
}

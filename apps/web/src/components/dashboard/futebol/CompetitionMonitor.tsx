"use client";

import { todayBrazil } from "@/lib/competition-center-metrics";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { broadcastLabel } from "@/lib/match-transmission";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
type EventInfo = { id: string; name: string; sourceKey: string; tenantId: string };
type Assignment = {
  replay?: boolean;
  evaluated: Array<{ id: string; name: string; status: string }>;
  highlighted: Array<{ id: string; name: string }>;
  id: string;
  status: string;
  deadlineAt?: string | null;
  objectives?: string | null;
  evaluatedCount?: number;
  remainingCount?: number;
  targetAthlete?: { id: string; name: string } | null;
  fixture: {
    id: string;
    matchNumber?: string | null;
    broadcaster?: string;
    broadcastStatus?: "linked" | "unavailable" | "missing";
    transmissionUrl?: string | null;
    city?: string;
    round?: number;
    phase?: string;
    status?: string;
    venue?: string | null;
    dateLabel?: string | null;
    timeLabel?: string | null;
    homeLabel?: string | null;
    awayLabel?: string | null;
    homeClub?: { name: string } | null;
    awayClub?: { name: string } | null;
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
  if (status === "completed") return "Ver avaliação";
  return "Iniciar avaliação";
}

const FILTERS = [
  ["all", "Todos"],
  ["upcoming", "Próximos"],
  ["today", "Hoje"],
  ["in_progress", "Em avaliação"],
  ["pending", "Pendentes"],
  ["completed", "Concluídos"],
] as const;


export function AssignedMatches({ inboxTenant, tenantId, competition }: { inboxTenant?: string; tenantId?: string; competition?: EventInfo }) {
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
        {pending.map(({ id, fixture, targetAthlete }) => (
          <Link key={id} className="flex min-h-11 items-center text-sm text-primary underline"
            href={`/dashboard/futebol/captacao/competicoes/jogos/${fixture.id}?view=assistir&tab=avaliar`}>
            {fixture.dateLabel} {fixture.timeLabel} · {fixture.homeLabel} × {fixture.awayLabel}
            {targetAthlete && " · Observar " + targetAthlete.name}
          </Link>
        ))}
      </section>
    ) : null;
  }
  const events = new Map(mine.map(a => [a.fixture.competition.id, a.fixture.competition]));
  const event = competition ?? events.get(eventId) ?? mine[0]?.fixture.competition;
  const all = mine.filter(a => a.fixture.competition.id === event?.id).sort((a, b) =>
    (a.fixture.round ?? Infinity) - (b.fixture.round ?? Infinity) ||
    (a.fixture.dateLabel ?? "9999").localeCompare(b.fixture.dateLabel ?? "9999") ||
    (a.fixture.timeLabel ?? "99").localeCompare(b.fixture.timeLabel ?? "99"));
  const done = all.filter(a => a.status === "completed").length;
  const athletes = new Map(all.flatMap(a => a.evaluated.map(p => [p.id, p.name] as const)));
  const highlights = new Map(all.flatMap(a => a.highlighted.map(p => [p.id, p.name] as const)));
  const today = todayBrazil();
  const visible = (a: Assignment, filter: string) => {
    if (filter === "today") return a.fixture.dateLabel === today;
    if (filter === "upcoming") return a.status !== "completed" && (!a.fixture.kickoffAt || Date.parse(a.fixture.kickoffAt) >= Date.now());
    if (filter === "pending") return a.status !== "completed";
    if (filter === "in_progress") return a.status === "in_progress" || a.status === "reopened";
    return filter === "all" || filter === a.status;
  };
  return (
      <PageSection title={event ? (event.sourceKey === "fpf:copinha-sil:2027" ? "Minha Copinha" : "Minha " + event.name) : "Meus jogos"}>
        <div className="mb-3 flex flex-wrap gap-2">
        {!competition && events.size > 1 && <NativeSelect className="max-w-sm" aria-label="Competição" value={event?.id ?? ""} onChange={e => { setEventId(e.target.value); setMatchFilter("all"); }}>
          {[...events.values()].map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>}
        <NativeSelect className="max-w-xs" aria-label="Filtrar meus jogos" value={matchFilter} onChange={(event) => setMatchFilter(event.target.value)}>
          {FILTERS.map(([value, label]) => <option key={value} value={value}>{label} ({all.filter(a => visible(a, value)).length})</option>)}
        </NativeSelect>
        </div>
        {all.length > 0 && <div className="mb-3 space-y-2 text-sm">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <KpiCard label="Hoje" value={all.filter(a => visible(a, "today")).length} />
            <KpiCard label="Próximos" value={all.filter(a => visible(a, "upcoming")).length} />
            <KpiCard label="Avaliações pendentes" value={all.length - done} />
            <KpiCard label="Partidas concluídas" value={done + "/" + all.length} hint={Math.round(100 * done / all.length) + "%"} />
          </div>
          {[...new Set(all.map(a => a.fixture.round))].map(round => <p key={round ?? 0}>
            {round ? "Rodada " + round : "Sem rodada"} · {[...new Set(all.filter(a => a.fixture.round === round)
              .map(a => a.fixture.group?.name ?? "Sem grupo"))].join(", ")}
          </p>)}
          <details><summary className="cursor-pointer">Atletas com nota ({athletes.size})</summary>{[...athletes.values()].join(", ") || "—"}</details>
          <p>Talentos destacados ({highlights.size}) · {[...highlights.values()].join(", ") || "—"}</p>
        </div>}
        {all.some(a => visible(a, matchFilter)) ? all.filter(a => visible(a, matchFilter)).map((item) => (
          <div key={item.id} className="flex flex-col gap-2 rounded border border-border p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{item.fixture.competition.name}</p>
              <p>{item.fixture.matchNumber && "#" + item.fixture.matchNumber + " · "}{item.fixture.homeLabel ?? item.fixture.homeClub?.name ?? "A definir"} × {item.fixture.awayLabel ?? item.fixture.awayClub?.name ?? "A definir"}</p>
              <p>{item.fixture.round && "Rodada " + item.fixture.round + " · "}{item.fixture.city} · {broadcastLabel(item.fixture)}</p>
              {item.replay && <strong>Assistir à reprise</strong>}
              {item.evaluated.map(p => <p key={p.id}>{p.name} · {p.status === "completed" ? "Avaliação salva" : "Rascunho com nota"}</p>)}
              <p className="text-muted-foreground">
                {item.fixture.group?.name ?? item.fixture.phase ?? "Fase não informada"} · {item.fixture.dateLabel ?? "Data não publicada"} {item.fixture.timeLabel ?? ""} · {item.fixture.venue ?? "Local não publicado"} · {item.fixture.status ?? "agendado"} · {assignmentLabel(item.status)}
              </p>
              <p>Avaliados {item.evaluatedCount ?? 0} · Restantes {item.remainingCount ?? 0}{item.deadlineAt ? ` · prazo ${item.deadlineAt.slice(0, 10)}` : ""}</p>
              {item.targetAthlete ? <p>Observar {item.targetAthlete.name}{item.objectives ? ` · ${item.objectives}` : ""}</p> : null}
            </div>
            <Button type="button" className="min-h-11" asChild>
              <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${item.fixture.id}?view=assistir&tab=avaliar`}>Assistir e avaliar</Link>
            </Button>
            <Button type="button" variant="outline" className="min-h-11" asChild>
              <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${item.fixture.id}?tab=avaliar`}>{actionLabel(item.status)}</Link>
            </Button>
          </div>
        )) : <p className="text-sm text-muted-foreground">Nenhum jogo neste filtro.</p>}
      </PageSection>
  );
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

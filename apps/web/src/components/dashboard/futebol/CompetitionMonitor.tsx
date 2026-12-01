"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Competition = {
  id: string;
  name: string;
  season: string;
  lastSyncAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string | null;
  sourceUrl?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
  _count?: { groups: number; clubs: number; fixtures: number };
};

type Detail = Competition & {
  fixtureListAvailable: boolean;
  liveScoreFeed: boolean;
  coordinatorUserId?: string | null;
  groups: Array<{ id: string; name: string; city: string | null; clubs: Array<{ id: string; name: string; state: string | null }> }>;
  fixtures: Array<{
    id: string;
    phase: string;
    status: string;
    dateLabel?: string | null;
    timeLabel?: string | null;
    venue?: string | null;
    homeLabel?: string | null;
    awayLabel?: string | null;
    homeScore?: number | null;
    awayScore?: number | null;
    sourceUrl?: string | null;
    assignments: Array<{ id: string; userId: string; status: string; deadlineAt?: string | null }>;
  }>;
};

type Assignment = {
  id: string;
  status: string;
  deadlineAt?: string | null;
  objectives?: string | null;
  evaluatedCount?: number;
  remainingCount?: number;
  targetAthlete?: { id: string; name: string } | null;
  fixture: {
    id: string;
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
    competition: { name: string };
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
  ["upcoming", "Próximos"],
  ["today", "Hoje"],
  ["in_progress", "Em avaliação"],
  ["pending", "Pendentes"],
  ["completed", "Concluídos"],
] as const;

export function CompetitionMonitor() {
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState("");
  const [rows, setRows] = useState<Competition[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [mine, setMine] = useState<Assignment[]>([]);
  const [matchFilter, setMatchFilter] = useState("upcoming");
  const [summary, setSummary] = useState<Array<{ fixtureId: string; home: string; away: string; coaches: Array<{ id: string; name: string | null; status: string }>; bands: Record<string, number> }>>([]);
  const [reopen, setReopen] = useState<{ fixtureId: string; userId: string; name: string } | null>(null);
  const [message, setMessage] = useState("");
  const [fixtureId, setFixtureId] = useState("");
  const [coachId, setCoachId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [coaches, setCoaches] = useState<Array<{ id: string; label: string }>>([]);
  const [internal, setInternal] = useState<Array<{ competition: string; season: number; category: string; matches: number }>>([]);
  const [manualName, setManualName] = useState("");
  const [manualSeason, setManualSeason] = useState("2027");
  const [planDate, setPlanDate] = useState("");
  const [plan, setPlan] = useState<Array<{ id: string; competition: string; home: string | null; away: string | null; time: string | null; venue: string | null; evaluators: number; unassigned: boolean }>>([]);
  const [readiness, setReadiness] = useState<Array<{ id: string; name: string; season: string; origin: string; teams: number; groups: number; fixtures: number; unassigned: number; evaluations: number; syncEnabled: boolean; fixturesPending: boolean; monitoringStatus?: string; coordinatorStatus?: string }>>([]);
  const [activationCoordinatorId, setActivationCoordinatorId] = useState("");
  const [managedCoordinatorId, setManagedCoordinatorId] = useState("");

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      const list = res.data ?? [];
      setTenants(list);
      if (list[0]) setTenantId(list[0].id);
    }).catch(() => setTenants([]));
    void api.get<Assignment[]>(`/captacao/competitions/mine?filter=${matchFilter}`).then((res) => setMine(res.data ?? [])).catch(() => setMine([]));
  }, [matchFilter]);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Competition[]>(`/captacao/competitions?tenantId=${tenantId}`).then((res) => {
      setRows(res.data ?? []);
      if (res.data?.[0]) setSelectedId(res.data[0].id);
    }).catch(() => setRows([]));
    void api.get<{ coaches: Array<{ id: string; label: string }> }>(`/captacao/competitions/selectors?tenantId=${tenantId}`).then((res) => setCoaches(res.data?.coaches ?? [])).catch(() => setCoaches([]));
    void api.get<typeof internal>(`/captacao/competitions/internal?tenantId=${tenantId}`).then((res) => setInternal(res.data ?? [])).catch(() => setInternal([]));
  }, [tenantId]);

  useEffect(() => {
    if (!selectedId) return;
    void api.get<Detail>(`/captacao/competitions/${selectedId}`).then((res) => {
      setDetail(res.data);
      setManagedCoordinatorId(res.data?.coordinatorUserId ?? "");
    }).catch(() => setDetail(null));
    void api.get<typeof summary>(`/captacao/competitions/${selectedId}/evaluation-summary`).then((res) => setSummary(res.data ?? [])).catch(() => setSummary([]));
  }, [selectedId]);

  async function sync() {
    const res = await api.post<{ groups: number; clubs: number; fixtureListAvailable: boolean }>("/captacao/competitions/sync-groups", { tenantId });
    setMessage(`Boletim aplicado: ${res.data.groups} grupos e ${res.data.clubs} clubes. Tabela de jogos ainda não publicada pela FPF.`);
    const list = await api.get<Competition[]>(`/captacao/competitions?tenantId=${tenantId}`);
    setRows(list.data ?? []);
    if (list.data?.[0]) setSelectedId(list.data[0].id);
  }

  return (
    <Cup360PageShell
      actions={
        <>
          <NativeSelect value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
            {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
          </NativeSelect>
          <Button type="button" onClick={() => void sync()} disabled={!tenantId}>Sincronizar boletim</Button>
          <Button type="button" variant="outline" asChild>
            <Link href="/dashboard/futebol/captacao/competicoes/ranking">Ranking de talentos</Link>
          </Button>
        </>
      }
    >
      <PageSection title="Competições">
        <div className="flex flex-wrap gap-2">
          {rows.map((row) => (
            <Button key={row.id} type="button" variant={row.id === selectedId ? "default" : "outline"} onClick={() => setSelectedId(row.id)}>
              {row.name}
            </Button>
          ))}
        </div>
        {detail ? (
          <div className="mt-3 space-y-1 text-sm">
            <p>Temporada {detail.season} · {detail.startsOn?.slice(0, 10)} a {detail.endsOn?.slice(0, 10)}</p>
            <p>Fonte {detail.lastSyncStatus ?? "ainda não sincronizada"} {detail.lastSyncAt ? `· ${detail.lastSyncAt.slice(0, 16).replace("T", " ")}` : ""}</p>
            {detail.sourceUrl ? <a className="text-primary underline" href={detail.sourceUrl} target="_blank" rel="noreferrer">Documento oficial</a> : null}
            <p>{detail.fixtureListAvailable ? "Tabela importada." : "A FPF ainda não publicou a tabela de 2027 neste canal."} Placar ao vivo oficial: não verificado.</p>
            {detail.lastSyncError ? <p className="text-amber-200">{detail.lastSyncError}</p> : null}
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">Nenhuma competição neste clube.</p>}
        {message ? <p className="mt-2 text-sm">{message}</p> : null}
      </PageSection>

      <PageSection title="Meus jogos" action={
        <NativeSelect value={matchFilter} onChange={(event) => setMatchFilter(event.target.value)}>
          {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </NativeSelect>
      }>
        {mine.length ? mine.map((item) => (
          <div key={item.id} className="flex flex-col gap-2 rounded border border-border p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{item.fixture.competition.name}</p>
              <p>{item.fixture.homeClub?.name ?? item.fixture.homeLabel ?? "A definir"} x {item.fixture.awayClub?.name ?? item.fixture.awayLabel ?? "A definir"}</p>
              <p className="text-muted-foreground">
                {item.fixture.group?.name ?? item.fixture.phase ?? "Fase não informada"} · {item.fixture.dateLabel ?? "Data não publicada"} {item.fixture.timeLabel ?? ""} · {item.fixture.venue ?? "Local não publicado"} · {item.fixture.status ?? "agendado"} · {assignmentLabel(item.status)}
              </p>
              <p>Avaliados {item.evaluatedCount ?? 0} · Restantes {item.remainingCount ?? 0}{item.deadlineAt ? ` · prazo ${item.deadlineAt.slice(0, 10)}` : ""}</p>
              {item.targetAthlete ? <p>Observar {item.targetAthlete.name}{item.objectives ? ` · ${item.objectives}` : ""}</p> : null}
            </div>
            <Button type="button" className="min-h-11" asChild>
              <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${item.fixture.id}`}>{actionLabel(item.status)}</Link>
            </Button>
          </div>
        )) : <p className="text-sm text-muted-foreground">Nenhum jogo neste filtro.</p>}
      </PageSection>

      <PageSection title="Grupos e clubes">
        <div className="grid gap-3 md:grid-cols-2">
          {detail?.groups.map((group) => (
            <div key={group.id} className="rounded border border-border p-2">
              <p className="font-medium">{group.name} · {group.city}</p>
              {group.clubs.map((club) => <p key={club.id} className="text-sm">{club.name} {club.state}</p>)}
            </div>
          ))}
        </div>
      </PageSection>

      <PageSection title="Calendário">
        {detail?.fixtures.length ? detail.fixtures.map((fixture) => (
          <button key={fixture.id} type="button" className="block w-full rounded border border-border p-2 text-left text-sm" onClick={() => setFixtureId(fixture.id)}>
            <span>{fixture.phase === "knockout" ? "Mata-mata" : "Fase de grupos"} · {fixture.status}</span>
            <span className="mt-1 block">{fixture.homeLabel ?? "A definir"} x {fixture.awayLabel ?? "A definir"}</span>
            <span className="block text-muted-foreground">{fixture.dateLabel ?? "Data não publicada"} {fixture.timeLabel ?? ""} {fixture.venue ? `· ${fixture.venue}` : ""}</span>
            {fixture.homeScore != null ? <span className="block">Placar oficial {fixture.homeScore} x {fixture.awayScore ?? 0}</span> : <span className="block">Escalação: provisória até a súmula oficial</span>}
            <span className="block">Avaliadores: {fixture.assignments.length}</span>
          </button>
        )) : <p className="text-sm text-muted-foreground">Sem jogos datados. A fase eliminatória pode ser reservada antes dos clubes serem definidos.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <NativeSelect value={coachId} onChange={(event) => setCoachId(event.target.value)} className="max-w-md">
            <option value="">Treinador</option>
            {coaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.label}</option>)}
          </NativeSelect>
          <Input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} className="h-9 text-foreground" />
          <Button type="button" variant="outline" disabled={!fixtureId || !coachId} onClick={() => void api.post(`/captacao/competitions/fixtures/${fixtureId}/assignments`, { userId: coachId, deadlineAt: deadline || null }).then(() => setMessage("Designação salva. Nenhuma notificação foi enviada."))}>Designar</Button>
          <Button type="button" variant="outline" disabled={!selectedId} onClick={() => void api.post(`/captacao/competitions/${selectedId}/fixtures/knockout`, { label: "Fase eliminatória" }).then(() => setMessage("Vaga de mata-mata reservada, sem data inventada."))}>Reservar mata-mata</Button>
        </div>
      </PageSection>

      <PageSection title="Ativar monitoramento de atletas">
        <label className="mb-2 block text-sm" htmlFor="activation-coordinator">Coordenador responsável (opcional)</label>
        <NativeSelect id="activation-coordinator" value={activationCoordinatorId} onChange={(event) => setActivationCoordinatorId(event.target.value)} className="mb-2 max-w-md">
          <option value="">Sem coordenador</option>
          {coaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.label}</option>)}
        </NativeSelect>
        {activationCoordinatorId ? null : <p className="mb-3 text-sm text-muted-foreground">O monitoramento poderá ser ativado agora. O coordenador responsável poderá ser definido posteriormente.</p>}
        {internal.map((row) => (
          <div key={`${row.season}-${row.competition}-${row.category}`} className="flex flex-col gap-2 rounded border border-border p-2 text-sm sm:flex-row sm:items-center">
            <p className="flex-1">{row.competition} · {row.season} · {row.category} · {row.matches} jogos já importados</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.post("/captacao/competitions/enable-internal", { tenantId, competition: row.competition, season: row.season, scope: "both", ...(activationCoordinatorId ? { coordinatorUserId: activationCoordinatorId } : {}) }).then(() => setMessage(activationCoordinatorId ? "Monitoramento ligado com o coordenador selecionado." : "Monitoramento ativo. Coordenador não definido."))}>Ativar monitoramento de atletas</Button>
          </div>
        ))}
        <div className="mt-3 flex flex-wrap gap-2">
          <Input value={manualName} onChange={(event) => setManualName(event.target.value)} placeholder="Competição manual" className="h-11 max-w-xs text-foreground" />
          <Input value={manualSeason} onChange={(event) => setManualSeason(event.target.value)} placeholder="Temporada" className="h-11 w-28 text-foreground" />
          <Button type="button" variant="outline" className="min-h-11" disabled={!manualName.trim()} onClick={() => void api.post("/captacao/competitions/manual", { tenantId, name: manualName, season: manualSeason, ...(activationCoordinatorId ? { coordinatorUserId: activationCoordinatorId } : {}) }).then(() => setMessage("Competição manual registrada. Não é dado verificado por federação."))}>Registrar competição manual</Button>
        </div>
        {selectedId ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <NativeSelect value={managedCoordinatorId} onChange={(event) => setManagedCoordinatorId(event.target.value)} className="max-w-md">
              <option value="">Sem coordenador</option>
              {coaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.label}</option>)}
            </NativeSelect>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.patch(`/captacao/competitions/${selectedId}/coordinator`, { coordinatorUserId: managedCoordinatorId || null }).then(() => setMessage(managedCoordinatorId ? "Coordenador definido." : "Coordenador removido."))}>Salvar coordenador</Button>
          </div>
        ) : null}
      </PageSection>

      <PageSection title="Planejamento do dia">
        <div className="flex flex-wrap gap-2">
          <Input type="date" value={planDate} onChange={(event) => setPlanDate(event.target.value)} className="h-11 text-foreground" />
          <Button type="button" variant="outline" className="min-h-11" disabled={!planDate} onClick={() => void api.get<{ matches: typeof plan }>(`/captacao/competitions/plan?tenantId=${tenantId}&date=${planDate}`).then((res) => setPlan(res.data?.matches ?? []))}>Ver jogos do dia</Button>
        </div>
        {plan.map((match) => (
          <p key={match.id} className="text-sm">{match.competition} · {match.home ?? "A definir"} x {match.away ?? "A definir"} · {match.time ?? "Horário não publicado"} · {match.venue ?? "Local não publicado"} · {match.unassigned ? "sem avaliador" : `${match.evaluators} avaliadores`}</p>
        ))}
      </PageSection>

      <PageSection title="Prontidão">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.get<{ readiness: typeof readiness }>(`/captacao/competitions/intelligence?tenantId=${tenantId}`).then((res) => setReadiness(res.data?.readiness ?? []))}>Atualizar indicadores</Button>
        {readiness.map((row) => (
          <p key={row.id} className="text-sm">{row.monitoringStatus ?? "Monitoramento ativo"} · {row.coordinatorStatus ?? "Coordenador não definido"} · {row.name} · {row.season} · {row.origin} · times {row.teams} · grupos {row.groups} · jogos {row.fixtures} · sem designação {row.unassigned} · avaliações {row.evaluations} · agenda automática {row.syncEnabled ? "ligada" : "desligada"}{row.fixturesPending ? " · tabela oficial pendente" : ""}</p>
        ))}
      </PageSection>

      <PageSection title="Acompanhamento">
        {summary.length ? summary.map((row) => (
          <div key={row.fixtureId} className="space-y-2 rounded border border-border p-3 text-sm">
            <p>{row.home} x {row.away}</p>
            <p>{row.coaches.map((coach) => `${coach.name ?? "Treinador"} (${assignmentLabel(coach.status)})`).join(", ") || "Sem designação"}</p>
            <p>Acima de 7: {row.bands.above_7} · de 5 a 7: {row.bands.from_5_to_7} · abaixo de 5: {row.bands.below_5} · sem avaliação: {row.bands.unevaluated}</p>
            <div className="flex flex-wrap gap-2">
              {row.coaches.filter((coach) => coach.status === "completed").map((coach) => (
                <Button key={coach.id} type="button" variant="outline" className="min-h-11" onClick={() => setReopen({ fixtureId: row.fixtureId, userId: coach.id, name: coach.name ?? "treinador" })}>Reabrir {coach.name ?? "avaliação"}</Button>
              ))}
            </div>
          </div>
        )) : <p className="text-sm text-muted-foreground">O resumo aparece quando houver jogos acompanhados.</p>}
        <AlertDialog open={reopen != null} onOpenChange={(open) => { if (!open) setReopen(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reabrir a avaliação?</AlertDialogTitle>
              <AlertDialogDescription>A avaliação de {reopen?.name ?? "treinador"} volta para revisão. As notas já registradas permanecem.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction onClick={() => {
                if (!reopen) return;
                void api.post(`/captacao/competitions/fixtures/${reopen.fixtureId}/status`, { action: "reopen", userId: reopen.userId }).then(() => {
                  setReopen(null);
                  if (selectedId) void api.get<typeof summary>(`/captacao/competitions/${selectedId}/evaluation-summary`).then((res) => setSummary(res.data ?? []));
                });
              }}>Reabrir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PageSection>
    </Cup360PageShell>
  );
}

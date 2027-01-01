"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { MatchEditDialog, type EditableMatch } from "./MatchEditDialog";
import { kickoffLabels } from "@/lib/coverage-rotation";
import { AssignedMatches, MonitoringActivation } from "../CompetitionMonitor";
import Link from "next/link";
import { Loader2, Star, Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { readCompetitionFavorites, toggleCompetitionFavorite } from "@/lib/competition-favorites";
import { cn } from "@/lib/utils";

type CompetitionRow = {
  id: string;
  name: string;
  season: string;
  origin?: string | null;
  federation?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
  lastSyncStatus?: string | null;
  _count?: { groups: number; clubs: number; fixtures: number };
};

type Readiness = {
  id: string;
  name: string;
  unassigned: number;
  evaluations: number;
  fixtures: number;
  monitoringStatus?: string;
};

const FILTERS = [
  ["all", "Todas"],
  ["active", "Em andamento"],
  ["upcoming", "Futuras"],
  ["completed", "Encerradas"],
  ["favorites", "Favoritas"],
] as const;

function competitionPhase(row: CompetitionRow, today: string): "upcoming" | "active" | "completed" {
  const start = row.startsOn?.slice(0, 10);
  const end = row.endsOn?.slice(0, 10);
  if (end && end < today) return "completed";
  if (start && start > today) return "upcoming";
  return "active";
}

type EditableEvent = { id: string; name: string; fixtures: EditableMatch[] };

function SupervisorSchedule({ tenantId }: { tenantId: string }) {
  const [events, setEvents] = useState<EditableEvent[]>([]);
  const [selected, setSelected] = useState<EditableMatch | null>(null);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void api.get<EditableEvent[]>('/captacao/competitions/editable-schedule?tenantId=' + encodeURIComponent(tenantId),
      { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setEvents(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [tenantId, revision]);
  if (failed) return <Button variant="outline" onClick={() => setRevision(r => r + 1)}>Recarregar agenda</Button>;
  if (!events.length) return null;
  return <PageSection title="Supervisão de partidas">
    {events.map(event => (
      <details key={event.id}>
        <summary className="min-h-11 cursor-pointer">{event.name} · {event.fixtures.length} jogos</summary>
        {event.fixtures.map(game => {
          const kick = kickoffLabels(game);
          return <div key={game.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm">
            <span>{kick.date?.split("-").reverse().join("/")} {kick.time} · {game.homeLabel} × {game.awayLabel}</span>
            <Button variant="outline" className="min-h-11" onClick={() => setSelected(game)}>Editar partida</Button>
          </div>;
        })}
      </details>
    ))}
    <MatchEditDialog match={selected} open={!!selected} onOpenChange={open => !open && setSelected(null)}
      onSaved={() => setRevision(r => r + 1)} />
  </PageSection>;
}

export function CompetitionHub() {
  const { canAccessModule, loading: authLoading } = useAuth();
  const canManage = !authLoading && canAccessModule("futebol_captacao");
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState("");
  const [rows, setRows] = useState<CompetitionRow[]>([]);
  const [readiness, setReadiness] = useState<Readiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [syncing, setSyncing] = useState(false);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

  useEffect(() => {
    setFavorites(readCompetitionFavorites());
  }, []);

  const currentTenant = useRef("");
  const request = useRef(0);
  const load = useCallback(async () => {
    if (!tenantId || tenantId !== currentTenant.current) return;
    const version = ++request.current;
    setLoading(true);
    setError("");
    try {
      const [{ data: list }, intel] = await Promise.all([
        api.get<CompetitionRow[]>(`/captacao/competitions?tenantId=${tenantId}`),
        api.get<{ readiness?: Readiness[] }>(`/captacao/competitions/intelligence?tenantId=${tenantId}`).catch(() => ({ data: { readiness: [] } })),
      ]);
      if (version !== request.current) return;
      setRows(list ?? []);
      setReadiness(intel.data?.readiness ?? []);
    } catch {
      if (version !== request.current) return;
      setError("Não foi possível carregar as competições.");
      setRows([]);
    } finally {
      if (version === request.current) setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      const list = res.data ?? [];
      setTenants(list);
      const selected = new URLSearchParams(window.location.search).get("tenantId");
      if (list[0]) setTenantId(list.find(t => t.id === selected)?.id ?? list[0].id);
    }).catch(() => setTenants([]));
  }, []);

  useEffect(() => {
    currentTenant.current = tenantId;
    if (canManage) void load();
    return () => { request.current++; currentTenant.current = ""; };
  }, [load, tenantId, canManage]);

  const readinessById = useMemo(() => new Map(readiness.map((r) => [r.id, r])), [readiness]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "favorites" && !favorites.includes(row.id)) return false;
      const phase = competitionPhase(row, today);
      if (filter === "active" && phase !== "active") return false;
      if (filter === "upcoming" && phase !== "upcoming") return false;
      if (filter === "completed" && phase !== "completed") return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.season.includes(q) ||
        (row.origin ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, query, filter, favorites, today]);

  async function syncBulletin() {
    setSyncing(true);
    try {
      await api.post("/captacao/competitions/sync-groups", { tenantId });
      await load();
    } catch {
      setError("Não foi possível sincronizar o boletim oficial.");
    } finally {
      setSyncing(false);
    }
  }

  if (!canManage) return <Cup360PageShell>
    {!authLoading && tenantId && <>
      {tenants.length > 1 && <NativeSelect aria-label="Clube" value={tenantId} onChange={e => setTenantId(e.target.value)}>
        {tenants.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </NativeSelect>}
      <SupervisorSchedule key={tenantId} tenantId={tenantId} />
    </>}
    <AssignedMatches />
  </Cup360PageShell>;
  return (
    <Cup360PageShell
      actions={
        <>
          <NativeSelect aria-label="Clube" disabled={syncing} value={tenantId} onChange={(e) => { setRows([]); setReadiness([]); setTenantId(e.target.value); }}>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </NativeSelect>
          <Button type="button" disabled={syncing || !tenantId} onClick={() => void syncBulletin()}>
            {syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Sincronizar boletim
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href={`/dashboard/futebol/captacao/inteligencia${tenantId ? `?tenantId=${tenantId}` : ""}`}>
              Central de Inteligência
            </Link>
          </Button>
        </>
      }
    >
      <AssignedMatches key={tenantId} tenantId={tenantId} />
      {tenantId && <MonitoringActivation key={tenantId} tenantId={tenantId} refresh={load} />}
      <PageSection title="Centro de competições e eventos">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar competição ou temporada"
            className="max-w-md min-h-11 text-foreground"
          />
          <NativeSelect value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="max-w-xs min-h-11">
            {FILTERS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </NativeSelect>
        </div>
        {error ? <p className="mt-2 text-sm text-amber-200" role="alert">{error}</p> : null}
        {loading ? (
          <div className="mt-6 flex justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : null}
      </PageSection>

      {!loading && !error && visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma competição neste filtro.</p>
      ) : null}

      {!loading ? (
        <PageSection title="Competições">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((row) => {
              const intel = readinessById.get(row.id);
              const phase = competitionPhase(row, today);
              const favorited = favorites.includes(row.id);
              return (
                <article
                  key={row.id}
                  className="flex flex-col rounded-xl border border-border/70 bg-gradient-to-br from-zinc-950/80 to-zinc-900/40 p-4 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#00205B]/30 text-[#C8102E]">
                      <Trophy className="h-6 w-6" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-base font-semibold leading-snug">{row.name}</h2>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="min-h-9 min-w-9 shrink-0"
                          aria-label={favorited ? "Remover favorito" : "Favoritar"}
                          onClick={() => setFavorites(toggleCompetitionFavorite(row.id))}
                        >
                          <Star className={cn("h-4 w-4", favorited && "fill-amber-400 text-amber-400")} />
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {row.federation?.toUpperCase() ?? "Evento"} · Temporada {row.season}
                        {row.origin ? ` · ${row.origin === "internal" ? "Interna" : row.origin === "manual" ? "Manual" : "Externa"}` : ""}
                      </p>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <div>
                      <dt className="uppercase tracking-wide">Período</dt>
                      <dd className="text-foreground">
                        {row.startsOn?.slice(0, 10) ?? "—"} — {row.endsOn?.slice(0, 10) ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="uppercase tracking-wide">Jogos</dt>
                      <dd className="text-foreground">{row._count?.fixtures ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="uppercase tracking-wide">Clubes</dt>
                      <dd className="text-foreground">{row._count?.clubs ?? 0}</dd>
                    </div>
                    <div>
                      <dt className="uppercase tracking-wide">Grupos</dt>
                      <dd className="text-foreground">{row._count?.groups ?? 0}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-xs text-foreground/80">
                    {intel?.monitoringStatus ?? "Monitoramento ativo"}
                    {intel ? ` · ${intel.unassigned} sem designação · ${intel.evaluations} avaliações` : ""}
                  </p>
                  <p className="mt-1 text-xs capitalize text-muted-foreground">
                    {phase === "active" ? "Em andamento" : phase === "upcoming" ? "Próxima" : "Encerrada"}
                  </p>
                  <Button type="button" className="mt-4 min-h-11 w-full" asChild>
                    <Link href={`/dashboard/futebol/captacao/competicoes/${row.id}?tenantId=${tenantId}`}>
                      Abrir centro da competição
                    </Link>
                  </Button>
                </article>
              );
            })}
          </div>
        </PageSection>
      ) : null}
    </Cup360PageShell>
  );
}

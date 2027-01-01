"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { todayBrazil } from "@/lib/competition-center-metrics";
import { CompetitionMatchCard } from "./competition-center/CompetitionMatchCard";
import { MatchEditDialog } from "./competition-center/MatchEditDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export type Substitution = { state: "requested" | "approved" | "rejected"; reason: string; requestId: string };

export type CalendarMatch = import("@/lib/match-transmission").BroadcastInfo & {
  homeClub?: { name?: string; crestUrl?: string | null } | null;
  awayClub?: { name?: string; crestUrl?: string | null } | null;
  manualLive?: { home: number | null; away: number | null; stage: string } | null;
  id: string; sourceKey?: string; phase: string; status: string; matchNumber?: string | null;
  groupId?: string | null; round?: number; city?: string; venue?: string | null;
  dateLabel?: string | null; timeLabel?: string | null; kickoffAt?: string | null;
  homeClubId?: string | null; awayClubId?: string | null;
  homeLabel?: string | null; awayLabel?: string | null;
  homeScore?: number | null; awayScore?: number | null;
  editVersion?: number;
  adminNotes?: string | null;
  correction?: string | null;
  assignments: Array<{ id: string; substitution?: Substitution | null; userId: string; status: string; deadlineAt?: string | null; replay?: boolean; round?: number; targetAthleteId?: string | null; user?: { name: string | null } }>;
};
type Correction = {
  number: number; date: string; time: string; venue: string; city: string; broadcaster: string;
  source: string; transmissionUrl: string;
};
type Preview = {
  competitionId: string; token: string; version: string; applied: boolean;
  total: number; groups: number; clubs: number; create: number; update: number; unchanged: number;
  correctedNames: string[]; corrections: Array<{ number: number; from: string; to: string; source: string }>;
  fixtures: Array<Omit<CalendarMatch, "id" | "status" | "phase" | "assignments"> & {
    group: number; matchNumber: string;
  }>;
  sourceUrl: string;
};

export function CopinhaSync({ id, onApplied }: { id: string; onApplied: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Correction | null>(null);
  const [reviewed, setReviewed] = useState<Correction | null>(null);
  async function sync(token?: string, correction: Correction | null = null) {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<Preview>(`/captacao/competitions/${id}/sync-manual`,
        { token, confirm: !!token, correction: correction ?? undefined });
      if (!data?.token || data.competitionId !== id || data.applied !== !!token) throw new Error();
      setPreview(data);
      setEdit(null);
      setReviewed(correction);
      if (data.applied) onApplied();
    } catch {
      setPreview(null);
      setReviewed(null);
      setError("Não foi possível confirmar a sincronização. Confira os grupos, os clubes e gere uma nova prévia.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 rounded-lg border border-border p-3 text-sm">
      <Button type="button" disabled={busy} onClick={() => void sync()}>Prévia da tabela FPF</Button>
      {busy && <p role="status">Conferindo tabela…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <a className="block underline" href={preview.sourceUrl} target="_blank" rel="noreferrer">{preview.version}</a>
          <p>{preview.groups} grupos · {preview.clubs} clubes · {preview.total} jogos · horário de Brasília</p>
          <p>{preview.create} novos · {preview.update} atualizações · {preview.unchanged} sem mudanças</p>
          {!!preview.correctedNames.length && <p>Grafias corrigidas no cadastro existente — {preview.correctedNames.join(", ")}</p>}
          <details>
            <summary className="cursor-pointer">Conferir {preview.corrections.length} ajustes em relação ao PDF</summary>
            {preview.corrections.map((item) => (
              <p key={item.number}>Jogo {item.number} · {item.from} → {item.to} ·{" "}
                <a href={item.source} className="underline" target="_blank" rel="noreferrer">{new URL(item.source).hostname}</a>
              </p>
            ))}
          </details>
          <details>
            <summary className="cursor-pointer">Conferir partidas a importar</summary>
            <div className="max-h-72 overflow-y-auto divide-y">
              {preview.fixtures.map((m) => (
                <p className="py-2" key={m.matchNumber}>#{m.matchNumber} · Grupo {m.group} · Rodada {m.round} · {m.dateLabel} {m.timeLabel} · {m.homeLabel} × {m.awayLabel} · {m.city} · {m.venue} · {m.broadcaster}</p>
              ))}
            </div>
          </details>
          <label>Retificação publicada pela FPF
            <NativeSelect disabled={busy} value={edit?.number ?? ""} onChange={(event) => {
              const game = preview.fixtures.find((m) => m.matchNumber === event.target.value);
              setEdit(game ? {
                number: Number(game.matchNumber), date: game.dateLabel ?? "", time: game.timeLabel ?? "",
                city: game.city ?? "", venue: game.venue ?? "", broadcaster: game.broadcaster ?? "",
                transmissionUrl: game.transmissionUrl ?? "", source: "",
              } : null);
            }}>
              <option value="">Sem nova retificação</option>
              {preview.fixtures.map((m) => <option key={m.matchNumber} value={m.matchNumber}>
                #{m.matchNumber} · {m.homeLabel} × {m.awayLabel}
              </option>)}
            </NativeSelect>
          </label>
          {edit ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label>Data<Input type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
              <label>Hora de Brasília<Input type="time" value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} /></label>
              <label>Cidade<Input value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></label>
              <label>Estádio<Input value={edit.venue} onChange={(e) => setEdit({ ...edit, venue: e.target.value })} /></label>
              <label>Canal<Input value={edit.broadcaster} onChange={(e) => setEdit({ ...edit, broadcaster: e.target.value })} /></label>
              <label>Link individual verificado (opcional)<Input type="url" value={edit.transmissionUrl} onChange={(e) => setEdit({ ...edit, transmissionUrl: e.target.value })} /></label>
              <label>Fonte oficial da FPF<Input type="url" value={edit.source} onChange={(e) => setEdit({ ...edit, source: e.target.value })} /></label>
              <Button disabled={busy || !edit.source.trim()} onClick={() => void sync(undefined, edit)}>Conferir nova prévia</Button>
            </div>
          ) : preview.applied ? <p role="status">Tabela aplicada.</p> : (
            <div className="space-y-2">
              {reviewed && <p>Jogo {reviewed.number} · {reviewed.date} {reviewed.time} · {reviewed.city} · {reviewed.venue} · {reviewed.broadcaster} · {reviewed.transmissionUrl || "Sem link"}</p>}
              <Button type="button" disabled={busy} onClick={() => void sync(preview.token, reviewed)}>Confirmar importação desta prévia</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const coverage = { free: "Sem avaliador", assigned: "Designados", active: "Em avaliação", done: "Concluídos" };
function statusOf(match: CalendarMatch) {
  const rows = match.assignments;
  if (!rows.length) return "free";
  if (rows.every((a) => a.status === "completed")) return "done";
  if (rows.some((a) => ["completed", "in_progress", "reopened"].includes(a.status))) return "active";
  return "assigned";
}

type Props = {
  fixtures: CalendarMatch[];
  groups: Array<{ id: string; name: string }>;
  coaches: Array<{ id: string; label: string }>;
  refresh: () => void;
  enableBulkAssign?: boolean;
};

export function CompetitionCalendar({ fixtures, groups, coaches, refresh, enableBulkAssign = true, canEditMatch = false }: Props & { canEditMatch?: boolean }) {
  const [date, setDate] = useState("");
  const [group, setGroup] = useState("");
  const [team, setTeam] = useState("");
  const [venue, setVenue] = useState("");
  const [evaluator, setEvaluator] = useState("");
  const [state, setState] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [coach, setCoach] = useState("");
  const [deadline, setDeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [editMatch, setEditMatch] = useState<CalendarMatch | null>(null);
  const today = todayBrazil();
  const calendarDates = useMemo(() => {
    const set = new Set<string>();
    for (const m of fixtures) if (m.dateLabel) set.add(m.dateLabel);
    return [...set].sort();
  }, [fixtures]);

  function shiftDate(delta: number) {
    const base = date || today;
    const idx = calendarDates.indexOf(base);
    if (idx >= 0) {
      const next = calendarDates[idx + delta];
      if (next) setDate(next);
      return;
    }
    if (!base) return;
    const d = new Date(`${base}T12:00:00`);
    d.setDate(d.getDate() + delta);
    setDate(d.toISOString().slice(0, 10));
  }
  const names = new Map(coaches.map((c) => [c.id, c.label]));
  for (const m of fixtures) for (const a of m.assignments) {
    if (!names.has(a.userId)) names.set(a.userId, a.user?.name || "Avaliador vinculado");
  }
  const venues = [...new Set(fixtures.flatMap((m) => m.venue ? [m.venue] : []))].sort();
  const clubs = [...new Set(fixtures.flatMap((m) => [m.homeLabel, m.awayLabel]).filter((v): v is string => !!v))].sort();
  const filtered = fixtures.filter((m) =>
    (!group || group === m.groupId) && (!team || team === m.homeLabel || team === m.awayLabel) &&
    (!venue || venue === m.venue) && (!evaluator || m.assignments.some((a) => a.userId === evaluator)));
  const daily = filtered.filter((m) => !date || m.dateLabel === date);
  const visible = daily.filter((m) => !state || (state === "next" ? !!m.kickoffAt && Date.parse(m.kickoffAt) >= Date.now()
    : state === "allAssigned" ? !!m.assignments.length : statusOf(m) === state));
  const ids = visible.filter((m) => selected.includes(m.id)).map((m) => m.id);

  async function assign() {
    if (!ids.length || !coach || busy) return;
    setBusy(true);
    try {
      if (ids.length === 1 && deadline) {
        await api.post(`/captacao/competitions/fixtures/${ids[0]}/assignments`, { userId: coach, deadlineAt: deadline });
        setMessage("Designação salva.");
      } else {
        const { data } = await api.post<{ created: number }>("/captacao/competitions/bulk-assign",
          { fixtureIds: ids, userIds: [coach], confirm: true });
        setMessage(`${data.created} novas designações. Os vínculos existentes foram preservados.`);
      }
      setSelected([]);
      setDeadline("");
      refresh();
    } catch {
      setMessage("Não foi possível confirmar a designação. Verifique os conflitos de horário e a disponibilidade do avaliador.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <label>Data (Brasília)<Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-11 text-foreground" /></label>
        <label>Grupo<NativeSelect value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">Todos</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </NativeSelect></label>
        <label>Equipe<NativeSelect value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">Todas</option>{clubs.map((v) => <option key={v}>{v}</option>)}
        </NativeSelect></label>
        <label>Estádio<NativeSelect value={venue} onChange={(e) => setVenue(e.target.value)}>
          <option value="">Todos</option>{venues.map((v) => <option key={v}>{v}</option>)}
        </NativeSelect></label>
        <label>Avaliador<NativeSelect value={evaluator} onChange={(e) => setEvaluator(e.target.value)}>
          <option value="">Todos</option>{[...names].map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </NativeSelect></label>
        <label>Cobertura<NativeSelect value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">Todas</option>
          <option value="next">Próximos jogos</option>
          <option value="allAssigned">Com avaliador</option>
          {Object.entries(coverage).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </NativeSelect></label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="min-h-10 min-w-10" onClick={() => shiftDate(-1)} aria-label="Dia anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" onClick={() => { setDate(today); setState(""); }}>Hoje ({filtered.filter((m) => m.dateLabel === today).length})</Button>
        <Button type="button" variant="outline" size="icon" className="min-h-10 min-w-10" onClick={() => shiftDate(1)} aria-label="Próximo dia">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button variant="outline" onClick={() => { setDate(""); setState("next"); }}>Próximos</Button>
        <Button variant="ghost" onClick={() => {
          setDate(""); setGroup(""); setVenue(""); setTeam(""); setEvaluator(""); setState(""); setSelected([]);
        }}>Limpar filtros</Button>
      </div>
      {calendarDates.length > 0 ? (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {calendarDates.map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={date === d ? "default" : "outline"}
              className="shrink-0 min-h-9"
              onClick={() => { setDate(d); setState(""); }}
            >
              {d === today ? `Hoje · ${d.slice(5)}` : d.slice(5)}
            </Button>
          ))}
        </div>
      ) : null}
      <p>{daily.length} jogos · {daily.filter((m) => !m.assignments.length).length} sem avaliador · {daily.filter((m) => m.assignments.length).length} designados · {daily.filter((m) => statusOf(m) === "active").length} em avaliação · {daily.filter((m) => statusOf(m) === "done").length} concluídos</p>
      {enableBulkAssign ? (
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect aria-label="Designar avaliador" value={coach} onChange={(e) => setCoach(e.target.value)} className="max-w-md">
            <option value="">Selecione o avaliador</option>
            {coaches.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </NativeSelect>
          {ids.length === 1 && <label>Prazo opcional<Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="text-foreground" /></label>}
          <Button disabled={busy || !coach || !ids.length} onClick={() => void assign()}>Designar treinador ({ids.length})</Button>
          {!!selected.length && <Button variant="ghost" onClick={() => setSelected([])}>Desmarcar jogos</Button>}
        </div>
      ) : null}
      {message && <p role="status">{message}</p>}
      <div className="max-h-[70vh] space-y-2 overflow-y-auto">
        {!visible.length && <p>Nenhum jogo corresponde aos filtros.</p>}
        {visible.map((m) => (
          <CompetitionMatchCard
            key={m.id}
            match={m}
            groupName={groups.find((g) => g.id === m.groupId)?.name ?? m.phase}
            coverageLabel={coverage[statusOf(m)]}
            evaluatorNames={m.assignments.map((a) => names.get(a.userId)).filter(Boolean).join(", ")}
            selected={ids.includes(m.id)}
            canAssign={enableBulkAssign}
            canEditMatch={canEditMatch}
            onEditMatch={() => setEditMatch(m)}
            onToggleSelect={(checked) => {
              setDeadline("");
              setSelected(checked ? [...ids, m.id] : ids.filter((id) => id !== m.id));
            }}
          />
        ))}
      </div>
      <MatchEditDialog match={editMatch} open={!!editMatch} onOpenChange={(open) => !open && setEditMatch(null)} onSaved={refresh} />
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

export type CalendarMatch = {
  id: string; phase: string; status: string; matchNumber?: string | null;
  groupId?: string | null; round?: number; city?: string; venue?: string | null;
  dateLabel?: string | null; timeLabel?: string | null; kickoffAt?: string | null;
  homeClubId?: string | null; awayClubId?: string | null;
  homeLabel?: string | null; awayLabel?: string | null;
  homeScore?: number | null; awayScore?: number | null;
  broadcaster?: string; transmissionUrl?: string | null; correction?: string | null;
  assignments: Array<{ userId: string; status: string; user?: { name: string | null } }>;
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

const matchStatus: Record<string, string> = { scheduled: "Agendado", finished: "Encerrado", pending_teams: "Equipes a definir" };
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
};

export function CompetitionCalendar({ fixtures, groups, coaches, refresh }: Props) {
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
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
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
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => { setDate(today); setState(""); }}>Hoje ({filtered.filter((m) => m.dateLabel === today).length})</Button>
        <Button variant="outline" onClick={() => { setDate(""); setState("next"); }}>Próximos</Button>
        <Button variant="ghost" onClick={() => {
          setDate(""); setGroup(""); setVenue(""); setTeam(""); setEvaluator(""); setState(""); setSelected([]);
        }}>Limpar filtros</Button>
      </div>
      <p>{daily.length} jogos · {daily.filter((m) => !m.assignments.length).length} sem avaliador · {daily.filter((m) => m.assignments.length).length} designados · {daily.filter((m) => statusOf(m) === "active").length} em avaliação · {daily.filter((m) => statusOf(m) === "done").length} concluídos</p>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect aria-label="Designar avaliador" value={coach} onChange={(e) => setCoach(e.target.value)} className="max-w-md">
          <option value="">Selecione o avaliador</option>
          {coaches.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </NativeSelect>
        {ids.length === 1 && <label>Prazo opcional<Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="text-foreground" /></label>}
        <Button disabled={busy || !coach || !ids.length} onClick={() => void assign()}>Confirmar designação ({ids.length})</Button>
        {!!selected.length && <Button variant="ghost" onClick={() => setSelected([])}>Desmarcar jogos</Button>}
      </div>
      {message && <p role="status">{message}</p>}
      <div className="max-h-[70vh] space-y-2 overflow-y-auto">
        {!visible.length && <p>Nenhum jogo corresponde aos filtros.</p>}
        {visible.map((m) => (
          <div key={m.id} className="space-y-1 rounded-lg border border-border p-3">
            <label className="flex min-h-11 items-center gap-3 font-medium">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={ids.includes(m.id)} onChange={(e) => {
                setDeadline("");
                setSelected(e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id));
              }} />
              {m.matchNumber && "#" + m.matchNumber + " · "}{m.homeLabel ?? "A definir"} × {m.awayLabel ?? "A definir"}
            </label>
            <p>{m.dateLabel ?? "Data a definir"} {m.timeLabel} · {groups.find((g) => g.id === m.groupId)?.name ?? m.phase}{m.round && " · Rodada " + m.round} · {m.city} {m.venue}</p>
            <p>{coverage[statusOf(m)]} {m.assignments.map((a) => names.get(a.userId)).join(", ")} · {matchStatus[m.status] ?? m.status}
              {m.homeScore != null && m.awayScore != null && ` · ${m.homeScore} × ${m.awayScore}`}</p>
            <div className="flex flex-wrap gap-3">
              {m.broadcaster && <span>{m.broadcaster}</span>}
              {m.transmissionUrl && <a href={m.transmissionUrl} target="_blank" rel="noreferrer" className="underline">Assistir</a>}
              {m.correction && <a href={m.correction} target="_blank" rel="noreferrer" className="underline">Alteração</a>}
              <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${m.id}`} className="underline">Abrir jogo</Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

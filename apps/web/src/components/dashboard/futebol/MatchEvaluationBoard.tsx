"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { MatchHeader, Pitch, LivePanel, type Live, type Tab } from "./competition-center/MatchCenter";
import { broadcastLabel, classifyMatchTransmission, type BroadcastInfo } from "@/lib/match-transmission";
import { MatchBroadcastPanel } from "./MatchBroadcastPanel";
import { FpfReportReview } from "./FpfReportReview";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ScoutingScoreControl } from "./ScoutingScoreControl";
import { ShirtSelector } from "./competition-center/ShirtSelector";
import { MatchEditDialog } from "./competition-center/MatchEditDialog";

export type Player = {
  id: string;
  clubId: string;
  shirtNumber: number | null;
  role: string;
  provisional: boolean;
  identityConflict?: boolean;
  athlete: { id: string; name: string; position: string | null };
};

type Evaluation = {
  status?: string;
  strengths: string | null;
  improvements: string | null;
  athleteId: string;
  score: number | null;
  observation: string | null;
  position: string | null;
  recommendation: string | null;
  technicalNotes: string | null;
  videoRef: string | null;
  matchMinute: number | null;
  participation: string | null;
  observations?: Array<{ minute: number; text: string; at: string }> | null;
};

export type Workspace = BroadcastInfo & {
  viewerId: string;
  liveVersion: number;
  manualLive: Live | null;
  canUpdateLive: boolean;
  canUseShirt?: boolean;
  monitored: string[];
  highlighted: string[];
  history: Array<Evaluation & { fixture: { homeLabel: string; awayLabel: string; dateLabel: string } }>;
  id: string;
  phase: string;
  status: string;
  dateLabel: string | null;
  timeLabel: string | null;
  venue: string | null;
  homeLabel: string | null;
  awayLabel: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homeClubId: string | null;
  awayClubId: string | null;
  sourceUrl: string | null;
  officialReportAvailable: boolean;
  reportIndex?: string | null;
  reportUrl: string | null;
  broadcastVersion: string;
  matchNumber?: string;
  city?: string;
  round?: number;
  myStatus?: string;
  complementary?: boolean;
  previous?: Array<{ clubId: string; athleteId: string; shirtNumber: number | null; athlete: { name: string } }>;
  transmissionUrl: string | null;
  correction?: string | null;
  kickoffAt?: string | null;
  competition: { sourceKey: string; name: string; tenantId: string; federation: string; origin: string };
  group: { name: string; city: string | null } | null;
  homeClub: { id: string; name: string; crestUrl: string | null } | null;
  awayClub: { id: string; name: string; crestUrl: string | null } | null;
  roster: Player[];
  myEvaluations: Evaluation[];
  coverage: { home: { evaluated: number; untouched: number }; away: { evaluated: number; untouched: number } };
  assignments: Array<{ userId: string; status: string; user?: { name: string | null } }>;
  canCoordinate?: boolean;
  canEditMatch?: boolean;
  editVersion?: number;
  adminNotes?: string | null;
};

type Note = { minute: string; text: string };
const pendingNote = (note?: Note) => !!(note?.text.trim() || note?.minute);
type Draft = {
  strengths: string;
  improvements: string;
  score: number | null;
  observation: string;
  position: string;
  recommendation: string;
  notes: string;
  video: string;
  minute: string;
  participation: string;
  dirty: boolean;
};

const EMPTY: Draft = { strengths: "", improvements: "", score: null, observation: "", position: "", recommendation: "", notes: "", video: "", minute: "", participation: "", dirty: false };

function sameDraft(left: Draft, right: Draft) {
  return left.score === right.score
    && left.strengths === right.strengths
    && left.improvements === right.improvements
    && left.observation === right.observation
    && left.position === right.position
    && left.recommendation === right.recommendation
    && left.notes === right.notes
    && left.video === right.video
    && left.minute === right.minute
    && left.participation === right.participation;
}

function playerLabel(player: Player) {
  return player.shirtNumber == null || player.athlete.name.startsWith("Camisa " + player.shirtNumber + " — ")
    ? player.athlete.name : "Camisa " + player.shirtNumber + " — " + player.athlete.name;
}

function PlayerEvalCard({
  player,
  draft,
  saved,
  onChange,
  observationForm, history, monitored,
  onMonitor, highlighted, monitoring,
}: {
  player: Player;
  draft: Draft;
  saved?: Evaluation;
  onChange: (patch: Partial<Draft>) => void;
  observationForm: ReactNode;
  history: Workspace["history"];
  monitored: boolean;
  highlighted: boolean;
  monitoring: boolean;
  onMonitor: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const notes = Array.isArray(saved?.observations) ? saved.observations : [];
  return (
    <article className="space-y-2 rounded border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{playerLabel(player)}</p>
        <p className="text-xs text-muted-foreground">{player.athlete.position ?? "Posição não informada"} · {player.role === "starter" ? "Titular" : player.role === "substitute" ? "Reserva" : "A confirmar"} · {player.provisional ? "Provisório" : "Oficial"} · {draft.score == null && !draft.participation ? "Não avaliado" : draft.participation === "did_not_play" ? "Não atuou" : draft.participation === "insufficient" ? "Observação insuficiente" : saved?.status === "completed" && !draft.dirty ? "Avaliação salva" : "Rascunho com nota"}</p>
      </div>
      <ScoutingScoreControl score={draft.participation ? null : draft.score} onChange={(score) => onChange({ score, participation: "" })} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => onChange({ participation: "did_not_play", score: null })}>Não atuou</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => onChange({ participation: "insufficient", score: null })}>Observação insuficiente</Button>
      </div>
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <label>Pontos fortes<Input className="h-11" value={draft.strengths} onChange={e => onChange({ strengths: e.target.value })} /></label>
        <label>A desenvolver<Input className="h-11" value={draft.improvements} onChange={e => onChange({ improvements: e.target.value })} /></label>
      </div>
      <Input value={draft.observation} onChange={(event) => onChange({ observation: event.target.value })} placeholder="Observação técnica" className="h-11 text-foreground" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Input value={draft.position} onChange={(event) => onChange({ position: event.target.value })} placeholder="Posição observada" className="h-11 text-foreground" />
        <Input value={draft.recommendation} onChange={(event) => onChange({ recommendation: event.target.value })} placeholder="Recomendação" className="h-11 text-foreground" />
        <Input value={draft.notes} onChange={(event) => onChange({ notes: event.target.value })} placeholder="Notas adicionais" className="h-11 text-foreground" />
        <Input value={draft.video} onChange={(event) => onChange({ video: event.target.value })} placeholder="Referência de vídeo, se houver" className="h-11 text-foreground" />
      </div>
      {notes.map((item, index) => (
        <p key={`${item.at}-${index}`} className="text-sm">{item.minute}′ · {new Date(item.at).toLocaleTimeString("pt-BR")} · {item.text}</p>
      ))}
      {observationForm}
      <fieldset className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => onChange({ observation: `${draft.observation}\n${notes.map((item) => `${item.minute} min: ${item.text}`).join("\n")}`.trim() })}>Consolidar notas</Button>
        <details className="w-full text-sm" open={highlighted || undefined}>
          <summary className="cursor-pointer py-2">{highlighted ? "Destaque salvo" : "Destacar para monitoramento"}{monitored && " · Em monitoramento"}</summary>
          {!highlighted && <>
            <p className="text-xs text-muted-foreground">Compartilha o motivo com a coordenação e aproveita o acompanhamento existente.</p>
            <Input value={reason} maxLength={500} aria-label="Motivo do destaque" placeholder="Motivo do destaque" onChange={e => setReason(e.target.value)} />
            <Button type="button" variant="outline" disabled={monitoring || !reason.trim()} className="mt-2 min-h-11"
              onClick={() => onMonitor(reason.trim())}>{monitoring ? "Salvando…" : "Destacar para monitoramento"}</Button>
          </>}
        </details>
      </fieldset>
      <details className="border-t border-border pt-2 text-sm">
        <summary className="min-h-11 cursor-pointer">Minhas avaliações anteriores ({history.length})</summary>
        {history.map((row, index) => (
          <div key={index} className="mb-2 space-y-1 rounded-lg bg-muted/40 p-3">
            <b>{row.fixture.dateLabel} · {row.fixture.homeLabel} × {row.fixture.awayLabel} · {row.score != null ? row.score + "/10" : row.participation === "did_not_play" ? "Não atuou" : "Sem nota"}</b>
            <p>{[row.position, row.observation, row.technicalNotes, row.recommendation].filter(Boolean).join(" · ")}</p>
            {row.strengths && <p>Pontos fortes · {row.strengths}</p>}
            {row.improvements && <p>A desenvolver · {row.improvements}</p>}
            {row.observations?.map(n => <p key={n.at}>{n.minute}′ {n.text}</p>)}
          </div>
        ))}
      </details>
    </article>
  );
}

function fromSaved(row?: Evaluation): Draft {
  if (!row) return { ...EMPTY };
  return {
    score: row.score,
    strengths: row.strengths ?? "",
    improvements: row.improvements ?? "",
    observation: row.observation ?? "",
    position: row.position ?? "",
    recommendation: row.recommendation ?? "",
    notes: row.technicalNotes ?? "",
    video: row.videoRef ?? "",
    minute: row.matchMinute == null ? "" : String(row.matchMinute),
    participation: row.participation ?? "",
    dirty: false,
  };
}

export function MatchEvaluationBoard({ fixtureId }: { fixtureId: string }) {
  return <EvaluationBoard key={fixtureId} fixtureId={fixtureId} />;
}

function EvaluationBoard({ fixtureId }: { fixtureId: string }) {
  const searchParams = useSearchParams();
  const assistir = searchParams.get("view") === "assistir";
  const [videoExpanded, setVideoExpanded] = useState(false);
  const [tab, setTab] = useState<Tab>("Resumo");
  const [selected, setSelected] = useState("");
  const [position, setPosition] = useState("");
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [finishing, setFinishing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [recovery, setRecovery] = useState<{ drafts: Record<string, Draft>; notes: Record<string, Note> } | null>(null);
  const scope = useRef("");
  const [knownPlayer, setKnownPlayer] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);
  const [notesInFlight, setNotesInFlight] = useState<Record<string, boolean>>({});
  const sending = useRef(new Set<string>());
  const [noteErrors, setNoteErrors] = useState<Record<string, string>>({});
  const loadVersion = useRef(0);
  const [data, setData] = useState<Workspace | null>(null);
  const [editMatchOpen, setEditMatchOpen] = useState(false);
  const [side, setSide] = useState<"home" | "away">("home");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [progress, setProgress] = useState("all");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [confirm, setConfirm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newNumber, setNewNumber] = useState("");
  const [newRole, setNewRole] = useState<"starter" | "substitute">("starter");
  const [error, setError] = useState("");

  async function load() {
    const version = ++loadVersion.current;
    const res = await api.get<Workspace>(`/captacao/competitions/fixtures/${fixtureId}/workspace`, { cache: "no-store" });
    if (version !== loadVersion.current || res.data.id !== fixtureId) return;
    setError("");
    const key = ["cup360.scouting", res.data.competition.tenantId, res.data.viewerId, fixtureId].join(":");
    if (scope.current && scope.current !== key) {
      window.location.reload();
      return;
    }
    if (!scope.current) {
      scope.current = key;
      try {
        const last = sessionStorage.getItem(key + ":last");
        const player = res.data.roster.find(p => p.athlete.id === last && !p.identityConflict);
        if (player) {
          setSide(player.clubId === res.data.awayClubId ? "away" : "home");
          setSelected(player.athlete.id);
        }
        const raw = sessionStorage.getItem(key);
        if (raw) setRecovery(JSON.parse(raw));
      } catch { setError("Recuperação local indisponível."); }
    }
    setData(res.data);
    setDrafts((current) => {
      const next = { ...current };
      for (const row of res.data.myEvaluations) {
        if (!next[row.athleteId]?.dirty) next[row.athleteId] = fromSaved(row);
      }
      return next;
    });
  }

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search);
    if (initial.get("view") === "assistir" || initial.get("tab") === "avaliar") setTab("Avaliar");
    void load().catch(() => setError("Não foi possível abrir o jogo."));
    return () => { loadVersion.current++; };
  }, [fixtureId]);

  const clubId = side === "home" ? data?.homeClubId : data?.awayClubId;
  const players = useMemo(() => {
    return (data?.roster ?? []).filter((player) => {
      if (player.clubId !== clubId) return false;
      if (role !== "all" && player.role !== role) return false;
      const draft = drafts[player.athlete.id];
      const evaluated = draft ? draft.score != null || draft.participation === "did_not_play" || draft.participation === "insufficient" : false;
      if (progress === "evaluated" && !evaluated) return false;
      if (progress === "open" && evaluated) return false;
      if (progress === "draft" || progress === "completed") {
        const mark = data?.myEvaluations.find(row => row.athleteId === player.athlete.id);
        if ((draft?.dirty ? "draft" : mark?.status) !== progress) return false;
      }
      const hay = `${player.athlete.name} ${player.shirtNumber ?? ""}`.toLowerCase();
      return hay.includes(query.trim().toLowerCase());
    });
  }, [data, clubId, role, progress, query, drafts]);

  function update(athleteId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [athleteId]: { ...(current[athleteId] ?? EMPTY), ...patch, dirty: true } }));
    setSaveState("idle");
  }

  async function save(athleteId: string, playerClubId: string, snapshot: Draft, status: "draft" | "completed" = "draft") {
    if (!data) throw new Error("Reabra a partida.");
    await api.post("/captacao/competitions/evaluations", {
      fixtureId, viewerId: data.viewerId, tenantId: data.competition.tenantId,
      athleteId,
      clubId: playerClubId,
      score: snapshot.participation === "did_not_play" || snapshot.participation === "insufficient" ? null : snapshot.score,
      observation: snapshot.observation,
      position: snapshot.position,
      recommendation: snapshot.recommendation,
      technicalNotes: snapshot.notes,
      strengths: snapshot.strengths,
      improvements: snapshot.improvements,
      videoRef: snapshot.video,
      matchMinute: snapshot.minute === "" ? null : Number(snapshot.minute),
      participation: snapshot.participation || null,
      status,
    });
    setDrafts((current) => {
      const now = current[athleteId];
      if (!now || !sameDraft(now, snapshot)) return current;
      return { ...current, [athleteId]: { ...now, dirty: false } };
    });
  }

  async function saveAthlete(player: Player) {
    const snapshot = drafts[player.athlete.id];
    if (!snapshot || savingBatch || finishing || recovery || sending.current.has(player.athlete.id)) return;
    loadVersion.current++;
    setSavingBatch(true);
    setSaveState("saving");
    try {
      await save(player.athlete.id, player.clubId, snapshot, "completed");
      await load();
      setSaveState("saved");
    } catch {
      setSaveState("error");
      setError("Confira a avaliação individual antes de tentar salvar novamente.");
    } finally { setSavingBatch(false); }
  }

  useEffect(() => {
    const dirty = Object.entries(drafts).filter(([, draft]) => draft.dirty);
    if (!dirty.length || !data || sending.current.size || adding || savingBatch || recovery || finishing || saveState === "error" || data.myStatus === "completed") return;
    const timer = window.setTimeout(async () => {
      loadVersion.current++;
      setSavingBatch(true);
      setSaveState("saving");
      try {
        let disputed = false;
        for (const [athleteId, snapshot] of dirty) {
          const player = data.roster.find((item) => item.athlete.id === athleteId);
          if (!player) throw new Error("Atleta ausente.");
          if (player.identityConflict) { disputed = true; continue; }
          await save(athleteId, player.clubId, snapshot);
        }
        await load();
        if (disputed) setError("Rascunho local preservado. Confira as camisas em conflito com a coordenação.");
        setSaveState(disputed ? "error" : "saved");
      } catch {
        setSaveState("error");
      } finally {
        setSavingBatch(false);
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [drafts, data, saveState, savingBatch, recovery, finishing, adding, notesInFlight]);

  useEffect(() => {
    if (!data || recovery || !scope.current) return;
    const pending = Object.fromEntries(Object.entries(drafts).filter(([, d]) => d.dirty));
    const unsent = Object.fromEntries(Object.entries(notes).filter(([, n]) => n.text || n.minute));
    try {
      if (Object.keys(pending).length || Object.keys(unsent).length) {
        sessionStorage.setItem(scope.current, JSON.stringify({ drafts: pending, notes: unsent }));
      } else sessionStorage.removeItem(scope.current);
    } catch { setError("Armazenamento indisponível. Aguarde o salvamento antes de sair."); }
  }, [drafts, notes, data, recovery]);

  const coverage = side === "home" ? data?.coverage.home : data?.coverage.away;
  const dirtyCount = Object.values(drafts).filter((draft) => draft.dirty).length;
  const completed = data?.myStatus === "completed";
  const unsent = Object.values(notes).filter(pendingNote).length;
  const recording = Object.values(notesInFlight).some(Boolean);
  const locked = finishing || !!recovery || unsent > 0 || !data?.myStatus || completed || savingBatch || recording || adding || monitoring || dirtyCount > 0 || saveState === "error";
  useEffect(() => {
    if (!data || tab === "Eventos" || tab === "Súmula" || savingBatch || dirtyCount || finishing ||
        adding || monitoring || recovery || error || data.status === "finished") return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void load().catch(() => setError("Falha ao atualizar a cobertura."));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [data, tab, savingBatch, dirtyCount, finishing, adding, monitoring, recovery, error]);

  const previous = data?.previous?.filter((p) => p.clubId === clubId) ?? [];
  function changeSide(value: "home" | "away") {
    setSide(value);
    setSelected("");
    setPosition("");
    setRole("all");
    setProgress("all");
    setKnownPlayer("");
    setNewName("");
    setNewNumber("");
    setNewRole("starter");
    setQuery("");
  }

  const refresh = () => void load().catch(() => setError("Falha ao atualizar a partida."));
  if (!data) return <Cup360PageShell>{error ? <Button onClick={refresh}>{error} Tentar novamente</Button> : <p role="status">Abrindo partida…</p>}</Cup360PageShell>;
  const team = data.roster.filter(p => p.clubId === clubId);
  const active = team.find(p => p.athlete.id === selected);
  const current = data.myEvaluations.find(row => row.athleteId === selected);
  const finishedAthlete = !drafts[selected]?.dirty && current?.status === "completed";
  const draftCount = data.myEvaluations.filter(row => row.status === "draft").length;
  // As duas entradas editam o mesmo rascunho. A resposta pertence ao atleta e ao texto enviados.
  const observationForm = (quick: boolean) => {
    if (!active) return null;
    const athleteId = active.athlete.id;
    const { viewerId, competition: { tenantId } } = data;
    const note = notes[athleteId] ?? { minute: "", text: "" };
    const minute = Number(note.minute);
    const disabled = completed || finishing || adding || !!active.identityConflict || !!recovery || !!notesInFlight[athleteId];
    const valid = !!note.text.trim() && !!note.minute && Number.isInteger(minute) && minute >= 0 && minute <= 150;
    const edit = (next: Note) => {
      setNotes(current => ({ ...current, [athleteId]: next }));
      setNoteErrors(current => ({ ...current, [athleteId]: "" }));
    };
    return (
      <form key={athleteId} onSubmit={async event => {
        event.preventDefault();
        if (!valid || disabled || savingBatch || sending.current.has(athleteId)) return;
        sending.current.add(athleteId);
        setNotesInFlight(current => ({ ...current, [athleteId]: true }));
        setNoteErrors(current => ({ ...current, [athleteId]: "" }));
        try {
          const { data: saved } = await api.post<{ fixtureId: string; athleteId: string; evaluatorUserId: string }>(
            `/captacao/competitions/fixtures/${fixtureId}/observations`,
            { tenantId, viewerId, athleteId, minute, text: note.text.trim() },
          );
          if (saved?.fixtureId !== fixtureId || saved.athleteId !== athleteId || saved.evaluatorUserId !== viewerId) {
            throw new Error("Confirmação divergente.");
          }
          setNotes(current => {
            if (current[athleteId] !== note) return current;
            const next = { ...current };
            delete next[athleteId];
            return next;
          });
          await load().catch(() => setError("Anotação registrada. Atualize a partida para consultá-la."));
        } catch {
          setNoteErrors(current => ({ ...current, [athleteId]: "Confira as anotações antes de tentar novamente." }));
        } finally {
          sending.current.delete(athleteId);
          setNotesInFlight(current => ({ ...current, [athleteId]: false }));
        }
      }}>
        {quick && <p className="mb-2 text-xs">Observação rápida · {playerLabel(active)}</p>}
        <fieldset disabled={disabled} className="flex min-w-0 flex-wrap gap-2">
          <Input type="number" min={0} max={150} value={note.minute} onChange={e => edit({ ...note, minute: e.target.value })}
            aria-label="Minuto oficial do jogo" placeholder="Minuto" className="h-11 w-24 text-foreground" />
          <Input value={note.text} onChange={e => edit({ ...note, text: e.target.value })}
            placeholder={quick ? "Anotação sem sair do vídeo" : "Anotação ao vivo"} className="h-11 min-w-0 flex-1 text-foreground" />
          <Button type="submit" variant={quick ? "default" : "outline"} className="min-h-11" disabled={!valid || disabled || savingBatch}>
            {notesInFlight[athleteId] ? "Salvando…" : "Registrar observação por minuto"}</Button>
        </fieldset>
        <p className="text-xs text-muted-foreground" role="status">
          {pendingNote(note) ? "Anotação pendente" : "Observações salvas · " + (current?.observations?.length ?? 0)} · Registra o lance sem alterar a nota.
        </p>
        {noteErrors[athleteId] && <p role="alert">{noteErrors[athleteId]}</p>}
      </form>
    );
  };
  const labels = { home: data.homeLabel ?? data.homeClub?.name ?? "Mandante", away: data.awayLabel ?? data.awayClub?.name ?? "Visitante" };
  const pick = (id: string) => {
    if (data.roster.find(p => p.athlete.id === id)?.identityConflict) {
      setError("Conflito de identificação. Confira a camisa com a coordenação.");
      return;
    }
    try { sessionStorage.setItem(scope.current + ":last", id); } catch { /* A ficha salva continua disponível na lista. */ }
    setSelected(id);
    setTab("Avaliar");
    if (window.matchMedia("(max-width: 767px)").matches) {
      window.requestAnimationFrame(() => document.getElementById("avaliacao-ativa")?.scrollIntoView({ block: "start" }));
    }
  };
  const switcher = (
    <div className="grid grid-cols-2 gap-2">
      {(["home", "away"] as const).map(key => <Button key={key} className="min-h-11 min-w-0" variant={side === key ? "default" : "outline"}
        disabled={adding} onClick={() => changeSide(key)}>
        <span className="truncate">{labels[key]}</span> · {data.coverage[key].evaluated}
      </Button>)}
    </div>
  );
  const list = (
    <div className="min-w-0 space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <Input id="buscar-atleta" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou camisa" className="h-11 text-foreground sm:col-span-2" />
          <NativeSelect value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="all">Todos</option>
            <option value="starter">Titulares</option>
            <option value="substitute">Reservas</option>
          </NativeSelect>
          <NativeSelect value={progress} onChange={(event) => setProgress(event.target.value)}>
            <option value="all">Todos os estados</option>
            <option value="open">Sem avaliação</option>
            <option value="evaluated">Com nota ou participação</option>
            <option value="draft">Rascunhos</option>
            <option value="completed">Avaliações salvas</option>
          </NativeSelect>
        </div>
      <div className={tab === "Avaliar" ? "max-h-44 overflow-y-auto md:max-h-[55vh]" : ""}>
        {!players.length && <p className="text-sm text-muted-foreground">{team.length ? "Nenhum atleta neste filtro." : "Escalação ainda não disponível."}</p>}
        {["starter", "substitute", "unknown"].map(group => {
          const rows = players.filter(p => group === "unknown" ? !["starter", "substitute"].includes(p.role) : p.role === group);
          if (!rows.length) return null;
          return <div key={group}>
            <h3 className="py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group === "starter" ? "Titulares" : group === "substitute" ? "Reservas" : "Participação a confirmar"}</h3>
            {rows.map(p => {
              const id = p.athlete.id;
              const draft = drafts[id];
              return <button key={id} type="button" onClick={() => pick(id)} aria-pressed={selected === id}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg border-b border-border px-2 py-1 text-left text-sm hover:bg-muted aria-pressed:bg-primary/15">
                <span className="min-w-0 flex-1 break-words">{playerLabel(p)}
                  <small className="block text-muted-foreground">{p.athlete.position} · {p.identityConflict ? "Conflito de identificação" : p.provisional ? "Identificação pendente" : "Identificado"}</small>
                </span>
                {draft?.dirty || pendingNote(notes[id]) ? "Pendente" : draft?.score ?? (draft?.participation ? "✓" : "Avaliar")}
              </button>;
            })}
          </div>;
        })}
      </div>
    </div>
  );

  const matchHref = `/dashboard/futebol/captacao/competicoes/jogos/${fixtureId}`;
  const game = searchParams.get("replay") === "1" ? { ...data, myReplay: true } :
    searchParams.get("live") === "1" ? { ...data, myReplay: false } : data;
  const playback = classifyMatchTransmission(game);
  const assistirHref = `${matchHref}?view=assistir&tab=avaliar${game.myReplay ? "&replay=1" : ""}`;

  return (
    <Cup360PageShell actions={
      assistir ? (
        <Button type="button" variant="outline" className="min-h-11" asChild><Link href={matchHref}>Modo partida</Link></Button>
      ) : playback.externalUrl || (data.canCoordinate && data.canEditMatch) ? (
        <Button type="button" className="min-h-11" asChild><Link href={assistirHref}>{playback.externalUrl ? "Assistir e avaliar" : "Gerenciar links"}</Link></Button>
      ) : <span className="text-sm">{playback.label}</span>
    }>
      <p className="text-sm font-medium">{data.complementary ? "Avaliação complementar" : data.myStatus ? "Avaliação oficial" : ""}</p>
      <MatchHeader
        game={game}
        tab={tab}
        select={setTab}
        refresh={refresh}
        assistirHref={playback.externalUrl ? assistirHref : undefined}
        inAssistir={assistir}
        onEditMatch={game.canEditMatch ? () => setEditMatchOpen(true) : undefined}
      />
      <MatchEditDialog
        match={data}
        open={editMatchOpen && !!data}
        onOpenChange={setEditMatchOpen}
        onSaved={() => void load()}
      />
      <div className={assistir ? (videoExpanded ? "space-y-4" : "space-y-4 lg:grid lg:grid-cols-[minmax(260px,2fr)_minmax(0,3fr)] lg:items-start lg:gap-4") : ""}>
        {assistir ? (
          <MatchBroadcastPanel
            game={game}
            expanded={videoExpanded}
            onToggleExpand={() => setVideoExpanded((v) => !v)}
            onTransmissionSaved={refresh}
            quickObservation={observationForm(true)}
          />
        ) : null}
        <div className={assistir ? "min-w-0" : ""}>
      {error && <div role="alert">{error} <Button variant="outline" onClick={refresh}>Atualizar</Button></div>}
      <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {completed ? "Avaliações da partida finalizadas" : savingBatch || recording || monitoring || finishing ? "Salvando…" : saveState === "error" ? "Falha ao salvar ou atualizar." : dirtyCount || unsent || recovery ? "Alterações pendentes" : saveState === "saved" ? "Salvo" : "Sem alterações pendentes"}
        {unsent > 0 && data.roster.filter(p => pendingNote(notes[p.athlete.id])).map(p =>
          <button key={p.id} className="min-h-11 underline" onClick={() => {
            changeSide(p.clubId === data.homeClubId ? "home" : "away");
            pick(p.athlete.id);
          }}>Anotação pendente · {p.athlete.name}</button>)}
        {saveState === "error" && <Button onClick={() => {
          if (dirtyCount) setSaveState("idle");
          else void load().then(() => setSaveState("saved")).catch(() => setSaveState("error"));
        }}>Tentar novamente</Button>}
      </div>
      {recovery && <div className="space-y-2 rounded-xl border border-border p-4">
        <p>Há rascunhos nesta aba. Recuperar reaplica as alterações locais à sua avaliação atual.</p>
        <Button disabled={completed} onClick={() => {
          const ids = new Set(data.roster.map(p => p.athlete.id));
          if ([...Object.keys(recovery.drafts), ...Object.keys(recovery.notes)].some(id => !ids.has(id))) {
            setError("A escalação mudou. Os rascunhos foram mantidos. Confira os atletas antes de recuperar.");
            return;
          }
          for (const { athlete: { id } } of data.roster) {
            if (recovery.drafts[id]) update(id, recovery.drafts[id]);
            if (recovery.notes[id]) setNotes(current => ({ ...current, [id]: recovery.notes[id] }));
          }
          setRecovery(null);
          setTab("Avaliar");
        }}>Recuperar</Button>
        <Button variant="outline" onClick={() => setRecovery(null)}>Descartar rascunhos locais</Button>
      </div>}
      {data.canUseShirt && tab !== "Avaliar" && tab !== "Escalações" && <Button type="button" className="my-2 min-h-12 w-full sm:w-auto"
        onClick={() => { setTab("Avaliar"); window.requestAnimationFrame(() => document.getElementById("camisa-rapida")?.focus()); }}>
        Avaliar por camisa
      </Button>}
      {tab === "Resumo" && <PageSection title="Cobertura da partida">
        <p className="text-sm">{data.round && "Rodada " + data.round + " · "}{data.venue} {data.city} · {playback.recording ? playback.label : broadcastLabel(data)}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["home", "away"] as const).map(key => (
            <button key={key} className="space-y-2 rounded-xl border border-border bg-muted/20 p-4 text-left hover:bg-muted" onClick={() => { changeSide(key); setTab("Avaliar"); }}>
              <b>{labels[key]}</b>
              <span className="block text-sm">{data.coverage[key].evaluated} avaliados · {data.coverage[key].untouched} pendentes</span>
              <span className="block text-sm text-primary">Avaliar equipe →</span>
            </button>
          ))}
        </div>
        <h3 className="font-semibold">Avaliadores designados</h3>
        {data.assignments.map(a => <p className="text-sm" key={a.userId}>{a.user?.name ?? "Avaliador"} · {a.status === "completed" ? "Concluído" : a.status === "pending" ? "Pendente" : a.status === "reopened" ? "Reaberto" : "Em avaliação"}</p>)}
        {!data.assignments.length && <p>Sem designações.</p>}
      </PageSection>}
      {tab === "Eventos" && <LivePanel key={data.liveVersion} game={data} reload={load} />}
      {tab === "Súmula" && <PageSection title="Fontes e documentos">
        {data.sourceUrl && <a className="block underline" target="_blank" rel="noreferrer" href={data.sourceUrl}>Fonte da partida</a>}
        {data.reportIndex ? <a href={data.reportUrl ?? data.reportIndex} className="block underline" target="_blank" rel="noreferrer">
          {data.reportUrl ? "Súmula FPF conferida pela coordenação" : "Consultar súmulas da FPF"}
        </a> : <p>Sem súmula individual vinculada.</p>}
        {data.canEditMatch && data.canCoordinate && data.reportIndex && <>
          {switcher}
          {clubId && <FpfReportReview key={clubId + data.liveVersion} fixtureId={fixtureId} clubId={clubId}
            roster={data.roster} reportUrl={data.reportUrl} reload={load} version={data.liveVersion}
            currentHome={data.homeScore ?? data.manualLive?.home} currentAway={data.awayScore ?? data.manualLive?.away} />}
        </>}
      </PageSection>}
      {(tab === "Escalações" || tab === "Avaliar") && <PageSection title={tab}>
        {switcher}
        {data.canUseShirt && clubId && <ShirtSelector key={clubId} fixtureId={fixtureId} clubId={clubId}
          players={team} selected={selected} pick={pick} setAdding={setAdding} reload={load}
          disabled={adding || finishing || !!recovery || savingBatch || recording || monitoring} />}
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(13rem,2fr)_minmax(0,3fr)]">
          <div className={active && tab === "Avaliar" ? "order-last min-w-0 md:order-first" : "min-w-0"}>{list}</div>
          {tab === "Escalações" ? <Pitch players={team} pick={pick} /> : active ? (
            <fieldset id="avaliacao-ativa" className="min-w-0 scroll-mt-60 space-y-2" disabled={completed || !!recovery || finishing || !!active.identityConflict}>
              <div className="flex items-center justify-between gap-2">
                <strong className="min-w-0 break-words text-sm">{labels[side]}{active.identityConflict && " · Conflito de identificação"}</strong>
                <Button className="min-h-11 md:hidden" variant="outline" onClick={() => (document.getElementById("camisa-rapida") ?? document.getElementById("buscar-atleta"))?.focus()}>Trocar atleta</Button>
              </div>
              <PlayerEvalCard key={active.id} player={active} draft={drafts[selected] ?? EMPTY}
                saved={current}
                history={data.history.filter(row => row.athleteId === selected)}
                onChange={patch => update(selected, patch)}
                observationForm={observationForm(false)}
                monitored={data.monitored.includes(selected)}
                highlighted={data.highlighted.includes(selected)}
                monitoring={monitoring}
                onMonitor={reason => {
                  if (monitoring) return;
                  setMonitoring(true);
                  void api.post(`/captacao/competitions/fixtures/${fixtureId}/monitor`, { athleteId: selected, reason })
                    .then(load).catch((err: Error) => setError(err.message || "Confira o monitoramento com a coordenação.")).finally(() => setMonitoring(false));
                }}
              />
              <div className="space-y-1 text-sm">
                <p role="status">{savingBatch ? "Salvando…" : saveState === "error" ? "Falha ao salvar" :
                  drafts[selected]?.dirty ? "Alterações pendentes" : finishedAthlete ? "Avaliação individual salva" : current ? "Rascunho salvo" : "Sem avaliação"}</p>
                <p className="text-xs text-muted-foreground">Edições viram rascunho automático. Salvar conclui apenas este atleta com nota ou participação.</p>
                <Button type="button" className="min-h-11" disabled={savingBatch || recording || finishedAthlete ||
                  pendingNote(notes[selected]) || (drafts[selected]?.score == null && !drafts[selected]?.participation)}
                  onClick={() => void saveAthlete(active)}>Salvar avaliação do atleta</Button>
              </div>
            </fieldset>
          ) : <p className="rounded-xl border border-dashed border-border p-6 text-sm">Selecione um jogador pelo nome ou pela camisa.</p>}
        </div>
        {!completed && (data.myStatus || (data.canEditMatch && data.canCoordinate)) && clubId && (data.status !== "finished" || (data.canEditMatch && data.canCoordinate)) && <details className="rounded-xl border border-border p-3">
          <summary className="min-h-11 cursor-pointer">Incluir atleta provisório · {labels[side]}</summary>
          <fieldset className="space-y-3" disabled={adding || finishing}>
            {!!previous.length && (
              <NativeSelect aria-label="Atleta de outro jogo deste clube" value={knownPlayer} onChange={(e) => {
                const player = previous.find((item) => item.athleteId === e.target.value);
                setKnownPlayer(e.target.value);
                setPosition("");
                setNewName(player?.athlete.name ?? "");
                setNewNumber(String(player?.shirtNumber ?? ""));
              }}>
                <option value="">Novo atleta ou selecionar de outro jogo</option>
                {previous.map((p) => <option key={p.athleteId} value={p.athleteId}>{p.athlete.name} · {p.shirtNumber}</option>)}
              </NativeSelect>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <Input disabled={!!knownPlayer} value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Nome publicado" className="h-11 text-foreground" />
              <Input type="number" min={1} max={999} value={newNumber} onChange={(event) => setNewNumber(event.target.value)} placeholder="Camisa" className="h-11 text-foreground" />
              <Input disabled={!!knownPlayer} value={position} placeholder="Posição confirmada" onChange={e => setPosition(e.target.value)} />
              <NativeSelect value={newRole} onChange={(event) => setNewRole(event.target.value as "starter" | "substitute")}>
                <option value="starter">Titular provisório</option>
                <option value="substitute">Reserva provisória</option>
              </NativeSelect>
              <Button type="button" className="min-h-11" disabled={adding || !clubId || !newName.trim()} onClick={() => {
                setAdding(true);
                void api.post(`/captacao/competitions/fixtures/${fixtureId}/roster`, {
                  clubId,
                  athleteId: knownPlayer || undefined,
                  name: newName.trim(),
                  shirtNumber: newNumber ? Number(newNumber) : null,
                  role: newRole, position: position.trim() || undefined,
                }).then(() => {
                  setPosition("");
                  setNewName("");
                  setNewNumber("");
                  setKnownPlayer("");
                  return load();
                }).catch(() => setError("Confira a equipe, a camisa e o cadastro em jogos anteriores."))
                  .finally(() => setAdding(false));
              }}>Incluir na lista provisória</Button>
            </div>
          </fieldset>
        </details>}
      </PageSection>}

      <PageSection title="Fechamento">
        <p className="text-sm">{labels[side]} · {coverage?.evaluated ?? 0} avaliados e {coverage?.untouched ?? 0} sem avaliação. Não é obrigatório avaliar todos.</p>
        {data.complementary ? <p className="text-sm">Avaliação complementar · {data.myEvaluations.length - draftCount} avaliações individuais salvas · {draftCount} rascunhos</p> :
        <p className="text-xs text-muted-foreground">Finalizar encerra sua tarefa nos dois times e bloqueia edições até a reabertura. Rascunhos preservados · {draftCount}.</p>}
        {!data.complementary && !data.myStatus && <p className="text-sm text-muted-foreground">Somente avaliadores designados podem concluir a própria tarefa.</p>}
        {data.myStatus && !completed && <Button type="button" className="min-h-11" disabled={locked} onClick={() => setConfirm(true)}>Finalizar avaliações da partida</Button>}
        {data?.canCoordinate ? data.assignments.filter((row) => row.status === "completed").map((row) => (
          <Button key={row.userId} type="button" variant="outline" className="min-h-11" onClick={() => void api.post(`/captacao/competitions/fixtures/${fixtureId}/status`, { action: "reopen", userId: row.userId }).then(() => load()).catch(() => setError("Falha ao reabrir. Tente novamente."))}>
            Reabrir {row.user?.name ?? "avaliação"}
          </Button>
        )) : null}
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Finalizar avaliações da partida?</AlertDialogTitle>
              <AlertDialogDescription>
                {draftCount} rascunhos permanecerão como rascunhos. Para concluir um atleta, volte e salve a avaliação individual.{" "}
                Mandante: {data?.coverage.home.evaluated ?? 0} avaliados, {data?.coverage.home.untouched ?? 0} sem avaliação. Visitante: {data?.coverage.away.evaluated ?? 0} avaliados, {data?.coverage.away.untouched ?? 0} sem avaliação.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction disabled={locked} onClick={() => {
                if (locked || sending.current.size) return;
                setFinishing(true);
                void api.post(`/captacao/competitions/fixtures/${fixtureId}/status`, { action: "complete" })
                  .then(() => { setData(current => current && { ...current, myStatus: "completed" }); return load(); })
                  .catch(() => setError("Confira a conclusão. Atualize o jogo.")).finally(() => setFinishing(false));
              }}>Concluir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PageSection>
        </div>
      </div>
    </Cup360PageShell>
  );
}

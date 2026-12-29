"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FpfReportReview } from "./FpfReportReview";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ScoutingScoreControl } from "./ScoutingScoreControl";

type Player = {
  id: string;
  clubId: string;
  shirtNumber: number | null;
  role: string;
  provisional: boolean;
  athlete: { id: string; name: string; position: string | null };
};

type Evaluation = {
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

type Workspace = {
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
  broadcaster?: string;
  matchNumber?: string;
  city?: string;
  round?: number;
  myStatus?: string;
  previous?: Array<{ clubId: string; athleteId: string; shirtNumber: number | null; athlete: { name: string } }>;
  transmissionUrl: string | null;
  liveExternalFeed: boolean;
  competition: { name: string };
  group: { name: string; city: string | null } | null;
  homeClub: { id: string; name: string } | null;
  awayClub: { id: string; name: string } | null;
  roster: Player[];
  myEvaluations: Evaluation[];
  coverage: { home: { evaluated: number; untouched: number }; away: { evaluated: number; untouched: number } };
  assignments: Array<{ userId: string; status: string; user?: { name: string | null } }>;
  canCoordinate?: boolean;
};

type Draft = {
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

const EMPTY: Draft = { score: null, observation: "", position: "", recommendation: "", notes: "", video: "", minute: "", participation: "", dirty: false };

function sameDraft(left: Draft, right: Draft) {
  return left.score === right.score
    && left.observation === right.observation
    && left.position === right.position
    && left.recommendation === right.recommendation
    && left.notes === right.notes
    && left.video === right.video
    && left.minute === right.minute
    && left.participation === right.participation;
}

function PlayerEvalCard({
  player,
  draft,
  saved,
  fixtureId,
  onChange,
  onReload,
  onRecording,
  onMonitor,
}: {
  player: Player;
  draft: Draft;
  saved?: Evaluation;
  fixtureId: string;
  onChange: (patch: Partial<Draft>) => void;
  onReload: () => Promise<void>;
  onRecording: (delta: number) => void;
  onMonitor?: () => void;
}) {
  const [minute, setMinute] = useState("");
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [noteFailed, setNoteFailed] = useState(false);
  const notes = Array.isArray(saved?.observations) ? saved.observations : [];
  return (
    <article className="space-y-2 rounded border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{player.shirtNumber ?? "—"} · {player.athlete.name}</p>
        <p className="text-xs text-muted-foreground">{player.athlete.position ?? "Posição não informada"} · {player.role === "starter" ? "Titular" : "Reserva"} · {player.provisional ? "Provisório" : "Oficial"} · {draft.score == null && !draft.participation ? "Não avaliado" : draft.participation === "did_not_play" ? "Não atuou" : draft.participation === "insufficient" ? "Observação insuficiente" : "Avaliado"}</p>
      </div>
      <ScoutingScoreControl score={draft.participation ? null : draft.score} onChange={(score) => onChange({ score, participation: "" })} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => onChange({ participation: "did_not_play", score: null })}>Não atuou</Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => onChange({ participation: "insufficient", score: null })}>Observação insuficiente</Button>
      </div>
      <Input value={draft.observation} onChange={(event) => onChange({ observation: event.target.value })} placeholder="Observação técnica" className="h-11 text-foreground" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Input value={draft.position} onChange={(event) => onChange({ position: event.target.value })} placeholder="Posição observada" className="h-11 text-foreground" />
        <Input value={draft.recommendation} onChange={(event) => onChange({ recommendation: event.target.value })} placeholder="Recomendação" className="h-11 text-foreground" />
        <Input value={draft.notes} onChange={(event) => onChange({ notes: event.target.value })} placeholder="Notas adicionais" className="h-11 text-foreground" />
        <Input value={draft.video} onChange={(event) => onChange({ video: event.target.value })} placeholder="Referência de vídeo, se houver" className="h-11 text-foreground" />
      </div>
      {notes.map((item, index) => (
        <p key={`${item.at}-${index}`} className="text-sm">{item.minute} min: {item.text}</p>
      ))}
      <div className="flex flex-wrap gap-2">
        <Input value={minute} onChange={(event) => setMinute(event.target.value)} placeholder="Minuto" className="h-11 w-24 text-foreground" />
        <Input value={text} onChange={(event) => setText(event.target.value)} placeholder="Anotação ao vivo" className="h-11 min-w-0 flex-1 text-foreground" />
        <Button type="button" variant="outline" className="min-h-11" disabled={recording || !text.trim()} onClick={async () => {
          setRecording(true);
          onRecording(1);
          setNoteFailed(false);
          try {
            await api.post(`/captacao/competitions/fixtures/${fixtureId}/observations`, {
              athleteId: player.athlete.id, minute: Number(minute) || 0, text,
            });
            setText("");
            await onReload();
          } catch {
            setNoteFailed(true);
          } finally {
            setRecording(false);
            onRecording(-1);
          }
        }}>Registrar</Button>
        {noteFailed && <p role="alert">Confira as anotações antes de tentar novamente.</p>}
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => onChange({ observation: `${draft.observation}\n${notes.map((item) => `${item.minute} min: ${item.text}`).join("\n")}`.trim() })}>Consolidar notas</Button>
        {onMonitor ? <Button type="button" variant="outline" className="min-h-11" onClick={onMonitor}>Monitorar</Button> : null}
      </div>
    </article>
  );
}

function fromSaved(row?: Evaluation): Draft {
  if (!row) return { ...EMPTY };
  return {
    score: row.score,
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
  const [knownPlayer, setKnownPlayer] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);
  const [notesInFlight, setNotesInFlight] = useState(0);
  const loadVersion = useRef(0);
  const [data, setData] = useState<Workspace | null>(null);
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
    const res = await api.get<Workspace>(`/captacao/competitions/fixtures/${fixtureId}/workspace`);
    if (version !== loadVersion.current || res.data.id !== fixtureId) return;
    setError("");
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
    void load().catch(() => setError("Não foi possível abrir o jogo."));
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
      const hay = `${player.athlete.name} ${player.shirtNumber ?? ""}`.toLowerCase();
      return hay.includes(query.trim().toLowerCase());
    });
  }, [data, clubId, role, progress, query, drafts]);

  function update(athleteId: string, patch: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [athleteId]: { ...(current[athleteId] ?? EMPTY), ...patch, dirty: true } }));
    setSaveState("idle");
  }

  async function save(athleteId: string, playerClubId: string, snapshot: Draft) {
    await api.post("/captacao/competitions/evaluations", {
      fixtureId,
      athleteId,
      clubId: playerClubId,
      score: snapshot.participation === "did_not_play" || snapshot.participation === "insufficient" ? null : snapshot.score,
      observation: snapshot.observation,
      position: snapshot.position,
      recommendation: snapshot.recommendation,
      technicalNotes: snapshot.notes,
      videoRef: snapshot.video,
      matchMinute: snapshot.minute === "" ? null : Number(snapshot.minute),
      participation: snapshot.participation || null,
      status: "draft",
    });
    setDrafts((current) => {
      const now = current[athleteId];
      if (!now || !sameDraft(now, snapshot)) return current;
      return { ...current, [athleteId]: { ...now, dirty: false } };
    });
  }

  useEffect(() => {
    const dirty = Object.entries(drafts).filter(([, draft]) => draft.dirty);
    if (!dirty.length || !data || savingBatch || saveState === "error" || data.myStatus === "completed") return;
    const timer = window.setTimeout(async () => {
      setSavingBatch(true);
      setSaveState("saving");
      try {
        for (const [athleteId, snapshot] of dirty) {
          const player = data.roster.find((item) => item.athlete.id === athleteId);
          if (!player) throw new Error("Atleta ausente.");
          await save(athleteId, player.clubId, snapshot);
        }
        await load();
        setSaveState("saved");
      } catch {
        setSaveState("error");
      } finally {
        setSavingBatch(false);
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [drafts, data, saveState, savingBatch]);

  const coverage = side === "home" ? data?.coverage.home : data?.coverage.away;
  const dirtyCount = Object.values(drafts).filter((draft) => draft.dirty).length;
  const completed = data?.myStatus === "completed";
  const locked = !data?.myStatus || completed || savingBatch || notesInFlight > 0 || dirtyCount > 0 || saveState === "error";
  const previous = data?.previous?.filter((p) => p.clubId === clubId) ?? [];
  function changeSide(value: "home" | "away") {
    setSide(value);
    setKnownPlayer("");
    setNewName("");
    setNewNumber("");
    setQuery("");
  }

  return (
    <Cup360PageShell>
      {error ? <p className="text-sm text-amber-200">{error}</p> : null}
      {data ? (
        <PageSection title={data.competition.name}>
          <div className="space-y-1 text-sm">
            <p>{data.matchNumber && "#" + data.matchNumber + " · "}{data.homeLabel ?? data.homeClub?.name ?? "A definir"} × {data.awayLabel ?? data.awayClub?.name ?? "A definir"}</p>
            <p>{data.round && "Rodada " + data.round + " · "}{data.city} {data.broadcaster}</p>
            <p className="text-muted-foreground">{data.group?.name ?? data.phase} · {data.dateLabel ?? "Data não publicada"} {data.timeLabel ?? ""} · {data.venue ?? "Local não publicado"} · {data.status}</p>
            <p>{data.homeScore == null || data.awayScore == null ? "Placar ainda não confirmado." : `Placar final ${data.homeScore} × ${data.awayScore}`}</p>
            {data.reportIndex && <a href={data.reportUrl ?? data.reportIndex} className="block underline" target="_blank" rel="noreferrer">
              {data.officialReportAvailable ? "Súmula conferida pela coordenação" : "Consultar súmulas da FPF"}
            </a>}
            {completed && <p>Avaliação concluída.</p>}
            {data.transmissionUrl ? <a className="text-primary underline" href={data.transmissionUrl} target="_blank" rel="noreferrer">Transmissão informada pela fonte</a> : <p>Link de transmissão não publicado.</p>}
            <p>{data.liveExternalFeed ? "" : "As anotações são internas. A FPF não é tratada como placar ao vivo."}</p>
            <p role="status">{savingBatch ? "Salvando…" : saveState === "error" ? "Falha ao salvar ou atualizar o jogo." : dirtyCount ? "Alterações ainda não salvas." : saveState === "saved" ? "Salvo." : "Sem alterações pendentes."}</p>
            {saveState === "error" && <Button onClick={() => {
              if (dirtyCount) {
                setSaveState("idle");
              } else void load().then(() => setSaveState("saved")).catch(() => setSaveState("error"));
            }}>Tentar novamente</Button>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="min-h-11" variant={side === "home" ? "default" : "outline"} onClick={() => changeSide("home")}>Mandante · {data.coverage.home.evaluated} avaliados</Button>
            <Button type="button" className="min-h-11" variant={side === "away" ? "default" : "outline"} onClick={() => changeSide("away")}>Visitante · {data.coverage.away.evaluated} avaliados</Button>
          </div>
        </PageSection>
      ) : null}

      <PageSection title={side === "home" ? "Mandante" : "Visitante"}>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou camisa" className="h-11 text-foreground" />
          <NativeSelect value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="all">Todos</option>
            <option value="starter">Titulares</option>
            <option value="substitute">Reservas</option>
          </NativeSelect>
          <NativeSelect value={progress} onChange={(event) => setProgress(event.target.value)}>
            <option value="all">Todos os estados</option>
            <option value="open">Sem avaliação</option>
            <option value="evaluated">Avaliados</option>
          </NativeSelect>
        </div>
        <fieldset className="min-w-0 space-y-3" disabled={completed || !data}>
        {(["starter", "substitute"] as const).map((group) => {
          const groupPlayers = players.filter((player) => (group === "starter" ? player.role === "starter" : player.role !== "starter"));
          if (!groupPlayers.length) return null;
          return (
            <div key={group} className="space-y-3">
              <p className="text-sm font-medium">{group === "starter" ? "Titulares" : "Reservas"}</p>
              {groupPlayers.map((player) => (
                <PlayerEvalCard
                  key={player.id}
                  player={player}
                  draft={drafts[player.athlete.id] ?? EMPTY}
                  saved={data?.myEvaluations.find((row) => row.athleteId === player.athlete.id)}
                  fixtureId={fixtureId}
                  onChange={(patch) => update(player.athlete.id, patch)}
                  onReload={load}
                  onRecording={(delta) => setNotesInFlight((value) => value + delta)}
                  onMonitor={data?.canCoordinate ? () => void api.post("/captacao/monitoring", { athleteId: player.athlete.id }).catch(() => setError("Não foi possível monitorar o atleta.")) : undefined}
                />
              ))}
            </div>
          );
        })}
        {!!previous.length && (
          <NativeSelect aria-label="Atleta de outro jogo deste clube" value={knownPlayer} onChange={(e) => {
            const player = previous.find((item) => item.athleteId === e.target.value);
            setKnownPlayer(e.target.value);
            setNewName(player?.athlete.name ?? "");
            setNewNumber(String(player?.shirtNumber ?? ""));
          }}>
            <option value="">Novo atleta ou selecionar de outro jogo</option>
            {previous.map((p) => <option key={p.athleteId} value={p.athleteId}>{p.athlete.name} · {p.shirtNumber}</option>)}
          </NativeSelect>
        )}
        <div className="grid gap-2 sm:grid-cols-4">
          <Input disabled={!!knownPlayer} value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Nome publicado" className="h-11 text-foreground" />
          <Input value={newNumber} onChange={(event) => setNewNumber(event.target.value)} placeholder="Camisa" className="h-11 text-foreground" />
          <NativeSelect value={newRole} onChange={(event) => setNewRole(event.target.value as "starter" | "substitute")}>
            <option value="starter">Titular provisório</option>
            <option value="substitute">Reserva provisória</option>
          </NativeSelect>
          <Button type="button" className="min-h-11" disabled={!clubId || !newName.trim()} onClick={() => void api.post(`/captacao/competitions/fixtures/${fixtureId}/roster`, {
            clubId,
            athleteId: knownPlayer || undefined,
            sourceAthleteId: `manual-${clubId}-${newNumber || newName}`,
            name: newName.trim(),
            shirtNumber: newNumber ? Number(newNumber) : null,
            role: newRole,
          }).then(() => { setNewName(""); setNewNumber(""); setKnownPlayer(""); return load(); })
            .catch(() => setError("Confira a equipe, a camisa e o cadastro em jogos anteriores."))}>Incluir na lista provisória</Button>
        </div>
        </fieldset>
        {data?.canCoordinate && data.reportIndex && clubId && (
          <FpfReportReview key={clubId} fixtureId={fixtureId} clubId={clubId} roster={data.roster} reportUrl={data.reportUrl} reload={load} />
        )}
      </PageSection>

      <PageSection title="Fechamento">
        <p className="text-sm">Neste time: {coverage?.evaluated ?? 0} avaliados e {coverage?.untouched ?? 0} sem avaliação. Não é obrigatório avaliar todos.</p>
        <Button type="button" className="min-h-11" disabled={locked} onClick={() => setConfirm(true)}>Concluir avaliação</Button>
        {data?.canCoordinate ? data.assignments.filter((row) => row.status === "completed").map((row) => (
          <Button key={row.userId} type="button" variant="outline" className="min-h-11" onClick={() => void api.post(`/captacao/competitions/fixtures/${fixtureId}/status`, { action: "reopen", userId: row.userId }).then(() => load())}>
            Reabrir {row.user?.name ?? "avaliação"}
          </Button>
        )) : null}
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Concluir a avaliação dos dois times?</AlertDialogTitle>
              <AlertDialogDescription>
                Mandante: {data?.coverage.home.evaluated ?? 0} avaliados, {data?.coverage.home.untouched ?? 0} sem avaliação. Visitante: {data?.coverage.away.evaluated ?? 0} avaliados, {data?.coverage.away.untouched ?? 0} sem avaliação.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction disabled={locked} onClick={() => {
                if (locked) return;
                void api.post(`/captacao/competitions/fixtures/${fixtureId}/status`, { action: "complete" })
                  .then(() => load()).catch(() => setError("Não foi possível confirmar a conclusão. Atualize o jogo."));
              }}>Concluir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PageSection>
    </Cup360PageShell>
  );
}

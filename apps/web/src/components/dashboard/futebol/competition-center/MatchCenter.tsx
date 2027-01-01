"use client";

import { useState } from "react";
import Link from "next/link";
import { Radio, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import type { Workspace, Player } from "../MatchEvaluationBoard";
import { ClubCrest } from "./ClubCrest";
import { kickoffLabels } from "@/lib/coverage-rotation";
import { LIVE } from "./CompetitionMatchCard";

export const tabs = ["Resumo", "Escalações", "Avaliar", "Eventos", "Súmula"] as const;
export type Tab = typeof tabs[number];
export type Live = {
  stage: string; home: number | null; away: number | null; at: string;
  events: Array<{ clubId: string; minute: number; kind: string; detail: string; at: string }>;
};

export function MatchHeader({ game, tab, select, refresh, assistirHref, inAssistir, onEditMatch }: {
  game: Workspace & { canEditMatch?: boolean }; tab: Tab; select: (tab: Tab) => void; refresh: () => void;
  assistirHref?: string; inAssistir?: boolean; onEditMatch?: () => void;
}) {
  const kickoff = kickoffLabels(game);
  const manual = game.homeScore == null ? game.manualLive : null;
  const home = game.homeScore ?? manual?.home;
  const away = game.awayScore ?? manual?.away;
  const status = manual ? LIVE[manual.stage] : game.status === "finished" ? "Encerrado"
    : game.status === "pending_teams" ? "Equipes a definir" : "Agendado";
  const source = manual ? "Manual" : game.competition.origin === "manual" ? "Cadastro manual"
    : game.competition.federation.toUpperCase();
  return (
    <header className={cn("rounded-2xl border border-border bg-background shadow-lg", !inAssistir && "sticky top-0 z-20")}>
      <div className="rounded-t-2xl bg-gradient-to-br from-primary/15 via-muted/30 to-background px-3 pt-1">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">{game.competition.name} · {game.group?.name ?? game.phase} {game.matchNumber && "#" + game.matchNumber}</span>
          <button type="button" className="flex min-h-11 shrink-0 items-center gap-2" onClick={refresh} aria-label="Atualizar partida">
            {status} · {source} <RefreshCw className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 pb-3 text-center text-sm font-semibold sm:text-lg">
          <div className="flex min-w-0 flex-col items-center justify-end gap-1 break-words sm:flex-row sm:gap-3">
            <span>{game.homeLabel ?? game.homeClub?.name ?? "A definir"}</span><ClubCrest large url={game.homeClub?.crestUrl} />
          </div>
          <strong className="rounded-xl border border-border bg-background/80 px-3 py-2 text-2xl tabular-nums sm:text-4xl">
            {home == null || away == null ? "×" : home + " – " + away}
          </strong>
          <div className="flex min-w-0 flex-col-reverse items-center gap-1 break-words sm:flex-row sm:gap-3">
            <ClubCrest large url={game.awayClub?.crestUrl} /><span>{game.awayLabel ?? game.awayClub?.name ?? "A definir"}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          <span className="truncate">{kickoff.date?.split("-").reverse().join("/") ?? "Data pendente"} {kickoff.time} (Brasília) · {game.venue ?? "Local pendente"} {game.city}</span>
          {game.canEditMatch && onEditMatch ? (
            <Button type="button" size="sm" variant="secondary" className="min-h-9 shrink-0" onClick={onEditMatch}>
              Editar partida
            </Button>
          ) : null}
          {assistirHref ? (
            <Link className="flex min-h-11 items-center gap-1 text-primary underline" href={assistirHref}>
              <Radio size={16} /> {inAssistir ? "Assistindo" : "Assistir e avaliar"}
            </Link>
          ) : null}
        </div>
      </div>
      <nav aria-label="Partida" className="flex overflow-x-auto px-1">
        {tabs.map(t => <button type="button" key={t} aria-pressed={tab === t} onClick={() => select(t)}
          className={cn("min-h-11 flex-1 border-b-2 px-2 text-xs font-medium sm:text-sm",
            t === tab ? "border-primary text-primary" : "border-transparent text-muted-foreground")}>{t}</button>)}
      </nav>
    </header>
  );
}

const lines = [
  ["atacante", "ata", "ponta", "centroavante", "ca", "pe", "pd"],
  ["volante", "vol", "meia", "meio-campista", "mei"],
  ["zagueiro", "lateral", "lateral direito", "lateral esquerdo", "zag", "ld", "le"],
  ["goleiro", "gol", "gk"],
];

export function Pitch({ players, pick }: { players: Player[]; pick: (id: string) => void }) {
  const starters = players.filter(p => p.role === "starter");
  const rows = lines.map(names => starters.filter(p => names.includes(p.athlete.position?.trim().toLowerCase() ?? "")));
  if (starters.length !== 11 || rows.flat().length !== 11 || rows[3].length !== 1 || rows.some(r => !r.length)) {
    return <p className="text-sm text-muted-foreground">Campo disponível com onze titulares e posições confirmadas por setor.</p>;
  }
  return (
    <figure className="space-y-2">
      <figcaption className="text-xs">Titulares por setor · posições cadastradas {starters.some(p => p.provisional) && "· escalação provisória"}</figcaption>
      <div className="relative mx-auto max-w-lg space-y-5 rounded-xl border-2 border-white/50 bg-emerald-950 p-3 text-white">
        <div className="absolute inset-x-0 top-1/2 border-t border-white/30" />
        <div className="absolute left-1/2 top-1/2 size-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30" />
        {rows.map((row, index) => <div key={index} className="relative flex justify-evenly">
          {row.map(p => <button key={p.id} className="min-h-11 min-w-0 max-w-24 truncate px-1 text-xs" onClick={() => pick(p.athlete.id)}>
            <b className="mx-auto mb-1 block w-fit rounded-full bg-white px-2 py-1 text-emerald-950">{p.shirtNumber ?? "—"}</b>
            {p.athlete.name}
          </button>)}
        </div>)}
      </div>
    </figure>
  );
}

export function LivePanel({ game, reload }: { game: Workspace; reload: () => Promise<void> }) {
  const live = game.manualLive;
  const [stage, setStage] = useState(live?.stage ?? "first");
  const [home, setHome] = useState(String(live?.home ?? ""));
  const [away, setAway] = useState(String(live?.away ?? ""));
  const [kind, setKind] = useState("");
  const [detail, setDetail] = useState("");
  const [club, setClub] = useState(game.homeClubId ?? "");
  const [minute, setMinute] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Cobertura manual · sem feed ao vivo da federação.
        {live && " Atualização " + new Date(live.at).toLocaleString("pt-BR")}
        {live && game.homeScore != null && " · Último placar manual " + (live.home == null ? "não informado" : live.home + " × " + live.away)}
      </p>
      {game.canUpdateLive && <form onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api.post(`/captacao/competitions/fixtures/${game.id}/live`, {
            version: game.liveVersion, stage, home: home === "" ? null : Number(home), away: away === "" ? null : Number(away),
            event: kind ? { clubId: club, kind, minute: Number(minute), detail } : undefined,
          });
          await reload();
        } catch { setError("Falha ou atualização concorrente. Atualize e confira os eventos antes de repetir."); }
        finally { setBusy(false); }
      }}>
        <fieldset disabled={busy} className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Etapa<NativeSelect value={stage} onChange={e => setStage(e.target.value)}>
              {Object.entries(LIVE).map(([k, name], i) => <option key={k} value={k} disabled={i < Object.keys(LIVE).indexOf(live?.stage ?? "")}>{name}</option>)}
            </NativeSelect></label>
            <label>{game.homeLabel}<Input type="number" min={0} max={99} required={away !== "" || stage === "finished" || live?.home != null} value={home} onChange={e => setHome(e.target.value)} placeholder="Gols" /></label>
            <label>{game.awayLabel}<Input type="number" min={0} max={99} required={home !== "" || stage === "finished" || live?.away != null} value={away} onChange={e => setAway(e.target.value)} placeholder="Gols" /></label>
          </div>
          <NativeSelect aria-label="Lance" value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">Apenas etapa e placar</option>
            {["Gol", "Amarelo", "Vermelho", "Substituição", "Outro"].map(k => <option key={k}>{k}</option>)}
          </NativeSelect>
          {kind && <div className="grid gap-2 sm:grid-cols-3">
            <NativeSelect aria-label="Equipe" value={club} onChange={e => setClub(e.target.value)}>
              <option value={game.homeClubId!}>{game.homeLabel}</option><option value={game.awayClubId!}>{game.awayLabel}</option>
            </NativeSelect>
            <Input required type="number" min={0} max={150} placeholder="Minuto" value={minute} onChange={e => setMinute(e.target.value)} />
            <Input required maxLength={200} placeholder="Atleta ou descrição" value={detail} onChange={e => setDetail(e.target.value)} />
          </div>}
          {kind === "Gol" && <p>Confira o placar acima. O lance não soma gols automaticamente.</p>}
          <Button className="min-h-11">Registrar atualização manual</Button>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </form>}
      {live?.events.length ? [...live.events].reverse().map(event => (
        <div key={event.at} className="flex flex-wrap gap-3 border-t border-border pt-3 text-sm">
          <strong>{event.minute}′ · {event.kind}</strong>
          <span>{event.clubId === game.homeClubId ? game.homeLabel : game.awayLabel}</span>
          <span className="break-all text-muted-foreground">{event.detail}</span>
        </div>
      )) : <p>Nenhum lance manual registrado.</p>}
    </div>
  );
}

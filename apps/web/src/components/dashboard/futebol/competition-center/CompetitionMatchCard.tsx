"use client";

import { kickoffLabels } from "@/lib/coverage-rotation";
import { broadcastLabel, classifyMatchTransmission } from "@/lib/match-transmission";

import { ClubCrest } from "./ClubCrest";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { CalendarMatch } from "../CompetitionCalendar";

const STATUS_LABEL: Record<string, string> = {
  scheduled: "Agendado",
  finished: "Encerrado",
  pending_teams: "Equipes a definir",
};

export const LIVE: Record<string, string> = { first: "1º tempo", interval: "Intervalo", second: "2º tempo", finished: "Encerrado" };

type Props = {
  match: CalendarMatch;
  groupName?: string | null;
  coverageLabel: string;
  evaluatorNames: string;
  selected: boolean;
  onToggleSelect: (checked: boolean) => void;
  canAssign: boolean;
  canEditMatch?: boolean;
  onEditMatch?: () => void;
};

export function CompetitionMatchCard({
  match,
  groupName,
  coverageLabel,
  evaluatorNames,
  selected,
  onToggleSelect,
  canAssign,
  canEditMatch,
  onEditMatch,
}: Props) {
  const kickoff = kickoffLabels(match);
  const playback = classifyMatchTransmission(match);
  const manual = match.homeScore == null ? match.manualLive : null;
  const score =
    match.homeScore != null && match.awayScore != null
      ? `${match.homeScore} × ${match.awayScore}`
      : manual && manual.home != null ? `${manual.home} × ${manual.away}` : null;

  return (
    <article
      className={cn(
        "rounded-xl border border-border/70 bg-zinc-950/30 p-3 shadow-sm transition-colors",
        selected && "border-violet-500/50 bg-violet-500/5",
      )}
    >
      <div className="flex items-start gap-2">
        {canAssign ? (
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 shrink-0"
            checked={selected}
            onChange={(e) => onToggleSelect(e.target.checked)}
            aria-label="Selecionar jogo para designação"
          />
        ) : null}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {match.matchNumber ? `#${match.matchNumber}` : null}
            {groupName ? ` · ${groupName}` : match.phase ? ` · ${match.phase}` : null}
            {match.round ? ` · Rodada ${match.round}` : null}
          </p>
          <p className="flex flex-wrap items-center gap-1 text-base font-semibold leading-snug text-foreground">
            <ClubCrest url={match.homeClub?.crestUrl} />
            {match.homeLabel ?? "A definir"}
            <span className="mx-2 text-muted-foreground font-normal">×</span>
            <ClubCrest url={match.awayClub?.crestUrl} /> {match.awayLabel ?? "A definir"}
          </p>
          <p className="text-sm text-muted-foreground">
            {kickoff.date?.split("-").reverse().join("/") ?? "Data a definir"} {kickoff.time ?? ""}
            {score ? ` · ${score}` : ""}
            {" · "}
            {manual ? "Manual · " + (LIVE[manual.stage] ?? "Atualizado") : STATUS_LABEL[match.status] ?? match.status}
          </p>
          <p className="text-xs text-muted-foreground">
            {[match.venue, match.city].filter(Boolean).join(" · ") || "Local não publicado"}
            · {playback.recording ? playback.label : broadcastLabel(match)}
          </p>
          <p className="text-xs text-foreground/80">
            {coverageLabel}
            {evaluatorNames ? ` · ${evaluatorNames}` : ""}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {playback.externalUrl && <Button type="button" size="sm" className="min-h-9" asChild>
          <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${match.id}?view=assistir&tab=avaliar`}>Assistir e avaliar</Link>
        </Button>}
        {canEditMatch && onEditMatch ? (
          <Button type="button" size="sm" variant="secondary" className="min-h-9" onClick={onEditMatch}>
            Editar partida
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="outline" className="min-h-9" asChild>
          <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${match.id}`}>Abrir partida</Link>
        </Button>
        {match.correction ? (
          <Button type="button" size="sm" variant="ghost" className="min-h-9" asChild>
            <a href={match.correction} target="_blank" rel="noreferrer">
              Alteração oficial
            </a>
          </Button>
        ) : null}
      </div>
    </article>
  );
}

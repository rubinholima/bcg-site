import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

const stages = ['first', 'interval', 'second', 'finished'] as const;
type Stage = typeof stages[number];
type Incident = { clubId: string; minute: number; kind: string; detail: string };
export type LiveUpdate = {
  version: number;
  stage: Stage;
  home: number | null;
  away: number | null;
  event?: Incident;
};

type MatchState = {
  homeClubId: string | null;
  awayClubId: string | null;
  homeScore: number | null;
  awayScore: number | null;
  status: string;
  fmfMatchReportId: string | null;
  liveVersion: number;
  manualLive: Prisma.JsonValue;
};

export type Coverage = Omit<LiveUpdate, 'version' | 'event'> & {
  events: Array<Incident & { at: string; actorId: string }>;
  at: string;
  actorId: string;
};

export function acceptsCoverage(game: MatchState) {
  return !!game.homeClubId && !!game.awayClubId && !game.fmfMatchReportId &&
    game.homeScore == null && game.awayScore == null && game.status === 'scheduled';
}

export function nextCoverage(game: MatchState, input: LiveUpdate, actorId: string) {
  if (input.version !== game.liveVersion || !acceptsCoverage(game)) {
    throw new ConflictException('A partida mudou. Atualize antes de continuar.');
  }
  const previous = game.manualLive as Coverage | null;
  const { home, away, stage, event } = input;
  const position = stages.indexOf(stage);
  if (position < 0 || (previous && position < stages.indexOf(previous.stage))) {
    throw new BadRequestException('Etapa inválida ou já encerrada.');
  }
  if (!(home === null && away === null && previous?.home == null && stage !== 'finished') &&
      ![home, away].every(n => n != null && Number.isInteger(n) && n >= 0 && n <= 99)) {
    throw new BadRequestException('Informe o placar dos dois times.');
  }
  const events = [...(previous?.events ?? [])];
  const at = new Date().toISOString();
  if (event) {
    const { clubId, minute, kind, detail } = event;
    if (![game.homeClubId, game.awayClubId].includes(clubId) || !Number.isInteger(minute) ||
        minute < 0 || minute > 150 || !['Gol', 'Amarelo', 'Vermelho', 'Substituição', 'Outro'].includes(kind) ||
        typeof detail !== 'string' || !detail.trim() || detail.length > 200) {
      throw new BadRequestException('Confira equipe, minuto e descrição do lance.');
    }
    events.push({ clubId, minute, kind, detail: detail.trim(), at, actorId });
  }
  return { stage, home, away, events, at, actorId };
}

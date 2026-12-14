import { POSSESSION_STATE_KEYS } from './possession-state.util';
import { sumDurationMs, possessionPercent, type OpenStateInterval } from './possession-state.util';

export type PossessionDurationMetrics = {
  ourPossessionMs: number;
  opponentPossessionMs: number;
  ballOutMs: number;
  ourPossessionPct: number | null;
  opponentPossessionPct: number | null;
  legacyPossessionMarks: number;
  usesDurationIntervals: boolean;
};

type DurationEvent = {
  tagKey: string;
  possessionStartMs?: number | null;
  possessionEndMs?: number | null;
};

export function computePossessionDurationMetrics(
  events: DurationEvent[],
  legacyPossessionMarkCount: number,
): PossessionDurationMetrics {
  const intervals: OpenStateInterval[] = events.flatMap((event, index) =>
    event.possessionStartMs == null ? [] : [{
      eventId: `ev-${index}`,
      tagKey: event.tagKey,
      startMs: event.possessionStartMs,
      endMs: event.possessionEndMs ?? null,
    }],
  );

  const ourMs = sumDurationMs(intervals, POSSESSION_STATE_KEYS.our);
  const oppMs = sumDurationMs(intervals, POSSESSION_STATE_KEYS.opponent);
  const outMs = sumDurationMs(intervals, POSSESSION_STATE_KEYS.out);
  const pct = possessionPercent(ourMs, oppMs);
  const usesDurationIntervals = ourMs > 0 || oppMs > 0 || outMs > 0;

  return {
    ourPossessionMs: ourMs,
    opponentPossessionMs: oppMs,
    ballOutMs: outMs,
    ourPossessionPct: pct.ourPct,
    opponentPossessionPct: pct.opponentPct,
    legacyPossessionMarks: legacyPossessionMarkCount,
    usesDurationIntervals,
  };
}

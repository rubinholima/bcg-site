import {
  itemPlaybackSlotMs,
  type PlaybackItem,
} from './boston-tv-playback.util';

/** Item mínimo para cálculo de timeline sincronizada do Canal Hall. */
export interface HallSyncItem extends PlaybackItem {
  contentType: string;
  durationSeconds: number | null;
}

/** Duração na timeline. Infinito não avança sozinho. */
export function effectiveItemDurationMs(item: HallSyncItem): number {
  const slot = itemPlaybackSlotMs(item);
  return slot == null ? Number.POSITIVE_INFINITY : slot;
}

export function hallLoopDurationMs(items: HallSyncItem[]): number {
  if (items.length === 0) return 0;
  return items.reduce((sum, it) => sum + effectiveItemDurationMs(it), 0);
}

export function hallPositionInLoop(
  items: HallSyncItem[],
  elapsedMs: number,
  repeatPlaylist = true,
): { itemIndex: number; offsetMs: number } {
  if (items.length === 0) {
    return { itemIndex: 0, offsetMs: 0 };
  }
  const total = hallLoopDurationMs(items);
  if (!Number.isFinite(total) || total <= 0) {
    let pos = Math.max(0, elapsedMs);
    for (let i = 0; i < items.length; i++) {
      const d = effectiveItemDurationMs(items[i]);
      if (!Number.isFinite(d)) return { itemIndex: i, offsetMs: pos };
      if (pos < d || i === items.length - 1) {
        return { itemIndex: i, offsetMs: Math.max(0, Math.min(pos, d - 1)) };
      }
      pos -= d;
    }
    return { itemIndex: 0, offsetMs: 0 };
  }
  let pos = Math.max(0, elapsedMs);
  if (!repeatPlaylist && pos >= total) {
    const last = items.length - 1;
    return {
      itemIndex: last,
      offsetMs: Math.max(0, effectiveItemDurationMs(items[last]) - 1),
    };
  }
  pos = ((pos % total) + total) % total;
  for (let i = 0; i < items.length; i++) {
    const d = effectiveItemDurationMs(items[i]);
    if (pos < d) return { itemIndex: i, offsetMs: pos };
    pos -= d;
  }
  return { itemIndex: 0, offsetMs: 0 };
}

/** Posição no loop no início do próximo item. */
export function hallNextItemElapsedMs(
  items: HallSyncItem[],
  currentElapsedMs: number,
  repeatPlaylist = true,
): number {
  const total = hallLoopDurationMs(items);
  if (items.length === 0 || total <= 0) return 0;
  const { itemIndex } = hallPositionInLoop(
    items,
    currentElapsedMs,
    repeatPlaylist,
  );
  if (!Number.isFinite(effectiveItemDurationMs(items[itemIndex]))) {
    return currentElapsedMs;
  }
  let sum = 0;
  for (let i = 0; i <= itemIndex; i++) {
    const d = effectiveItemDurationMs(items[i]);
    if (!Number.isFinite(d)) return currentElapsedMs;
    sum += d;
  }
  if (!Number.isFinite(total)) return sum;
  if (sum >= total) return repeatPlaylist ? 0 : currentElapsedMs;
  return sum;
}

export function hallElapsedMs(
  epochAt: Date,
  isPaused: boolean,
  pausedElapsedMs: number,
  nowMs: number = Date.now(),
): number {
  if (isPaused) return pausedElapsedMs;
  return Math.max(0, nowMs - epochAt.getTime());
}

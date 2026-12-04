/** Espelho client-side de apps/api/src/boston-tv/boston-tv-hall-sync.util.ts */

import { itemPlaybackSlotMs, type PlaybackItem } from "@/lib/boston-tv-playback";

export interface HallSyncItem extends PlaybackItem {
  contentType: string;
  durationSeconds: number | null;
}

export interface HallSyncSnapshot {
  serverNow: string;
  paused: boolean;
  playlistVersion: number;
  itemIndex: number;
  offsetMs: number;
  itemDurationMs: number;
  loopDurationMs: number;
}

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
    return { itemIndex: last, offsetMs: Math.max(0, effectiveItemDurationMs(items[last]) - 1) };
  }
  pos = ((pos % total) + total) % total;
  for (let i = 0; i < items.length; i++) {
    const d = effectiveItemDurationMs(items[i]);
    if (pos < d) return { itemIndex: i, offsetMs: pos };
    pos -= d;
  }
  return { itemIndex: 0, offsetMs: 0 };
}

/** Posição atual no loop a partir do snapshot do servidor + relógio local. */
export function extrapolateHallPosition(
  sync: HallSyncSnapshot,
  items: HallSyncItem[],
  clientNowMs: number = Date.now(),
  repeatPlaylist = true,
): { itemIndex: number; offsetMs: number } {
  if (items.length === 0) {
    return { itemIndex: 0, offsetMs: 0 };
  }

  if (sync.paused) {
    return { itemIndex: sync.itemIndex, offsetMs: sync.offsetMs };
  }

  const serverNowMs = new Date(sync.serverNow).getTime();
  const driftMs = Math.max(0, clientNowMs - serverNowMs);

  let elapsedInItem = sync.offsetMs + driftMs;
  let idx = sync.itemIndex % items.length;
  const guard = items.length * 4 + 2;

  for (let step = 0; step < guard; step++) {
    const dur = effectiveItemDurationMs(items[idx]);
    if (!Number.isFinite(dur)) {
      return { itemIndex: idx, offsetMs: elapsedInItem };
    }
    if (elapsedInItem < dur) {
      return { itemIndex: idx, offsetMs: elapsedInItem };
    }
    elapsedInItem -= dur;
    if (idx === items.length - 1 && !repeatPlaylist) {
      return { itemIndex: idx, offsetMs: Math.max(0, dur - 1) };
    }
    idx = (idx + 1) % items.length;
  }

  return { itemIndex: sync.itemIndex % items.length, offsetMs: sync.offsetMs };
}

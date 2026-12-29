/** Modos de reprodução de um item da playlist BCG TV. */

export const BOSTON_TV_PLAYBACK_MODES = ['once', 'count', 'duration', 'infinite'] as const;
export type BostonTvPlaybackMode = (typeof BOSTON_TV_PLAYBACK_MODES)[number];

export interface PlaybackItem {
  contentType: string;
  durationSeconds?: number | null;
  playbackMode?: string | null;
  repeatCount?: number | null;
  repeatDurationSeconds?: number | null;
}

export function normalizePlaybackMode(mode: string | null | undefined): BostonTvPlaybackMode {
  if (mode === 'count' || mode === 'duration' || mode === 'infinite') return mode;
  return 'once';
}

export function normalizePlaybackSettings(input: {
  playbackMode?: string | null;
  repeatCount?: number | null;
  repeatDurationSeconds?: number | null;
}): {
  playbackMode: BostonTvPlaybackMode;
  repeatCount: number | null;
  repeatDurationSeconds: number | null;
} {
  const playbackMode = normalizePlaybackMode(input.playbackMode);
  if (playbackMode === 'count') {
    const raw = input.repeatCount ?? 2;
    const repeatCount = Math.min(999, Math.max(1, Math.round(raw)));
    return { playbackMode, repeatCount, repeatDurationSeconds: null };
  }
  if (playbackMode === 'duration') {
    const raw = input.repeatDurationSeconds ?? 60;
    const repeatDurationSeconds = Math.min(86400, Math.max(1, Math.round(raw)));
    return { playbackMode, repeatCount: null, repeatDurationSeconds };
  }
  return { playbackMode, repeatCount: null, repeatDurationSeconds: null };
}

/** Duração base de uma passagem, antes de count/duration/infinite. */
export function baseContentDurationMs(item: PlaybackItem): number {
  switch (item.contentType) {
    case 'competition_center':
    case 'image_url':
      return Math.max(5, item.durationSeconds ?? 10) * 1000;
    case 'youtube_video':
      return Math.max(30, item.durationSeconds ?? 480) * 1000;
    case 'video_url':
      return Math.max(30, item.durationSeconds ?? 120) * 1000;
    case 'iptv_stream':
    case 'vmix_stream':
    case 'ndi_stream':
      if (item.durationSeconds != null && item.durationSeconds < 3600) {
        return 3600 * 1000;
      }
      return (item.durationSeconds ?? 86400) * 1000;
    default:
      return 10_000;
  }
}

/**
 * Tempo que o item ocupa na sequência.
 * `null` = loop infinito (não avança sozinho).
 */
export function itemPlaybackSlotMs(item: PlaybackItem): number | null {
  const mode = normalizePlaybackMode(item.playbackMode);
  if (mode === 'infinite') return null;
  const base = baseContentDurationMs(item);
  if (mode === 'count') {
    const times = Math.min(999, Math.max(1, item.repeatCount ?? 1));
    return base * times;
  }
  if (mode === 'duration') {
    const seconds = Math.min(86400, Math.max(1, item.repeatDurationSeconds ?? Math.round(base / 1000)));
    return seconds * 1000;
  }
  return base;
}

export function playbackAdvancesOnMediaEnd(item: PlaybackItem): boolean {
  const mode = normalizePlaybackMode(item.playbackMode);
  if (item.contentType !== 'video_url') return false;
  return mode === 'once' || mode === 'count';
}

export function playbackLoopsMedia(item: PlaybackItem): boolean {
  const mode = normalizePlaybackMode(item.playbackMode);
  if (item.contentType !== 'video_url') return false;
  return mode === 'duration' || mode === 'infinite';
}

/** Próximo índice. `stopped` = fim da sequência sem loop da playlist. */
export function advancePlaylistIndex(
  index: number,
  length: number,
  repeatPlaylist: boolean,
): { index: number; stopped: boolean; wrapped: boolean } {
  if (length <= 0) return { index: 0, stopped: true, wrapped: false };
  const current = ((index % length) + length) % length;
  const next = current + 1;
  if (next < length) return { index: next, stopped: false, wrapped: false };
  if (repeatPlaylist) return { index: 0, stopped: false, wrapped: true };
  return { index: current, stopped: true, wrapped: false };
}

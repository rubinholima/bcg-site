/**
 * O APK instalado (ExoPlayer) não lê playbackMode nem repeatContinuously.
 * Ele só troca de mídia quando o índice do hallSync muda, e a duração local
 * segue a fórmula antiga (vídeo: max(30s, durationSeconds ?? 120s)).
 * Esta adaptação reescreve só o payload do cliente nativo para o vídeo
 * reiniciar com o comportamento que o APK já tem.
 */

export interface InstalledApkItem {
  id: string;
  contentType: string;
  url: string;
  durationSeconds: number | null;
  playbackMode?: string | null;
  repeatCount?: number | null;
  repeatDurationSeconds?: number | null;
  sortOrder: number;
  channelName?: string;
}

export interface InstalledApkHallSync {
  serverNow: string;
  paused: boolean;
  playlistVersion: number;
  itemIndex: number;
  offsetMs: number;
  itemDurationMs: number;
  loopDurationMs: number;
}

interface Segment {
  item: InstalledApkItem;
  slotSeconds: number;
  copy: number;
}

/** Mesma conta de HallSyncMath.kt no APK instalado. */
export function installedApkSlotSeconds(item: {
  contentType: string;
  durationSeconds?: number | null;
}): number {
  const duration = item.durationSeconds;
  switch (item.contentType) {
    case 'image_url':
      return Math.max(5, duration ?? 10);
    case 'youtube_video':
      return Math.max(30, duration ?? 480);
    case 'video_url':
      return Math.max(30, duration ?? 120);
    case 'iptv_stream':
    case 'vmix_stream':
    case 'ndi_stream':
      if (duration != null && duration < 3600) return 3600;
      return duration ?? 86400;
    default:
      return 10;
  }
}

export function nativeVideoLoopSlotSeconds(
  item: InstalledApkItem,
  probedSeconds?: number | null,
): number {
  if (item.durationSeconds != null && item.durationSeconds > 0) {
    return Math.max(30, item.durationSeconds);
  }
  if (probedSeconds != null && probedSeconds > 0) {
    // O APK instalado guarda durationSeconds como inteiro e trunca.
    // O menor inteiro que cobre a duração do mvhd evita cortar o vídeo
    // e não acrescenta o segundo extra que transformava 36,2s em 38s.
    return Math.max(30, Math.ceil(probedSeconds - 1e-9));
  }
  return 120;
}

export function mp4DurationSecondsFromHeader(bytes: Uint8Array): number | null {
  const marker = [0x6d, 0x76, 0x68, 0x64];
  let idx = -1;
  for (let i = 0; i <= bytes.length - 24; i++) {
    if (
      bytes[i] === marker[0] &&
      bytes[i + 1] === marker[1] &&
      bytes[i + 2] === marker[2] &&
      bytes[i + 3] === marker[3]
    ) {
      idx = i;
      break;
    }
  }
  if (idx < 0 || idx + 24 > bytes.length) return null;
  const version = bytes[idx + 4];
  const read32 = (offset: number) => {
    if (offset + 4 > bytes.length) return null;
    return (
      bytes[offset] * 0x1000000 +
      bytes[offset + 1] * 0x10000 +
      bytes[offset + 2] * 0x100 +
      bytes[offset + 3]
    );
  };
  if (version === 0) {
    const timescale = read32(idx + 16);
    const duration = read32(idx + 20);
    if (!timescale || duration == null || duration <= 0) return null;
    return duration / timescale;
  }
  if (idx + 40 > bytes.length) return null;
  const timescale = read32(idx + 28);
  const hi = read32(idx + 32);
  const lo = read32(idx + 36);
  if (!timescale || hi == null || lo == null) return null;
  const duration = hi * 0x100000000 + lo;
  if (duration <= 0) return null;
  return duration / timescale;
}

function videoCopies(item: InstalledApkItem, slotSeconds: number): number {
  const mode = item.playbackMode ?? 'once';
  if (mode === 'infinite') return 2;
  if (mode === 'count') {
    return Math.min(999, Math.max(1, Math.round(item.repeatCount ?? 1)));
  }
  if (mode === 'duration') {
    const windowSeconds = Math.min(
      86400,
      Math.max(1, Math.round(item.repeatDurationSeconds ?? slotSeconds)),
    );
    return Math.max(1, Math.ceil(windowSeconds / slotSeconds));
  }
  return 1;
}

function toApkItem(segment: Segment, sortOrder: number, repeated: boolean): InstalledApkItem {
  const id = repeated ? `${segment.item.id}~${segment.copy}` : segment.item.id;
  return {
    ...segment.item,
    id,
    sortOrder,
    durationSeconds:
      segment.item.contentType === 'video_url'
        ? segment.slotSeconds
        : segment.item.durationSeconds,
  };
}

function positionInSegments(segments: Segment[], elapsedMs: number, loop: boolean) {
  const totalMs = segments.reduce((sum, segment) => sum + segment.slotSeconds * 1000, 0);
  if (segments.length === 0 || totalMs <= 0) {
    return { itemIndex: 0, offsetMs: 0, totalMs: 0, itemDurationMs: 0 };
  }
  let pos = Math.max(0, elapsedMs);
  if (loop) pos = pos % totalMs;
  else if (pos >= totalMs) pos = totalMs - 1;

  for (let i = 0; i < segments.length; i++) {
    const dur = segments[i].slotSeconds * 1000;
    if (pos < dur || i === segments.length - 1) {
      return {
        itemIndex: i,
        offsetMs: Math.max(0, Math.min(pos, Math.max(0, dur - 1))),
        totalMs,
        itemDurationMs: dur,
      };
    }
    pos -= dur;
  }
  return { itemIndex: 0, offsetMs: 0, totalMs, itemDurationMs: segments[0].slotSeconds * 1000 };
}

export function adaptPlaylistForInstalledApk(input: {
  items: InstalledApkItem[];
  repeatContinuously: boolean;
  nowMs: number;
  elapsedMs: number;
  paused: boolean;
  playlistVersion: number;
  probedSecondsByItemId?: ReadonlyMap<string, number>;
}): { items: InstalledApkItem[]; hallSync: InstalledApkHallSync | null } {
  if (!input.items.some((item) => item.contentType === 'video_url')) {
    return { items: input.items, hallSync: null };
  }

  const infiniteAt = input.items.findIndex((item) => (item.playbackMode ?? 'once') === 'infinite');
  const bounded = infiniteAt >= 0 ? input.items.slice(0, infiniteAt + 1) : input.items;
  const segments: Segment[] = [];
  for (const item of bounded) {
    const slotSeconds =
      item.contentType === 'video_url'
        ? nativeVideoLoopSlotSeconds(item, input.probedSecondsByItemId?.get(item.id))
        : installedApkSlotSeconds(item);
    const copies = item.contentType === 'video_url' ? videoCopies(item, slotSeconds) : 1;
    for (let copy = 0; copy < copies; copy++) {
      segments.push({ item, slotSeconds, copy });
    }
  }

  const repeat = input.repeatContinuously !== false || infiniteAt >= 0;
  if (
    input.repeatContinuously !== false &&
    infiniteAt < 0 &&
    segments.length === 1 &&
    segments[0].item.contentType === 'video_url'
  ) {
    segments.push({ ...segments[0], copy: 1 });
  }

  let visible = segments;
  let elapsedMs = Math.max(0, input.elapsedMs);
  if (infiniteAt >= 0) {
    const ringStart = segments.findIndex((segment) => (segment.item.playbackMode ?? 'once') === 'infinite');
    const prefixMs = segments
      .slice(0, Math.max(0, ringStart))
      .reduce((sum, segment) => sum + segment.slotSeconds * 1000, 0);
    if (elapsedMs >= prefixMs) {
      visible = segments.slice(Math.max(0, ringStart));
      elapsedMs -= prefixMs;
    }
  }

  const repeatedIds = new Set<string>();
  for (const segment of visible) {
    const count = visible.filter((other) => other.item.id === segment.item.id).length;
    if (count > 1) repeatedIds.add(segment.item.id);
  }

  const position = positionInSegments(visible, elapsedMs, repeat);
  const items = visible.map((segment, index) =>
    toApkItem(segment, index, repeatedIds.has(segment.item.id)),
  );
  const current = visible[position.itemIndex];

  return {
    items,
    hallSync: {
      serverNow: new Date(input.nowMs).toISOString(),
      paused: input.paused,
      playlistVersion: input.playlistVersion,
      itemIndex: position.itemIndex,
      offsetMs: position.offsetMs,
      itemDurationMs: current ? current.slotSeconds * 1000 : 0,
      loopDurationMs: position.totalMs,
    },
  };
}

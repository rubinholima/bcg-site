export type StudioEvent = {
  id: string;
  tagId: string;
  tagLabel: string;
  tagGroup?: string | null;
  playerId?: string | null;
  playerName?: string | null;
  outcome?: string | null;
  qualifier?: string | null;
  period?: string | null;
  startMs: number;
  fieldX?: number | null;
  fieldY?: number | null;
  destX?: number | null;
  destY?: number | null;
  fieldZoneKey?: string | null;
};

export type EventFilter = {
  tagId?: string;
  playerId?: string;
  period?: string;
  outcome?: string;
  qualifier?: string;
  text?: string;
  kind?: "shot" | "cross" | "pass" | "all";
};

const KIND: Record<Exclude<EventFilter["kind"], undefined | "all">, string[]> = {
  shot: ["finalizacao", "shot", "gol"],
  cross: ["cruzamento", "cross"],
  pass: ["passe", "pass"],
};

export function filterStudioEvents(events: StudioEvent[], filter: EventFilter): StudioEvent[] {
  const text = filter.text?.trim().toLowerCase() ?? "";
  return events.filter((event) => {
    if (filter.tagId && event.tagId !== filter.tagId) return false;
    if (filter.playerId && event.playerId !== filter.playerId) return false;
    if (filter.period && event.period !== filter.period) return false;
    if (filter.outcome && event.outcome !== filter.outcome) return false;
    if (filter.qualifier && event.qualifier !== filter.qualifier && !(event.qualifier ?? "").split(" | ").map((item) => item.trim()).includes(filter.qualifier)) return false;
    if (filter.kind && filter.kind !== "all") {
      const keys = KIND[filter.kind];
      const hay = `${event.tagLabel} ${event.tagGroup ?? ""}`.toLowerCase();
      if (!keys.some((key) => hay.includes(key))) return false;
    }
    if (text) {
      const hay = `${event.tagLabel} ${event.playerName ?? ""} ${event.qualifier ?? ""}`.toLowerCase();
      if (!hay.includes(text)) return false;
    }
    return true;
  });
}

export function clipShouldStop(timeMs: number, endMs: number): boolean {
  return timeMs >= endMs - 40;
}

export function editClipBounds(
  current: { startMs: number; endMs: number },
  patch: { startMs?: number; endMs?: number },
  durationMs?: number | null,
): { startMs: number; endMs: number } | { error: string } {
  let startMs = patch.startMs ?? current.startMs;
  let endMs = patch.endMs ?? current.endMs;
  startMs = Math.max(0, Math.round(startMs));
  endMs = Math.round(endMs);
  if (durationMs != null && durationMs > 0) {
    startMs = Math.min(startMs, durationMs);
    endMs = Math.min(endMs, durationMs);
  }
  if (endMs <= startMs) return { error: "O fim do clipe precisa ser depois do início." };
  return { startMs, endMs };
}

export type PlayerStat = {
  playerId: string;
  playerName: string;
  total: number;
  correct: number;
  incorrect: number;
  successPct: number | null;
  byTag: Record<string, number>;
};

export function playerStatistics(events: StudioEvent[]): PlayerStat[] {
  const map = new Map<string, PlayerStat>();
  for (const event of events) {
    if (!event.playerId) continue;
    const row = map.get(event.playerId) ?? {
      playerId: event.playerId,
      playerName: event.playerName || "Atleta",
      total: 0,
      correct: 0,
      incorrect: 0,
      successPct: null,
      byTag: {},
    };
    row.total += 1;
    if (event.outcome === "certo") row.correct += 1;
    if (event.outcome === "errado") row.incorrect += 1;
    row.byTag[event.tagLabel] = (row.byTag[event.tagLabel] ?? 0) + 1;
    const judged = row.correct + row.incorrect;
    row.successPct = judged > 0 ? Math.round((row.correct / judged) * 1000) / 10 : null;
    map.set(event.playerId, row);
  }
  return [...map.values()];
}

export function tagCounts(events: StudioEvent[]): Array<{ tag: string; total: number }> {
  const map = new Map<string, number>();
  for (const event of events) map.set(event.tagLabel, (map.get(event.tagLabel) ?? 0) + 1);
  return [...map.entries()].map(([tag, total]) => ({ tag, total }));
}

export function eventsToCsv(events: StudioEvent[], clips: Array<{ eventId: string; startMs: number; endMs: number }>): string {
  const byEvent = new Map(clips.map((clip) => [clip.eventId, clip]));
  const header = ["evento", "tag", "inicio_ms", "clipe_inicio", "clipe_fim", "jogador", "resultado", "etiqueta", "periodo", "x", "y"];
  const lines = events.map((event) => {
    const clip = byEvent.get(event.id);
    return [
      event.id,
      event.tagLabel,
      event.startMs,
      clip?.startMs ?? "",
      clip?.endMs ?? "",
      event.playerName ?? "",
      event.outcome ?? "",
      event.qualifier ?? "",
      event.period ?? "",
      event.fieldX ?? "",
      event.fieldY ?? "",
    ].join(";");
  });
  return [header.join(";"), ...lines].join("\n");
}

export type BoardTag = {
  id: string;
  label: string;
  color?: string | null;
  shortcutKey?: string | null;
  tagGroup?: string | null;
  sortOrder: number;
  autoClipPreMs?: number;
  autoClipPostMs?: number;
  qualifiers?: string[];
  eventCount: number;
};

export function planTemplateApply(existing: BoardTag[], incoming: BoardTag[]): { create: BoardTag[]; restyle: BoardTag[] } {
  const byId = new Map(existing.map((tag) => [tag.id, tag]));
  const create: BoardTag[] = [];
  const restyle: BoardTag[] = [];
  for (const tag of incoming) {
    const current = byId.get(tag.id);
    if (!current) {
      create.push(tag);
      continue;
    }
    restyle.push({
      ...tag,
      label: current.eventCount > 0 ? current.label : tag.label,
    });
  }
  return { create, restyle };
}

export function displayedVideoRect(
  box: { width: number; height: number },
  video: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  if (box.width <= 0 || box.height <= 0 || video.width <= 0 || video.height <= 0) {
    return { x: 0, y: 0, width: Math.max(box.width, 0), height: Math.max(box.height, 0) };
  }
  const scale = Math.min(box.width / video.width, box.height / video.height);
  const width = video.width * scale;
  const height = video.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

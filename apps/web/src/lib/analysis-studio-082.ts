export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items;
  const next = items.slice();
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
}

export function pointerToTimelineMs(input: {
  clientX: number;
  trackLeft: number;
  trackWidth: number;
  spanMs: number;
}): number {
  const width = Math.max(input.trackWidth, 1);
  const ratio = Math.min(1, Math.max(0, (input.clientX - input.trackLeft) / width));
  return Math.round(ratio * Math.max(input.spanMs, 0));
}

export function applyHandleDrag(
  bounds: { startMs: number; endMs: number },
  edge: "start" | "end",
  nextMs: number,
  durationMs?: number | null,
): { startMs: number; endMs: number } | { error: string } {
  let startMs = bounds.startMs;
  let endMs = bounds.endMs;
  const value = Math.max(0, Math.round(nextMs));
  const capped = durationMs != null && durationMs > 0 ? Math.min(value, durationMs) : value;
  if (edge === "start") startMs = capped;
  else endMs = capped;
  if (endMs <= startMs) return { error: "O fim do clipe precisa ser depois do início." };
  return { startMs, endMs };
}

export type StudioLabel = {
  id: string;
  name: string;
  group: string;
  color: string;
  shortcut: string;
  exclusive: boolean;
  archived: boolean;
  sort: number;
};

export function applyLabelSelection(current: string[], picked: StudioLabel, catalog: StudioLabel[]): string[] {
  const names = new Set(current);
  if (picked.exclusive) {
    for (const label of catalog) {
      if (label.group === picked.group) names.delete(label.name);
    }
  }
  names.add(picked.name);
  return [...names];
}

export function joinLabels(names: string[]): string {
  return names.filter(Boolean).join(" | ");
}

export function splitLabels(value: string | null | undefined): string[] {
  if (!value?.trim()) return [];
  return value.split("|").map((part) => part.trim()).filter(Boolean);
}

export type FrameBox = { x: number; y: number; width: number; height: number };

export function clientToVideoNorm(
  client: { x: number; y: number },
  frame: FrameBox,
): { x: number; y: number } | null {
  if (frame.width <= 0 || frame.height <= 0) return null;
  if (client.x < frame.x || client.y < frame.y || client.x > frame.x + frame.width || client.y > frame.y + frame.height) {
    return null;
  }
  return {
    x: (client.x - frame.x) / frame.width,
    y: (client.y - frame.y) / frame.height,
  };
}

export function resizeCircle(
  circle: { cx: number; cy: number; rx: number; ry: number },
  point: { x: number; y: number },
): { cx: number; cy: number; rx: number; ry: number } {
  return {
    ...circle,
    rx: Math.max(0.01, Math.abs(point.x - circle.cx)),
    ry: Math.max(0.01, Math.abs(point.y - circle.cy)),
  };
}

export type ChartKind = "bar" | "pie" | "donut" | "table" | "time" | "players";

export type ChartConfig = {
  id: string;
  title: string;
  type: ChartKind;
  tagId?: string;
  playerId?: string;
  period?: string;
  outcome?: string;
  label?: string;
};

export type ChartEvent = {
  id: string;
  tagId: string;
  tagLabel: string;
  playerId?: string | null;
  playerName?: string | null;
  outcome?: string | null;
  qualifier?: string | null;
  period?: string | null;
  startMs: number;
};

export function eventsForChart(events: ChartEvent[], chart: ChartConfig): ChartEvent[] {
  return events.filter((event) => {
    if (chart.tagId && event.tagId !== chart.tagId) return false;
    if (chart.playerId && event.playerId !== chart.playerId) return false;
    if (chart.period && event.period !== chart.period) return false;
    if (chart.outcome && event.outcome !== chart.outcome) return false;
    if (chart.label && !(event.qualifier ?? "").includes(chart.label)) return false;
    return true;
  });
}

export function chartRows(events: ChartEvent[], chart: ChartConfig): Array<{ name: string; total: number; eventIds: string[] }> {
  const rows = eventsForChart(events, chart);
  const map = new Map<string, { total: number; eventIds: string[] }>();
  for (const event of rows) {
    const name =
      chart.type === "players"
        ? event.playerName || "Coletivo"
        : chart.type === "time"
          ? `${Math.floor(event.startMs / 60000)} min`
          : event.tagLabel;
    const row = map.get(name) ?? { total: 0, eventIds: [] };
    row.total += 1;
    row.eventIds.push(event.id);
    map.set(name, row);
  }
  return [...map.entries()].map(([name, row]) => ({ name, ...row }));
}

export function teamTotals(events: Array<{ outcome?: string | null }>): {
  total: number;
  correct: number;
  incorrect: number;
  unclassified: number;
  successPct: number | null;
} {
  let correct = 0;
  let incorrect = 0;
  let unclassified = 0;
  for (const event of events) {
    if (event.outcome === "certo") correct += 1;
    else if (event.outcome === "errado") incorrect += 1;
    else unclassified += 1;
  }
  const judged = correct + incorrect;
  return {
    total: events.length,
    correct,
    incorrect,
    unclassified,
    successPct: judged > 0 ? Math.round((correct / judged) * 1000) / 10 : null,
  };
}

export function heatmapCounts(events: Array<{ fieldZoneKey?: string | null }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const event of events) {
    if (!event.fieldZoneKey) continue;
    counts[event.fieldZoneKey] = (counts[event.fieldZoneKey] ?? 0) + 1;
  }
  return counts;
}

export function spatialPoints(
  events: Array<{ id: string; tagId: string; fieldX?: number | null; fieldY?: number | null; destX?: number | null; destY?: number | null }>,
  tagIds: string[],
): Array<{ id: string; x: number; y: number; destX?: number; destY?: number }> {
  if (!tagIds.length) return [];
  return events.flatMap((event) => {
    if (!tagIds.includes(event.tagId) || event.fieldX == null || event.fieldY == null) return [];
    return [{
      id: event.id,
      x: event.fieldX,
      y: event.fieldY,
      ...(event.destX != null && event.destY != null ? { destX: event.destX, destY: event.destY } : {}),
    }];
  });
}

export function chartSvg(rows: Array<{ name: string; total: number }>): string {
  const bars = rows.slice(0, 8).map((row, index) => {
    const width = Math.max(4, row.total * 12);
    return `<rect x="120" y="${20 + index * 28}" width="${width}" height="18" fill="#7c3aed"/><text x="8" y="${34 + index * 28}" fill="#111" font-size="12">${row.name}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="${40 + rows.length * 28}">${bars.join("")}</svg>`;
}

export function exportRowsOmitMedia(rows: string[][]): boolean {
  return rows.every((row) => row.every((cell) => !/https?:\/\//i.test(cell) && !/stream/i.test(cell)));
}

export function nextQueueIndex(index: number, length: number): number | null {
  if (length <= 0 || index + 1 >= length) return null;
  return index + 1;
}

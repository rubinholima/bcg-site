export type LabelRecord = {
  id: string;
  name: string;
  group: string;
  color: string;
  shortcut: string;
  exclusive: boolean;
  archived: boolean;
  sort: number;
};

export function readLabels(raw: unknown): LabelRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item, index) => {
    if (typeof item === "string" && item.trim()) {
      const [group, name] = item.includes("::") ? item.split("::") : ["geral", item];
      return [{
        id: item,
        name: name.trim(),
        group: group.trim() || "geral",
        color: "#f59e0b",
        shortcut: "",
        exclusive: false,
        archived: false,
        sort: index,
      }];
    }
    if (item && typeof item === "object" && "name" in item && typeof item.name === "string") {
      const row = item as Partial<LabelRecord>;
      const name = row.name ?? "";
      return [{
        id: row.id || name,
        name,
        group: row.group || "geral",
        color: row.color || "#f59e0b",
        shortcut: row.shortcut || "",
        exclusive: Boolean(row.exclusive),
        archived: Boolean(row.archived),
        sort: row.sort ?? index,
      }];
    }
    return [];
  });
}

export function writeLabels(labels: LabelRecord[]): LabelRecord[] {
  return labels.map((label, index) => ({ ...label, sort: index }));
}

export function renameTemplate<T extends { id: string; name: string }>(templates: T[], id: string, name: string): T[] {
  return templates.map((template) => (template.id === id ? { ...template, name } : template));
}

export function reorderCollection<T extends { id: string }>(items: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return items;
  const next = items.slice();
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
}

export function adjustLineEnd<T extends { x1: number; y1: number; x2: number; y2: number; cx?: number; cy?: number }>(
  line: T,
  handle: "start" | "end" | "control",
  point: { x: number; y: number },
): T {
  if (handle === "start") return { ...line, x1: point.x, y1: point.y };
  if (handle === "end") return { ...line, x2: point.x, y2: point.y };
  return { ...line, cx: point.x, cy: point.y };
}

export function adjustPolygonVertex(points: Array<{ x: number; y: number }>, index: number, point: { x: number; y: number }) {
  return points.map((item, current) => (current === index ? point : item));
}

export function adjustRect<T extends { x: number; y: number; w: number; h: number }>(
  rect: T,
  point: { x: number; y: number },
): T {
  return { ...rect, w: Math.max(0.02, point.x - rect.x), h: Math.max(0.02, point.y - rect.y) };
}

export function freezeReview(eventMs: number) {
  return { seekMs: Math.max(0, eventMs), paused: true, showDrawing: true };
}

function escapeReportText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function chartMarkup(type: string, rows: Array<{ name: string; total: number }>): string {
  const drawn = rows.slice(0, 8);
  const max = Math.max(...drawn.map((row) => row.total), 1);
  const bars = drawn.map((row, index) => {
    const width = Math.max(4, Math.round((row.total / max) * 280));
    const y = 8 + index * 28;
    return `<rect x="150" y="${y}" width="${width}" height="16" fill="#5b21b6"></rect><text x="4" y="${y + 13}" font-size="11" fill="#111827">${escapeReportText(row.name)} (${row.total})</text>`;
  });
  const height = Math.max(36, 16 + drawn.length * 28);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 ${height}" role="img" aria-label="${escapeReportText(type)}" style="width:100%;height:auto">${bars.join("")}</svg>`;
  return `<div data-chart="${escapeReportText(type)}">${svg}</div>`;
}

export function analysisReportHtml(input: {
  clubName: string;
  title: string;
  analyst: string;
  date: string;
  filters: string;
  observations: string;
  charts: Array<{ title: string; type: string; rows: Array<{ name: string; total: number }> }>;
  zones: Array<{ zone: string; total: number }>;
  eventNote?: string;
}): string {
  const charts = input.charts.map((chart) => `<section><h3>${escapeReportText(chart.title)}</h3>${chartMarkup(chart.type, chart.rows)}</section>`).join("");
  const zones = input.zones.map((zone) => `<td>${escapeReportText(zone.zone)}: ${zone.total}</td>`).join("");
  const note = input.eventNote ? `<p>${escapeReportText(input.eventNote)}</p>` : "";
  return `<header>${escapeReportText(input.clubName)}</header><h1>${escapeReportText(input.title)}</h1><p>${escapeReportText(input.analyst)} · ${escapeReportText(input.date)}</p><p>${escapeReportText(input.filters)}</p><p>${escapeReportText(input.observations)}</p>${note}${charts}<table><tr>${zones}</tr></table>`;
}

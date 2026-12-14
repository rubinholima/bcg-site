export type StudioMode = "compact" | "codeboard" | "drawing" | "stats";
export type StudioMaximize = "none" | "video" | "left" | "right" | "timeline";
export type StudioPanel = "tags" | "labels" | "players" | "pitch";

export type StudioLayout = {
  mode: StudioMode;
  /** Fração da faixa útil. O padrão aprovado é 0.25 / 0.50 / 0.25. */
  leftRatio: number;
  rightRatio: number;
  /** Campo legado em pixels. O grid não usa mais esta largura. */
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  quadCol: number;
  quadRow: number;
  collapsedLeft: boolean;
  collapsedRight: boolean;
  collapsedTimeline: boolean;
  collapsedPanels: Record<StudioPanel, boolean>;
  maximized: StudioMaximize;
  timelineZoom: number;
};

export const DEFAULT_STUDIO_LAYOUT: StudioLayout = {
  mode: "compact",
  leftRatio: 0.25,
  rightRatio: 0.25,
  leftWidth: 440,
  rightWidth: 280,
  timelineHeight: 156,
  quadCol: 0.5,
  quadRow: 0.5,
  collapsedLeft: false,
  collapsedRight: false,
  collapsedTimeline: false,
  collapsedPanels: { tags: false, labels: false, players: false, pitch: true },
  maximized: "none",
  timelineZoom: 1,
};

const MIN_SIDE_RATIO = 0.16;
const MAX_SIDE_RATIO = 0.4;
const MAX_SIDES_SUM = 0.68;

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const MODES: StudioMode[] = ["compact", "codeboard", "drawing", "stats"];
const MAXIMIZED: StudioMaximize[] = ["none", "video", "left", "right", "timeline"];

export function switchStudioMode(layout: StudioLayout, mode: StudioMode): StudioLayout {
  return { ...layout, mode, maximized: "none" };
}

export function toggleStudioPanel(
  layout: StudioLayout,
  panel: StudioPanel | "left" | "right" | "timeline",
): StudioLayout {
  if (panel === "left") return { ...layout, collapsedLeft: !layout.collapsedLeft, maximized: "none" };
  if (panel === "right") return { ...layout, collapsedRight: !layout.collapsedRight, maximized: "none" };
  if (panel === "timeline") return { ...layout, collapsedTimeline: !layout.collapsedTimeline, maximized: "none" };
  return {
    ...layout,
    collapsedPanels: { ...layout.collapsedPanels, [panel]: !layout.collapsedPanels[panel] },
  };
}

export function dragStudioDivider(
  layout: StudioLayout,
  edge: "left" | "right" | "timeline" | "quadCol" | "quadRow",
  deltaPx: number,
  viewport: { width: number; height: number },
): StudioLayout {
  const width = Math.max(viewport.width, 1);
  if (edge === "left") {
    return clampStudioLayout({ ...layout, leftRatio: layout.leftRatio + deltaPx / width }, viewport);
  }
  if (edge === "right") {
    return clampStudioLayout({ ...layout, rightRatio: layout.rightRatio - deltaPx / width }, viewport);
  }
  if (edge === "timeline") return clampStudioLayout({ ...layout, timelineHeight: layout.timelineHeight - deltaPx }, viewport);
  if (edge === "quadCol") {
    const next = layout.quadCol + deltaPx / Math.max(layout.leftWidth, 1);
    return { ...layout, quadCol: Math.min(0.8, Math.max(0.2, next)) };
  }
  const next = layout.quadRow + deltaPx / 420;
  return { ...layout, quadRow: Math.min(0.8, Math.max(0.2, next)) };
}

export function clampStudioLayout(
  layout: StudioLayout,
  viewport: { width: number; height: number },
): StudioLayout {
  const height = Math.max(1, finiteNumber(viewport.height, 900));
  let leftRatio = clampNumber(finiteNumber(layout.leftRatio, DEFAULT_STUDIO_LAYOUT.leftRatio), MIN_SIDE_RATIO, MAX_SIDE_RATIO);
  let rightRatio = clampNumber(finiteNumber(layout.rightRatio, DEFAULT_STUDIO_LAYOUT.rightRatio), MIN_SIDE_RATIO, MAX_SIDE_RATIO);
  if (leftRatio + rightRatio > MAX_SIDES_SUM) {
    const scale = MAX_SIDES_SUM / (leftRatio + rightRatio);
    leftRatio *= scale;
    rightRatio *= scale;
  }
  return {
    ...layout,
    leftRatio,
    rightRatio,
    leftWidth: finiteNumber(layout.leftWidth, DEFAULT_STUDIO_LAYOUT.leftWidth),
    rightWidth: finiteNumber(layout.rightWidth, DEFAULT_STUDIO_LAYOUT.rightWidth),
    timelineHeight: clampNumber(
      finiteNumber(layout.timelineHeight, 156),
      Math.min(96, Math.max(72, Math.round(height * 0.42))),
      Math.max(72, Math.round(height * 0.42)),
    ),
    quadCol: clampNumber(finiteNumber(layout.quadCol, 0.5), 0.2, 0.8),
    quadRow: clampNumber(finiteNumber(layout.quadRow, 0.5), 0.2, 0.8),
    timelineZoom: clampNumber(finiteNumber(layout.timelineZoom, 1), 1, 4),
  };
}

/** Colunas independentes. `narrow` empilha os painéis em vez de espremê-los. */
export function workspaceGridColumns(layout: StudioLayout, narrow = false): string {
  if (narrow || layout.maximized === "video") return "minmax(0,1fr)";
  const left = layout.collapsedLeft ? "36px" : `minmax(0, ${layout.leftRatio}fr)`;
  const center = `minmax(0, ${Math.max(0.2, 1 - layout.leftRatio - layout.rightRatio)}fr)`;
  const right = layout.collapsedRight ? "36px" : `minmax(0, ${layout.rightRatio}fr)`;
  return `${left} 8px ${center} 8px ${right}`;
}

export function serializeStudioLayout(layout: StudioLayout): string {
  return JSON.stringify(layout);
}

export function parseStudioLayout(raw: string | null | undefined): StudioLayout {
  if (!raw) return { ...DEFAULT_STUDIO_LAYOUT, collapsedPanels: { ...DEFAULT_STUDIO_LAYOUT.collapsedPanels } };
  try {
    const value = JSON.parse(raw) as Partial<StudioLayout>;
    const mode = MODES.includes(value.mode as StudioMode) ? (value.mode as StudioMode) : "compact";
    const maximized = MAXIMIZED.includes(value.maximized as StudioMaximize)
      ? (value.maximized as StudioMaximize)
      : "none";
    return clampStudioLayout(
      {
        ...DEFAULT_STUDIO_LAYOUT,
        ...value,
        mode,
        maximized,
        collapsedLeft: Boolean(value.collapsedLeft),
        collapsedRight: Boolean(value.collapsedRight),
        collapsedTimeline: Boolean(value.collapsedTimeline),
        collapsedPanels: {
          ...DEFAULT_STUDIO_LAYOUT.collapsedPanels,
          ...(value.collapsedPanels ?? {}),
        },
      },
      { width: 1600, height: 900 },
    );
  } catch {
    return { ...DEFAULT_STUDIO_LAYOUT, collapsedPanels: { ...DEFAULT_STUDIO_LAYOUT.collapsedPanels } };
  }
}

export const STUDIO_LAYOUT_STORAGE_KEY = "cup360.analysisStudio.layout.v1";

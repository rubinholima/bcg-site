export type StudioMode = "compact" | "codeboard" | "drawing" | "stats";
export type StudioMaximize = "none" | "video" | "left" | "right" | "timeline";
export type StudioPanel = "tags" | "labels" | "players" | "pitch";

export type StudioLayout = {
  mode: StudioMode;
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
  leftWidth: 440,
  rightWidth: 280,
  timelineHeight: 156,
  quadCol: 0.5,
  quadRow: 0.5,
  collapsedLeft: false,
  collapsedRight: false,
  collapsedTimeline: false,
  collapsedPanels: { tags: false, labels: false, players: false, pitch: false },
  maximized: "none",
  timelineZoom: 1,
};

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
  if (edge === "left") return clampStudioLayout({ ...layout, leftWidth: layout.leftWidth + deltaPx }, viewport);
  if (edge === "right") return clampStudioLayout({ ...layout, rightWidth: layout.rightWidth - deltaPx }, viewport);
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
  const width = Math.max(960, viewport.width);
  const height = Math.max(640, viewport.height);
  return {
    ...layout,
    leftWidth: Math.min(Math.max(layout.leftWidth, 300), width - 520),
    rightWidth: Math.min(Math.max(layout.rightWidth, 220), 420),
    timelineHeight: Math.min(Math.max(layout.timelineHeight, 96), Math.round(height * 0.42)),
    quadCol: Math.min(0.8, Math.max(0.2, layout.quadCol || 0.5)),
    quadRow: Math.min(0.8, Math.max(0.2, layout.quadRow || 0.5)),
    timelineZoom: Math.min(4, Math.max(1, layout.timelineZoom || 1)),
  };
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

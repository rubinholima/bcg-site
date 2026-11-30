export type StudioMode = "compact" | "codeboard" | "drawing" | "stats";
export type StudioMaximize = "none" | "video" | "left" | "right" | "timeline";

export type StudioLayout = {
  mode: StudioMode;
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  collapsedLeft: boolean;
  collapsedRight: boolean;
  collapsedTimeline: boolean;
  maximized: StudioMaximize;
};

export const DEFAULT_STUDIO_LAYOUT: StudioLayout = {
  mode: "compact",
  leftWidth: 440,
  rightWidth: 280,
  timelineHeight: 156,
  collapsedLeft: false,
  collapsedRight: false,
  collapsedTimeline: false,
  maximized: "none",
};

const MODES: StudioMode[] = ["compact", "codeboard", "drawing", "stats"];
const MAXIMIZED: StudioMaximize[] = ["none", "video", "left", "right", "timeline"];

export function switchStudioMode(layout: StudioLayout, mode: StudioMode): StudioLayout {
  return { ...layout, mode, maximized: "none" };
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
  };
}

export function serializeStudioLayout(layout: StudioLayout): string {
  return JSON.stringify(layout);
}

export function parseStudioLayout(raw: string | null | undefined): StudioLayout {
  if (!raw) return { ...DEFAULT_STUDIO_LAYOUT };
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
      },
      { width: 1600, height: 900 },
    );
  } catch {
    return { ...DEFAULT_STUDIO_LAYOUT };
  }
}

export const STUDIO_LAYOUT_STORAGE_KEY = "cup360.analysisStudio.layout.v1";

// Pure module shared by the rotation preview and all assignment entry points.
export function coverageWindow(distanceMs: number, copinha: boolean) {
  const gap = Math.abs(distanceMs) / 60_000;
  if (!copinha) return gap < 180 ? 'conflict' : 'consecutive';
  if (gap === 0) return 'direct';
  if (gap < 105) return 'overlap';
  return gap < 135 ? 'attention' : 'consecutive';
}

export type CoverageWindow = ReturnType<typeof coverageWindow>;

export function blocksLive(kind: CoverageWindow) {
  return kind === 'direct' || kind === 'overlap' || kind === 'conflict';
}

/** Janela virtual do clipe. Não gera arquivo de vídeo. */
export function virtualClipBounds(
  eventMs: number,
  preMs: number,
  postMs: number,
  durationMs?: number | null,
): { startMs: number; endMs: number } {
  const startMs = Math.max(0, eventMs - Math.max(0, preMs));
  let endMs = eventMs + Math.max(0, postMs);
  if (durationMs != null && durationMs > 0) endMs = Math.min(durationMs, endMs);
  if (endMs < startMs) endMs = startMs;
  return { startMs, endMs };
}

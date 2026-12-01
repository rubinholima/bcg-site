import { clientToVideoNorm } from "@/lib/analysis-studio-082";
import { displayedVideoRect } from "@/lib/analysis-studio-completion";

/** Superfície tática do Analysis Studio. Coordenadas gravadas continuam 0–1. */
export const TACTICAL_VIEWBOX = { width: 100, height: 68 };

export type Box = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };
export type ClientRect = { left: number; top: number; width: number; height: number };

export function svgContentRect(box: Size, viewBox: Size = TACTICAL_VIEWBOX): Box {
  return displayedVideoRect(box, viewBox);
}

/**
 * Converte o ponteiro para a fração 0–1 da área útil do SVG (preserveAspectRatio meet).
 * Clique fora do conteúdo retorna null. Não aplica devicePixelRatio.
 */
export function clientToSvgNorm(input: {
  clientX: number;
  clientY: number;
  rect: ClientRect;
  viewBox?: Size;
}): { x: number; y: number } | null {
  const viewBox = input.viewBox ?? TACTICAL_VIEWBOX;
  if (input.rect.width <= 0 || input.rect.height <= 0) return null;
  const content = svgContentRect(input.rect, viewBox);
  return clientToVideoNorm(
    { x: input.clientX - input.rect.left, y: input.clientY - input.rect.top },
    content,
  );
}

export function normToSvgUser(
  point: { x: number; y: number },
  viewBox: Size = TACTICAL_VIEWBOX,
): { x: number; y: number } {
  return { x: point.x * viewBox.width, y: point.y * viewBox.height };
}

export function svgUserToNorm(
  point: { x: number; y: number },
  viewBox: Size = TACTICAL_VIEWBOX,
): { x: number; y: number } {
  return { x: point.x / viewBox.width, y: point.y / viewBox.height };
}

export function vx(normalizedX: number): number {
  return normalizedX * TACTICAL_VIEWBOX.width;
}

export function vy(normalizedY: number): number {
  return normalizedY * TACTICAL_VIEWBOX.height;
}

/** Um único fator de backing store. Não multiplicar de novo por devicePixelRatio. */
export function cssLocalToBacking(
  local: { x: number; y: number },
  css: Size,
  backing: Size,
): { x: number; y: number } {
  const width = css.width > 0 ? css.width : 1;
  const height = css.height > 0 ? css.height : 1;
  return {
    x: (local.x * backing.width) / width,
    y: (local.y * backing.height) / height,
  };
}

/**
 * Ponto normalizado 0–1 da imagem exibida (letterbox), não da caixa externa.
 * Fora da imagem retorna null.
 */
export function clientToDisplayedVideoNorm(input: {
  clientX: number;
  clientY: number;
  rect: ClientRect;
  source: Size;
}): { x: number; y: number } | null {
  if (input.rect.width <= 0 || input.rect.height <= 0) return null;
  const content = displayedVideoRect(input.rect, input.source);
  return clientToVideoNorm(
    { x: input.clientX - input.rect.left, y: input.clientY - input.rect.top },
    content,
  );
}

export function undoDocument<T>(history: T[], current: T, redo: T[]): { history: T[]; current: T; redo: T[] } | null {
  const prev = history[history.length - 1];
  if (!prev) return null;
  return { history: history.slice(0, -1), current: prev, redo: [...redo, current] };
}

export function redoDocument<T>(history: T[], current: T, redo: T[]): { history: T[]; current: T; redo: T[] } | null {
  const next = redo[redo.length - 1];
  if (!next) return null;
  return { history: [...history, current], current: next, redo: redo.slice(0, -1) };
}

export function displayedNormToClient(
  norm: { x: number; y: number },
  rect: ClientRect,
  source: Size,
): { x: number; y: number } {
  const content = displayedVideoRect(rect, source);
  return {
    x: rect.left + content.x + norm.x * content.width,
    y: rect.top + content.y + norm.y * content.height,
  };
}

/** Modelo vetorial unificado — coordenadas normalizadas 0–1 */

export const TACTICAL_VECTOR_SCHEMA_VERSION = 1;

export type TacticalTool =
  | "select"
  | "freehand"
  | "arrow"
  | "line"
  | "dashedLine"
  | "curvedArrow"
  | "dashedArrow"
  | "circle"
  | "ellipse"
  | "rect"
  | "polygon"
  | "playerOur"
  | "playerOpp"
  | "ball"
  | "zone"
  | "marker"
  | "text";

export type TacticalVectorObject =
  | {
      id: string;
      type: "freehand";
      color: string;
      strokeWidth: number;
      points: Array<{ x: number; y: number }>;
    }
  | {
      id: string;
      type: "arrow" | "line" | "dashedLine" | "curvedArrow" | "dashedArrow";
      color: string;
      strokeWidth: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx?: number;
      cy?: number;
    }
  | {
      id: string;
      type: "circle" | "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      color: string;
      fill?: string;
      opacity?: number;
      strokeWidth?: number;
    }
  | {
      id: string;
      type: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      fill?: string;
      opacity?: number;
    }
  | {
      id: string;
      type: "polygon";
      points: Array<{ x: number; y: number }>;
      color: string;
      fill?: string;
      opacity?: number;
    }
  | {
      id: string;
      type: "marker";
      x: number;
      y: number;
      n: number;
      color: string;
    }
  | {
      id: string;
      type: "playerOur" | "playerOpp";
      x: number;
      y: number;
      number?: string;
      label?: string;
      playerId?: string | null;
      opponentPlayerId?: string | null;
    }
  | {
      id: string;
      type: "ball";
      x: number;
      y: number;
      color?: string;
    }
  | {
      id: string;
      type: "zone";
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      opacity?: number;
    }
  | {
      id: string;
      type: "text";
      x: number;
      y: number;
      text: string;
      color: string;
      fontSize?: number;
    };

export type TacticalVectorDocument = {
  schemaVersion: number;
  objects: TacticalVectorObject[];
};

export function emptyTacticalDocument(): TacticalVectorDocument {
  return { schemaVersion: TACTICAL_VECTOR_SCHEMA_VERSION, objects: [] };
}

export function legacyStrokesToVector(
  strokes: Array<{ color: string; width: number; points: Array<{ x: number; y: number }> }>,
): TacticalVectorDocument {
  const objects: TacticalVectorObject[] = strokes.map((s, i) => ({
    id: `legacy-${i}`,
    type: "freehand",
    color: s.color,
    strokeWidth: s.width,
    points: s.points,
  }));
  return { schemaVersion: TACTICAL_VECTOR_SCHEMA_VERSION, objects };
}

export function readAnnotationStrokes(
  value: unknown,
): Array<{ color: string; width: number; points: Array<{ x: number; y: number }> }> {
  if (!Array.isArray(value)) return [];
  const strokes: Array<{ color: string; width: number; points: Array<{ x: number; y: number }> }> = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const stroke = item as { color?: unknown; width?: unknown; points?: unknown };
    if (!Array.isArray(stroke.points)) continue;
    const points: Array<{ x: number; y: number }> = [];
    for (const point of stroke.points) {
      if (!point || typeof point !== "object") continue;
      const raw = point as { x?: unknown; y?: unknown };
      if (typeof raw.x !== "number" || typeof raw.y !== "number" || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) continue;
      points.push({ x: raw.x, y: raw.y });
    }
    if (points.length < 2) continue;
    strokes.push({
      color: typeof stroke.color === "string" ? stroke.color : "#60a5fa",
      width: typeof stroke.width === "number" && Number.isFinite(stroke.width) ? stroke.width : 3,
      points,
    });
  }
  return strokes;
}

/** Junta vetor e traço livre só na tela. Não regrava o registro histórico. */
export function annotationPlaybackDocument(input: {
  vectorJson: TacticalVectorDocument | null;
  strokes?: unknown;
}): TacticalVectorDocument | null {
  const vectorObjects = input.vectorJson?.objects ?? [];
  const strokeObjects = legacyStrokesToVector(readAnnotationStrokes(input.strokes)).objects.filter(
    (object) => object.type === "freehand" && object.points.length > 1,
  );
  if (!vectorObjects.length && !strokeObjects.length) return null;
  if (!strokeObjects.length) return input.vectorJson;
  if (!vectorObjects.length) return { schemaVersion: TACTICAL_VECTOR_SCHEMA_VERSION, objects: strokeObjects };
  return {
    schemaVersion: input.vectorJson?.schemaVersion ?? TACTICAL_VECTOR_SCHEMA_VERSION,
    objects: [...vectorObjects, ...strokeObjects],
  };
}

export function normalizeCoord(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export function uid(): string {
  return `tv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

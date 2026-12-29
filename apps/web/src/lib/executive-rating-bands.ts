/** Faixas visuais executivas — apresentação apenas; metodologia canônica permanece em `classifyAverage`. */

export type ExecutiveVisualBandId =
  | "exceptional"
  | "high_priority"
  | "highlight"
  | "watch"
  | "low"
  | "unevaluated";

export const EXECUTIVE_VISUAL_BAND_OPTIONS: Array<{ id: ExecutiveVisualBandId | ""; label: string }> = [
  { id: "", label: "Todas as faixas executivas" },
  { id: "exceptional", label: "9–10: Destaque excepcional" },
  { id: "high_priority", label: "8–<9: Alta prioridade" },
  { id: "highlight", label: ">7–<8: Destaque" },
  { id: "watch", label: "5–7: Acompanhamento" },
  { id: "low", label: "<5: Baixa prioridade" },
  { id: "unevaluated", label: "Sem avaliação elegível" },
];

export function parseDisplayAverage(displayAverage: string | null | undefined): number | null {
  if (displayAverage == null || displayAverage === "") return null;
  const value = Number(displayAverage);
  return Number.isFinite(value) ? value : null;
}

/** Limites com valor bruto (sem arredondar para faixa). */
export function executiveVisualBand(average: number | null | undefined): ExecutiveVisualBandId {
  if (average == null || !Number.isFinite(average)) return "unevaluated";
  if (average >= 9) return "exceptional";
  if (average >= 8) return "high_priority";
  if (average > 7) return "highlight";
  if (average >= 5) return "watch";
  return "low";
}

export function executiveBandLabel(id: ExecutiveVisualBandId): string {
  return EXECUTIVE_VISUAL_BAND_OPTIONS.find((item) => item.id === id)?.label ?? id;
}

export function executiveBandTone(id: ExecutiveVisualBandId): string {
  switch (id) {
    case "exceptional":
      return "border-amber-400/50 bg-amber-500/10 text-amber-100";
    case "high_priority":
      return "border-violet-400/50 bg-violet-500/10 text-violet-100";
    case "highlight":
      return "border-sky-400/50 bg-sky-500/10 text-sky-100";
    case "watch":
      return "border-zinc-500/50 bg-zinc-800/80 text-foreground";
    case "low":
      return "border-red-400/40 bg-red-500/10 text-red-100";
    default:
      return "border-border bg-muted/30 text-muted-foreground";
  }
}
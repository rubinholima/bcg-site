"use client";

import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatScoutingRating } from "@/lib/captacao-types";

const STEPS = Array.from({ length: 21 }, (_, index) => index / 2);

export function ScoutingScoreControl({
  score,
  onChange,
}: {
  score: number | null;
  onChange: (score: number | null) => void;
}) {
  const stars = score == null ? null : score / 2;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center">
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = stars != null && stars >= star;
          const half = stars != null && !filled && stars >= star - 0.5;
          return (
            <button key={star} type="button" className="min-h-11 min-w-9 rounded p-1" aria-label={`${star * 2} de 10`} onClick={() => onChange(star * 2)}>
              <Star className={cn("h-5 w-5", filled || half ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40", half && "opacity-60")} />
            </button>
          );
        })}
      </div>
      <select
        value={score == null ? "" : String(score)}
        onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
        className="h-11 rounded border border-border bg-background px-2 text-foreground"
        aria-label="Nota de 0 a 10"
      >
        <option value="">Sem nota</option>
        {STEPS.map((step) => <option key={step} value={step}>{step.toFixed(1)}</option>)}
      </select>
      <span className="text-sm tabular-nums">{formatScoutingRating(score)}</span>
    </div>
  );
}

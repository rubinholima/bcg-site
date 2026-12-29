"use client";

import { Star } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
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
          const fill = Math.max(0, Math.min(1, (stars ?? 0) - star + 1)) * 100;
          return (
            <button key={star} type="button" className="min-h-11 min-w-9 rounded p-1" aria-label={`${star * 2} de 10`} onClick={() => onChange(star * 2)}>
              <span className="relative block size-6 text-muted-foreground/40">
                <Star />
                <span className="absolute inset-0 overflow-hidden text-amber-400" style={{ width: fill + "%" }}>
                  <Star className="min-w-6 fill-current" />
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <NativeSelect
        value={score == null ? "" : String(score)}
        onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
        className="h-11 rounded border border-border bg-background px-2 text-foreground"
        aria-label="Nota de 0 a 10"
      >
        <option value="">Sem nota</option>
        {STEPS.map((step) => <option key={step} value={step}>{step.toFixed(1)}</option>)}
      </NativeSelect>
      <span className="text-sm tabular-nums">{formatScoutingRating(score)}</span>
    </div>
  );
}

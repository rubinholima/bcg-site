import { cn } from "@/lib/utils";

/** Classes canônicas dos botões de grupo na ficha do atleta (Visão Geral, Histórico, Dossiê…). */
export function playerRecordGroupButtonClass(active: boolean, compact = false, ultraCompact = false): string {
  return cn(
    "shrink-0 rounded-lg border font-medium transition-all duration-200",
    ultraCompact
      ? "min-h-[30px] px-2 py-1 text-[11px] rounded-md"
      : compact
        ? "min-h-[36px] px-2.5 py-1.5 text-xs"
        : "min-h-[44px] px-4 py-2.5 text-sm",
    active
      ? "border-violet-500/45 bg-violet-500/12 text-violet-950 shadow-sm dark:text-violet-100 dark:shadow-[0_0_0_1px_rgba(139,92,246,0.25)]"
      : "border-border/70 bg-muted/40 text-foreground/80 hover:border-violet-500/30 hover:bg-muted/70 dark:bg-zinc-900/40 dark:text-zinc-300 dark:hover:text-zinc-100",
  );
}

export type QuotationDialogMode = "normal" | "maximized";

export function toggleQuotationDialogMode(mode: QuotationDialogMode): QuotationDialogMode {
  return mode === "maximized" ? "normal" : "maximized";
}

/** O formulário só reinicia na abertura. Maximizar ou restaurar não apaga os campos. */
export function shouldResetQuotationForm(wasOpen: boolean, open: boolean): boolean {
  return open && !wasOpen;
}

export function quotationDialogFrame(mode: QuotationDialogMode): string {
  if (mode === "maximized") {
    return "h-[calc(100dvh-0.75rem)] max-h-[calc(100dvh-0.75rem)] w-[calc(100vw-0.75rem)] max-w-none";
  }
  return "h-[min(44rem,calc(100dvh-1.5rem))] max-h-[calc(100dvh-1.5rem)] w-[min(56rem,calc(100vw-0.75rem))]";
}

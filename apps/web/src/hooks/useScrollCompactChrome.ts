"use client";

import { useEffect, useState } from "react";

const DEFAULT_THRESHOLD = 20;

/** Compacta cabeçalhos sticky da ficha do atleta após rolar a página. */
export function useScrollCompactChrome(threshold = DEFAULT_THRESHOLD) {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const update = () => setCompact(window.scrollY > threshold);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [threshold]);

  return compact;
}
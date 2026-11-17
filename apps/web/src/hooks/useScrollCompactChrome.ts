"use client";

import { useEffect, useState } from "react";

const DEFAULT_THRESHOLD = 24;

function getDashboardScrollTop(): number {
  if (typeof document === "undefined") return 0;
  const el = document.querySelector(".dashboard-scroll");
  if (el instanceof HTMLElement) return el.scrollTop;
  return window.scrollY;
}

/** Compacta chrome da ficha ao rolar o painel principal do dashboard (`.dashboard-scroll`). */
export function useScrollCompactChrome(threshold = DEFAULT_THRESHOLD) {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const update = () => setCompact(getDashboardScrollTop() > threshold);

    update();

    const scrollEl = document.querySelector(".dashboard-scroll");
    const target: HTMLElement | Window = scrollEl instanceof HTMLElement ? scrollEl : window;

    target.addEventListener("scroll", update, { passive: true });
    return () => target.removeEventListener("scroll", update);
  }, [threshold]);

  return compact;
}
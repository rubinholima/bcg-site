"use client";

import { useEffect, useState } from "react";

const SHOW_AFTER = 140;
const HIDE_BEFORE = 48;

function getDashboardScrollTop(): number {
  if (typeof document === "undefined") return 0;
  const el = document.querySelector(".dashboard-scroll");
  if (el instanceof HTMLElement) return el.scrollTop;
  return window.scrollY;
}

/**
 * Faixa extra (foto + Salvar) depois que o cabeçalho grande saiu da tela.
 * Limiares diferentes para aparecer e sumir — evita o tremor na fronteira.
 */
export function useScrollPinnedChrome() {
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const update = () => {
      const y = getDashboardScrollTop();
      setPinned((prev) => (prev ? y > HIDE_BEFORE : y > SHOW_AFTER));
    };

    update();

    const scrollEl = document.querySelector(".dashboard-scroll");
    const target: HTMLElement | Window = scrollEl instanceof HTMLElement ? scrollEl : window;
    target.addEventListener("scroll", update, { passive: true });
    return () => target.removeEventListener("scroll", update);
  }, []);

  return pinned;
}

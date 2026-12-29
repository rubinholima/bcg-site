"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { TryoutDossier } from "@/lib/tryout-workflow-types";

export type TryoutCoachEvaluationsLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; weeklyEvaluations: TryoutDossier["weeklyEvaluations"] }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string };

function errorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const code = (error as { status?: unknown }).status;
    return typeof code === "number" ? code : undefined;
  }
  return undefined;
}

export function useTryoutManagerCoachEvaluations(prospectId: string | null | undefined, enabled: boolean) {
  const [state, setState] = useState<TryoutCoachEvaluationsLoadState>({ status: "idle" });

  const load = useCallback(async () => {
    if (!prospectId || !enabled) {
      setState({ status: "idle" });
      return;
    }
    setState({ status: "loading" });
    try {
      const { data } = await api.get<TryoutDossier>(`/tryout-workflow/prospects/${prospectId}/dossier`);
      setState({ status: "ready", weeklyEvaluations: data.weeklyEvaluations ?? [] });
    } catch (error) {
      const status = errorStatus(error);
      const message =
        error instanceof Error && error.message ? error.message : "Não foi possível carregar as avaliações.";
      if (status === 401 || status === 403) {
        setState({
          status: "forbidden",
          message: "Sem permissão para ver as avaliações do treinador. Verifique o acesso ao módulo Try Out.",
        });
      } else {
        setState({
          status: "error",
          message,
        });
      }
    }
  }, [prospectId, enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  const blocksDecision =
    enabled &&
    (state.status === "loading" || state.status === "error" || state.status === "forbidden");

  return { state, reload: load, blocksDecision };
}
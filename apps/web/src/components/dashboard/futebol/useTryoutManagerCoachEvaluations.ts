"use client";

import { useCallback } from "react";
import { api } from "@/lib/api";
import type { ScoutingProspect } from "@/lib/captacao-types";
import type { TryoutDossier, TryoutWeeklyEvaluationRow } from "@/lib/tryout-workflow-types";
import { useTryoutRequest } from "./useTryoutRequest";

export type TryoutCoachEvaluationsLoadState =
  | { status: "loading" }
  | { status: "ready"; weeklyEvaluations: TryoutWeeklyEvaluationRow[] }
  | { status: "blocked"; message: string; weeklyEvaluations: TryoutWeeklyEvaluationRow[] }
  | { status: "forbidden" | "error"; message: string };

function validWeek(row: TryoutWeeklyEvaluationRow, prospectId: string, tenantId: string) {
  return (
    row?.prospectId === prospectId && row.tenantId === tenantId &&
    typeof row.id === "string" && !!row.id.trim() &&
    Number.isInteger(row.cycleNumber) && row.cycleNumber > 0 &&
    typeof row.evaluatedAt === "string" && Number.isFinite(Date.parse(row.evaluatedAt)) &&
    (row.staffName == null || typeof row.staffName === "string") &&
    typeof row.descriptiveObservation === "string" && !!row.descriptiveObservation.trim() &&
    typeof row.justification === "string" && !!row.justification.trim() &&
    ["mais_uma_semana", "aprovado", "reprovado"].includes(row.outcome) &&
    [row.technicalRating, row.physicalRating, row.tacticalRating, row.cognitiveRating]
      .every((score) => Number.isFinite(score) && score >= 0 && score <= 5)
  );
}

function reviewHistory(
  data: TryoutDossier,
  prospectId: string,
  tenantId: string,
  updatedAt: string,
): TryoutCoachEvaluationsLoadState {
  const prospect = data?.prospect;
  if (
    prospect?.id !== prospectId || prospect.tenantId !== tenantId ||
    prospect.updatedAt !== updatedAt || prospect.tryoutWorkflowStage !== "aguardando_gerencia"
  ) {
    return { status: "error", message: "O dossiê não corresponde à ficha atual. Atualize os dados do atleta." };
  }
  const rows = data.weeklyEvaluations;
  if (!Array.isArray(rows) || !rows.every((row) => validWeek(row, prospectId, tenantId))) {
    return { status: "error", message: "O histórico semanal está indisponível ou contém dados inválidos." };
  }
  if (!rows.length && data.coachEvaluation === null) {
    return { status: "blocked", weeklyEvaluations: rows, message: "Falta a avaliação obrigatória do treinador." };
  }

  const cycle = prospect.tryoutCycleNumber;
  const current = rows[rows.length - 1];
  // O dossiê entrega os ciclos em ordem crescente. A primeira semana também cobre o ciclo inicial zero.
  if (
    cycle == null || !Number.isInteger(cycle) || cycle < 0 || rows.length !== Math.max(1, cycle) ||
    !current || data.coachEvaluation?.id !== current.id ||
    new Set(rows.map((row) => row.id)).size !== rows.length ||
    rows.some((row, index) =>
      row.cycleNumber !== index + 1 || (row !== current && row.outcome !== "mais_uma_semana")
    )
  ) {
    return {
      status: "blocked",
      weeklyEvaluations: rows,
      message: "Histórico semanal incompleto ou desatualizado. Confira os dados antes de decidir.",
    };
  }
  if (!validWeek(data.coachEvaluation, prospectId, tenantId) ||
      data.coachEvaluation.cycleNumber !== current.cycleNumber ||
      data.coachEvaluation.outcome !== current.outcome) {
    return { status: "error", message: "A última avaliação não corresponde ao histórico semanal." };
  }
  if (current.outcome !== "aprovado") {
    return { status: "blocked", weeklyEvaluations: rows, message: "Falta a aprovação do treinador na semana atual." };
  }
  return { status: "ready", weeklyEvaluations: rows };
}

export function useTryoutManagerCoachEvaluations(
  { id, tenantId, updatedAt }: ScoutingProspect,
  enabled: boolean,
) {
  const fetchHistory = useCallback(async (signal: AbortSignal) => {
    if (!id || !tenantId || !updatedAt || !Number.isFinite(Date.parse(updatedAt))) {
      throw new Error("Ficha incompleta.");
    }
    const { data } = await api.get<TryoutDossier>(
      `/tryout-workflow/prospects/${encodeURIComponent(id)}/dossier`, { signal },
    );
    return reviewHistory(data, id, tenantId, updatedAt);
  }, [id, tenantId, updatedAt]);

  const { data, failed, error } = useTryoutRequest(enabled ? fetchHistory : null);
  let state: TryoutCoachEvaluationsLoadState = data ?? { status: "loading" };
  if (failed) {
    const code = error && typeof error === "object" && "status" in error ? error.status : undefined;
    state = code === 401 || code === 403
      ? { status: "forbidden", message: "Sem permissão para ver as avaliações do treinador." }
      : { status: "error", message: "Não foi possível carregar as avaliações do treinador." };
  }
  return { state, blocksDecision: enabled && state.status !== "ready" };
}

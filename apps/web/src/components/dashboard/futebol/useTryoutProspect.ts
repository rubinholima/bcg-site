"use client";

import { useCallback } from "react";
import { api } from "@/lib/api";
import type { ScoutingProspect } from "@/lib/captacao-types";
import { useTryoutRequest } from "./useTryoutRequest";

export function useTryoutProspect(prospectId: string, tenantId: string) {
  const fetchProspect = useCallback(async (signal: AbortSignal) => {
    if (!prospectId) throw new Error("Atleta não informado.");
    const { data } = await api.get<ScoutingProspect>(
      `/captacao/prospects/${encodeURIComponent(prospectId)}`, { signal },
    );
    if (
      data?.id !== prospectId || !data.tenantId || (tenantId && data.tenantId !== tenantId) ||
      !data.name?.trim() || !("tryoutWorkflowStage" in data) || !("managerDecision" in data)
    ) {
      throw new Error("Ficha incompatível com o atleta ou clube selecionado.");
    }
    if (data.tryoutWorkflowStage === "aguardando_gerencia") {
      const scores = [
        data.overallRating, data.technicalRating, data.physicalRating, data.tacticalRating, data.cognitiveRating,
      ];
      // A API devolve null quando a captação não atribuiu nota.
      if (
        scores.some((score) => score !== null &&
          (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 10)) ||
        [data.descriptiveObservation, data.observationText, data.notes, data.strengths, data.recommendation]
          .some((value) => value !== null && typeof value !== "string")
      ) {
        throw new Error("Avaliação da captação incompleta ou inválida.");
      }
    }
    return data;
  }, [prospectId, tenantId]);
  return useTryoutRequest(fetchProspect);
}

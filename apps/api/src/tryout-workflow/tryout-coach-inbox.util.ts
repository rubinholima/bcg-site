export const COACH_TRYOUT_LIST_PATH = "/dashboard/futebol/treinadores/tryouts";

export type CoachTryoutTaskStatus = "awaiting" | "in_progress" | "submitted" | "additional";

const OPEN_STATUSES = new Set<CoachTryoutTaskStatus>(["awaiting", "in_progress", "additional"]);

export function coachEvaluationPath(prospectId: string): string {
  return `${COACH_TRYOUT_LIST_PATH}/${prospectId}`;
}

/** Aviso antigo traz "Tryout {id}" no texto. Sem id, cai na lista do treinador. */
export function destinationFromTryoutNotice(input: {
  title?: string | null;
  message?: string | null;
}): string | null {
  const title = input.title?.trim() ?? "";
  const message = input.message ?? "";
  const coachNotice =
    title === "Nova avaliação de Tryout" ||
    message.includes("avaliação de atleta pendente");
  if (!coachNotice) return null;
  const marker = message.match(/Tryout\s+([A-Za-z0-9_-]+)/);
  if (marker?.[1]) return coachEvaluationPath(marker[1]);
  return COACH_TRYOUT_LIST_PATH;
}

export function classifyCoachTryoutTask(input: {
  stage: string | null | undefined;
  cycleNumber: number | null | undefined;
  evaluations: Array<{ cycleNumber: number; outcome: string }>;
}): CoachTryoutTaskStatus | null {
  const stage = input.stage ?? "";
  const cycle = input.cycleNumber && input.cycleNumber > 0 ? input.cycleNumber : 1;
  const current = input.evaluations.find((row) => row.cycleNumber === cycle);
  const previousExtra = input.evaluations.some(
    (row) => row.cycleNumber < cycle && row.outcome === "mais_uma_semana",
  );
  const closed =
    stage === "aguardando_gerencia" ||
    stage === "reprovado" ||
    stage === "aprovado_documentacao" ||
    stage === "concluido";
  if (current && closed) return "submitted";
  if (
    !current &&
    previousExtra &&
    (stage === "em_avaliacao_campo" || stage === "aguardando_treinador" || stage === "liberado_campo")
  ) {
    return "additional";
  }
  if (current) return "submitted";
  if (closed) return "submitted";
  if (!stage) return null;
  if (stage === "em_avaliacao_campo") return "in_progress";
  return "awaiting";
}

export function isOpenCoachTryoutTask(status: CoachTryoutTaskStatus | null): boolean {
  return status != null && OPEN_STATUSES.has(status);
}

export function pendingAthleteCount(
  items: Array<{ prospectId: string; status: CoachTryoutTaskStatus }>,
): number {
  return new Set(
    items.filter((item) => isOpenCoachTryoutTask(item.status)).map((item) => item.prospectId),
  ).size;
}

export function staffIdsForCoachEmail(
  staff: Array<{ id: string; email?: string | null }>,
  email: string | null | undefined,
): string[] {
  const needle = email?.trim().toLowerCase() ?? "";
  if (!needle) return [];
  return staff
    .filter((row) => (row.email ?? "").trim().toLowerCase() === needle)
    .map((row) => row.id);
}

export const COACH_TRYOUT_LIST_PATH = "/dashboard/futebol/treinadores/tryouts";

export function coachEvaluationPath(prospectId: string): string {
  return `${COACH_TRYOUT_LIST_PATH}/${prospectId}`;
}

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

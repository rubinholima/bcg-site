export const COACH_TRYOUT_LIST_PATH = "/dashboard/futebol/treinadores/tryouts";

export function coachEvaluationPath(prospectId: string): string {
  return `${COACH_TRYOUT_LIST_PATH}/${prospectId}`;
}

function tryoutIdFromMarkerLine(message: string): string | null {
  for (const rawLine of message.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^Tryout\s+([A-Za-z0-9_-]+)$/);
    const id = match?.[1];
    if (id && /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(id)) return id;
  }
  return null;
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
  const id = tryoutIdFromMarkerLine(message);
  if (!id) return COACH_TRYOUT_LIST_PATH;
  return coachEvaluationPath(id);
}

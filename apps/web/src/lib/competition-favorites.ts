const STORAGE_KEY = "cup360-competition-favorites";

export function readCompetitionFavorites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function toggleCompetitionFavorite(id: string): string[] {
  const current = new Set(readCompetitionFavorites());
  if (current.has(id)) current.delete(id);
  else current.add(id);
  const next = [...current];
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
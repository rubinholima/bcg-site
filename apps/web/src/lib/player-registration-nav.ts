/** Seções internas da aba Cadastro › Dados — usadas no seletor unificado da ficha. */
export const PLAYER_REG_SECTIONS = [
  { id: "identificacao", label: "Identificação" },
  { id: "pessoal", label: "Pessoal e contato" },
  { id: "esportivo", label: "Esportivo" },
  { id: "contratos", label: "Contratos e documentos" },
  { id: "logistica", label: "Logística" },
] as const;

export type PlayerRegSectionId = (typeof PLAYER_REG_SECTIONS)[number]["id"];

const REG_IDS = new Set<string>(PLAYER_REG_SECTIONS.map((s) => s.id));

export function parsePlayerRegSectionId(raw: string | null | undefined): PlayerRegSectionId | null {
  const v = raw?.trim().toLowerCase();
  if (!v) return null;
  if (v === "contratos" || v === "juridico" || v === "documentos") return "contratos";
  if (REG_IDS.has(v)) return v as PlayerRegSectionId;
  return null;
}
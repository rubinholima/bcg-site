import { formatDateDayMonYear } from "@/lib/format-date";
export interface PlayerEconomicRight {
  id: string;
  clubName: string;
  percentage: number;
}

export interface PlayerContractRow {
  id: string;
  source: "juridico" | "rh" | "beatscode" | "athlete";
  displayId: string;
  startDate: string | null;
  endDate: string | null;
  economicRightsClub: string | null;
  status: string;
  contractType: string;
  destinationClub: string | null;
  executionPercent: number | null;
  juridicoDocumentId?: string;
  rhEmploymentId?: string;
  fileUrl?: string | null;
  beatscodeContractId?: number;
  athleteContractId?: string;
  isLegacyImport?: boolean;
  signedAttachmentId?: string | null;
}

export interface PlayerContractsOverview {
  economicRights: PlayerEconomicRight[];
  contracts: PlayerContractRow[];
  tenantName: string;
}

export const LEGAL_CONTRACT_TYPE_LABELS: Record<string, string> = {
  contrato_trabalho: "Contrato de trabalho",
  contrato_imagem: "Contrato de imagem",
  formacao: "Contrato de formação",
  rescisao: "Termo de rescisão",
  transferencia: "Termo de transferência",
  aditivo: "Aditivo contratual",
  procuração: "Procuração",
  nda: "NDA / Confidencialidade",
  outro: "Outro",
};

export const RH_CONTRACT_TYPE_LABELS: Record<string, string> = {
  CLT: "CLT",
  PJ: "PJ",
  estagio: "Estágio",
  atleta: "Contrato de atleta",
};

export const LEGAL_STATUS_LABELS: Record<string, string> = {
  draft: "Rascunho",
  pending_signature: "Aguardando assinatura",
  signed: "Ativo",
  expired: "Expirado",
  cancelled: "Cancelado",
};

export const RH_STATUS_LABELS: Record<string, string> = {
  ativo: "Ativo",
  afastado: "Afastado",
  desligado: "Encerrado",
};

export function formatContractDate(d: string | Date | null | undefined): string {
  const calendar = calendarDateParts(d);
  if (!calendar) return "—";
  return formatDateDayMonYear(`${calendar.year}-${calendar.month}-${calendar.day}`);
}

/** dd/mm/aaaa a partir do dia de calendário, sem fuso. */
export function formatContractDateNumeric(d: string | Date | null | undefined): string {
  const calendar = calendarDateParts(d);
  if (!calendar) return "—";
  return `${calendar.day}/${calendar.month}/${calendar.year}`;
}

function calendarDateParts(d: string | Date | null | undefined): { year: string; month: string; day: string } | null {
  if (!d) return null;
  if (typeof d === "string") {
    const match = d.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return { year: match[1], month: match[2], day: match[3] };
  }
  if (Number.isNaN(d.getTime())) return null;
  return {
    year: String(d.getUTCFullYear()),
    month: String(d.getUTCMonth() + 1).padStart(2, "0"),
    day: String(d.getUTCDate()).padStart(2, "0"),
  };
}

export function computeExecutionPercent(
  startDate: string | Date | null | undefined,
  endDate: string | Date | null | undefined,
  status?: string | null,
): number | null {
  if (status === "DRAFT") return null;
  const start = calendarDateParts(startDate);
  const end = calendarDateParts(endDate);
  if (!start || !end) return null;
  const startUtc = Date.UTC(Number(start.year), Number(start.month) - 1, Number(start.day));
  const endUtc = Date.UTC(Number(end.year), Number(end.month) - 1, Number(end.day));
  if (endUtc <= startUtc) return null;
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const total = endUtc - startUtc;
  const elapsed = Math.min(Math.max(today - startUtc, 0), total);
  return Math.round((elapsed / total) * 100);
}

export function displayContractId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return String((hash % 9000) + 100);
}

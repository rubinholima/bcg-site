import { COACHING_STAFF_ROLES } from './tryout-workflow.constants';

const COACHING_ROLE_SET = new Set<string>(COACHING_STAFF_ROLES);

/** Normaliza cargo cadastrado (slug ou nome da função RH) para comparação. */
export function normalizeStaffRoleKey(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Comissão técnica grava `TechnicalStaff.role` com o nome da função (ex.: "Técnico"),
 * enquanto o fluxo antigo comparava só o slug (`tecnico`).
 */
export function coachingRoleSlug(value: string | null | undefined): string | null {
  const norm = normalizeStaffRoleKey(value);
  if (!norm) return null;
  const underscored = norm.replace(/ /g, '_');
  if (COACHING_ROLE_SET.has(underscored)) return underscored;
  if (norm.includes('goleir')) return 'treinador_goleiros';
  if (norm.includes('auxiliar')) return 'auxiliar_tecnico';
  if (norm.includes('preparador')) return 'preparador_fisico';
  if (norm.includes('desempenho')) return 'analista_desempenho';
  if (norm.includes('tecnico') || norm === 'treinador' || norm.startsWith('treinador ')) {
    return 'tecnico';
  }
  return null;
}

export function isEligibleTryoutCoach(input: {
  role?: string | null;
  jobRoleName?: string | null;
  jobRoleCode?: string | null;
}): boolean {
  return Boolean(
    coachingRoleSlug(input.role) ||
      coachingRoleSlug(input.jobRoleName) ||
      coachingRoleSlug(input.jobRoleCode),
  );
}

/** Sem data de fim, ou contrato ainda vigente. */
export function isActiveTechnicalStaff(
  contractEnd: Date | string | null | undefined,
  now = new Date(),
): boolean {
  if (!contractEnd) return true;
  const end = contractEnd instanceof Date ? contractEnd : new Date(contractEnd);
  if (Number.isNaN(end.getTime())) return true;
  return end.getTime() >= now.getTime();
}

import {
  isActiveTechnicalStaff,
  normalizeStaffRoleKey,
} from '../tryout-workflow/tryout-coach-eligibility.util';

export function isFisiologistaRole(role?: string | null): boolean {
  const normalized = normalizeStaffRoleKey(role).replace(/ /g, '');
  return normalized.includes('fisiologista');
}

function categoryKey(value: string): string {
  return normalizeStaffRoleKey(value).replace(/ /g, '');
}

/** Sem categorias cadastradas, o profissional atende o clube inteiro. */
export function staffCoversCategory(categories: unknown, category?: string | null): boolean {
  const list = Array.isArray(categories)
    ? categories.map((item) => String(item).trim()).filter(Boolean)
    : [];
  if (!list.length) return true;
  const target = category?.trim();
  if (!target) return true;
  const wanted = categoryKey(target);
  return list.some((item) => {
    const key = categoryKey(item);
    return key === wanted || key.includes(wanted) || wanted.includes(key);
  });
}

export function parseEmailList(raw?: string | null): string[] {
  return (raw ?? '')
    .split(/[,;]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 3);
}

export function resolveHealthPerformanceRecipients(input: {
  technicalStaff: Array<{
    role?: string | null;
    email?: string | null;
    categories?: unknown;
    contractEnd?: Date | string | null;
  }>;
  medicalStaff: Array<{ role?: string | null; email?: string | null }>;
  category?: string | null;
  configuredEmails?: string[];
  managerEmail?: string | null;
  now?: Date;
}): { emails: string[]; configurationWarning: string | null } {
  const manager = input.managerEmail?.trim().toLowerCase() ?? '';
  const accepted = new Map<string, string>();
  const push = (email?: string | null) => {
    const value = email?.trim() ?? '';
    if (value.length <= 3) return;
    if (manager && value.toLowerCase() === manager) return;
    const key = value.toLowerCase();
    if (!accepted.has(key)) accepted.set(key, value);
  };

  for (const staff of input.technicalStaff) {
    if (!isFisiologistaRole(staff.role)) continue;
    if (!isActiveTechnicalStaff(staff.contractEnd, input.now)) continue;
    if (!staffCoversCategory(staff.categories, input.category)) continue;
    push(staff.email);
  }
  for (const staff of input.medicalStaff) {
    if (!isFisiologistaRole(staff.role)) continue;
    push(staff.email);
  }
  for (const email of input.configuredEmails ?? []) push(email);

  const emails = [...accepted.values()];
  if (!emails.length) {
    return {
      emails: [],
      configurationWarning:
        'Nenhum fisiologista responsável está configurado para este clube e categoria. O e-mail não foi enviado.',
    };
  }
  return { emails, configurationWarning: null };
}

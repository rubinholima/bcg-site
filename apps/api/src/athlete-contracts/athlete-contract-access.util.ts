import { ForbiddenException } from '@nestjs/common';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';

const SUPER = 'super_admin';

export type AthleteContractAccess = {
  canView: boolean;
  canManage: boolean;
  canManageTypes: boolean;
  canViewFinancial: boolean;
  canViewRhSalary: boolean;
  canManageLegacy: boolean;
  canReport: boolean;
  canSubmitPerformance: boolean;
  canEditBonusRates: boolean;
  canValidateEvidence: boolean;
  canApproveTemplate: boolean;
  canApproveLegalObligation: boolean;
};

export function resolveAthleteContractAccess(
  role: string,
  moduleSlugs: string[],
): AthleteContractAccess {
  const isSuper = role === SUPER;
  const juridico = moduleSlugs.includes('juridico');
  const rh = moduleSlugs.includes('rh') || moduleSlugs.includes('adm_rh');
  const financeiro = moduleSlugs.includes('financeiro') || moduleSlugs.includes('adm_financeiro');
  const cadastros = moduleSlugs.includes('cadastros') || moduleSlugs.includes('futebol');

  const futebol = moduleSlugs.includes('futebol');
  const canView = isSuper || juridico || rh || cadastros || futebol;
  const canManage =
    isSuper ||
    juridico ||
    role === 'company_admin' ||
    role === 'diretoria' ||
    cadastros ||
    futebol;
  const canManageTypes = isSuper || juridico || role === 'company_admin';
  // Financeiro só com super_admin ou módulo financeiro explícito. Diretoria, clube, futebol, jurídico e RH não abrem isso sozinhos.
  const canViewFinancial = isSuper || financeiro;
  const canViewRhSalary = canViewFinancial;
  const canManageLegacy = canManage;
  const canReport = canView;

  return {
    canView,
    canManage,
    canManageTypes,
    canViewFinancial,
    canViewRhSalary,
    canManageLegacy,
    canReport,
    canSubmitPerformance: isSuper || futebol,
    canEditBonusRates: isSuper || financeiro,
    canValidateEvidence: isSuper || financeiro,
    canApproveTemplate: isSuper || juridico,
    canApproveLegalObligation: isSuper || juridico,
  };
}

export function assertAthleteContractAccess(
  access: AthleteContractAccess,
  action: keyof AthleteContractAccess,
): void {
  if (!access[action]) {
    throw new ForbiddenException('Sem permissão para esta ação contratual.');
  }
}

export function actorEmail(user: CognitoJwtPayload): string | null {
  return user.email ?? null;
}

export function actorSub(user: CognitoJwtPayload): string {
  return user.sub;
}

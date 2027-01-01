import type { Department, JobRole } from '@prisma/client';
import { isFootballManagementRole } from '../modules/football-domain-access.util';

/** Cargos RH de supervisão operacional do futebol (sem hardcode de pessoa). */
export function isFootballSupervisorJobRole(
  jobRole: Pick<JobRole, 'name' | 'code' | 'forFootball'> & { department?: Pick<Department, 'name'> | null },
): boolean {
  const name = jobRole.name.trim().toUpperCase();
  const code = (jobRole.code ?? '').trim().toUpperCase();
  if (/PSICOL|PSICOLOG|ENFERM|SAÚDE|SAUDE|JURID|JURÍD|RH\b|FINANCEIRO/.test(name)) return false;
  const supervisorToken =
    code === 'SUPERVISOR' ||
    code.endsWith('_SUPERVISOR') ||
    code.includes('SUPERVISOR_FUTEBOL') ||
    code.includes('SUPERVISOR DE FUTEBOL') ||
    /\bSUPERVISOR\b/.test(name);
  if (!supervisorToken) return false;
  if (jobRole.forFootball || /\bFUTEBOL\b/.test(name) || code === 'SUPERVISOR_FUTEBOL') return true;
  const dept = jobRole.department?.name?.toUpperCase() ?? '';
  return dept.includes('FUTEBOL') || dept.includes('TECNIC') || dept.includes('TÉCNIC');
}

export type CompetitionMatchEditAuthInput = {
  actorId: string;
  role: string | null | undefined;
  coordinatorModule: boolean;
  competitionCoordinatorUserId: string | null | undefined;
  footballSupervisor: boolean;
};

export function canEditCompetitionMatch(input: CompetitionMatchEditAuthInput): boolean {
  const role = (input.role ?? '').trim().toLowerCase();
  if (role === 'super_admin') return true;
  if (isFootballManagementRole(role)) return true;
  if (role === 'company_admin' && input.coordinatorModule) return true;
  if (input.competitionCoordinatorUserId && input.competitionCoordinatorUserId === input.actorId) return true;
  if (input.footballSupervisor) return true;
  return false;
}
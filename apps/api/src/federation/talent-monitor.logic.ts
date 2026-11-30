export const OPPORTUNITY_STAGES = [
  'identificado',
  'monitoramento',
  'segunda_avaliacao',
  'analise',
  'interesse',
  'contato',
  'negociacao',
  'encaminhado',
  'concluido',
  'encerrado',
] as const;

export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];

const NEXT: Record<OpportunityStage, OpportunityStage[]> = {
  identificado: ['monitoramento', 'encerrado'],
  monitoramento: ['segunda_avaliacao', 'analise', 'encerrado'],
  segunda_avaliacao: ['analise', 'encerrado'],
  analise: ['interesse', 'encerrado'],
  interesse: ['contato', 'encaminhado', 'encerrado'],
  contato: ['negociacao', 'encerrado'],
  negociacao: ['encaminhado', 'encerrado'],
  encaminhado: ['concluido', 'encerrado'],
  concluido: [],
  encerrado: [],
};

export const TRYOUT_STAGES = ['identificado', 'em_observacao', 'prioridade', 'tryout', 'negociacao', 'aprovado', 'cadastrado', 'recusado', 'arquivado'];

export function assertCanManageOpportunity(coordinator: boolean) {
  if (!coordinator) throw new Error('Oportunidade restrita à coordenação.');
}

export function planMonitor(existing: { status: string } | null) {
  if (existing?.status === 'active') throw new Error('Atleta já está em monitoramento.');
  return existing ? 'reactivate' as const : 'create' as const;
}

export function assertTransition(input: {
  current: string;
  next: string;
  reason?: string | null;
  guardianAuthorization: string;
}) {
  const allowed = NEXT[input.current as OpportunityStage] ?? [];
  if (!allowed.includes(input.next as OpportunityStage)) throw new Error('Transição não autorizada.');
  if (input.next === 'encerrado' && !input.reason?.trim()) throw new Error('Informe o motivo do encerramento.');
  if (input.next === 'contato' && input.guardianAuthorization !== 'registrada' && input.guardianAuthorization !== 'nao_se_aplica') {
    throw new Error('Contato exige autorização registrada ou confirmação de que não se aplica.');
  }
}

export function appendHistory(current: unknown, event: Record<string, unknown>) {
  const list = Array.isArray(current) ? current : [];
  return [...list, event];
}

export function countInterests(rows: Array<{ athleteId: string; kinds: string[] }>) {
  return {
    athletes: new Set(rows.map((row) => row.athleteId)).size,
    captacao: rows.filter((row) => row.kinds.includes('captacao_bcg')).length,
    agenciamento: rows.filter((row) => row.kinds.includes('agenciamento')).length,
    futuro: rows.filter((row) => row.kinds.includes('monitoramento_futuro')).length,
  };
}

export function participationState(onOfficialRoster: boolean) {
  return onOfficialRoster ? 'confirmado' as const : 'nao_confirmado' as const;
}

export function handoffPlan(prospectId: string | null) {
  return { prospectId, createProspect: prospectId == null, playerId: null as null, approveAdmission: false };
}

export function filterMonitors<T extends { stage: string; priority: string; kinds: string[]; coordinatorUserId: string | null; overdue: boolean; name: string }>(
  rows: T[],
  query: { stage?: string | null; interest?: string | null; priority?: string | null; coordinatorUserId?: string | null; overdue?: boolean; name?: string | null },
) {
  return rows.filter((row) => {
    if (query.stage && row.stage !== query.stage) return false;
    if (query.interest && !row.kinds.includes(query.interest)) return false;
    if (query.priority && row.priority !== query.priority) return false;
    if (query.coordinatorUserId && row.coordinatorUserId !== query.coordinatorUserId) return false;
    if (query.overdue && !row.overdue) return false;
    if (query.name && !row.name.toLowerCase().includes(query.name.trim().toLowerCase())) return false;
    return true;
  });
}

export function secondObservation(input: { athleteId: string; objectives: string; previousScore: number | null }) {
  return { athleteId: input.athleteId, objectives: input.objectives, preservedScore: input.previousScore };
}

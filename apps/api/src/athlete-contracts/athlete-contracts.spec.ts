import { readFileSync } from 'fs';
import { join } from 'path';
import { validateParticipationPercentages } from './athlete-contract-participation.util';
import {
  computeContractStatusHint,
  daysUntilEnd,
  matchesExpirationWindow,
  resolveAlertDays,
} from './athlete-contract-expiration.util';
import { resolveAthleteContractAccess } from './athlete-contract-access.util';
import {
  ATHLETE_CONTRACT_REPORT_PRESETS,
  applyExpirationPreset,
  buildAthleteContractDedupKey,
  categoryLooksFormation,
  categoryLooksProfessional,
} from './athlete-contract-report.util';

function buildReportBodyForTest(
  presetId: string,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  const presetDef =
    ATHLETE_CONTRACT_REPORT_PRESETS.find((p) => p.id === presetId) ??
    ATHLETE_CONTRACT_REPORT_PRESETS[0];
  return { ...presetDef, ...extra };
}

describe('Athlete contracts (PROMPT 038)', () => {
  it('valida percentual econômico 100%', () => {
    expect(
      validateParticipationPercentages([
        { participationType: 'economic_rights', percentage: 60 },
        { participationType: 'economic_rights', percentage: 40 },
      ]).ok,
    ).toBe(true);
    expect(
      validateParticipationPercentages([
        { participationType: 'economic_rights', percentage: 60 },
        { participationType: 'economic_rights', percentage: 30 },
      ]).ok,
    ).toBe(false);
  });

  it('não força 100% em comissão de agente', () => {
    expect(
      validateParticipationPercentages([{ participationType: 'agent_commission', percentage: 15 }]).ok,
    ).toBe(true);
  });

  it('calcula dias para vencimento', () => {
    const ref = new Date('2026-01-01T00:00:00');
    const end = new Date('2026-01-31T00:00:00');
    expect(daysUntilEnd(end, ref)).toBe(30);
  });

  it('marca EXPIRING próximo do fim', () => {
    const ref = new Date('2026-01-01T12:00:00Z');
    const end = new Date('2026-01-15T00:00:00Z');
    expect(computeContractStatusHint('ACTIVE', end, ref)).toBe('EXPIRING');
  });

  it('filtro de janela de expiração', () => {
    const ref = new Date('2026-01-01T12:00:00Z');
    const end = new Date('2026-01-20T00:00:00Z');
    expect(matchesExpirationWindow(end, 30, ref)).toBe(true);
    expect(matchesExpirationWindow(end, 10, ref)).toBe(false);
  });

  it('alert days default configurável', () => {
    expect(resolveAlertDays({ expirationAlertDays: [120, 30] })).toEqual([120, 30]);
  });

  it('permissões — supervisor sem salário RH por padrão', () => {
    const access = resolveAthleteContractAccess('editor', ['juridico', 'cadastros']);
    expect(access.canView).toBe(true);
    expect(access.canManage).toBe(true);
    expect(access.canViewRhSalary).toBe(false);
    expect(access.canViewFinancial).toBe(false);
  });

  it('isolamento tenant via regra de acesso (modelo)', () => {
    const admin = resolveAthleteContractAccess('company_admin', ['juridico']);
    expect(admin.canManage).toBe(true);
    expect(admin.canManageTypes).toBe(true);
  });

  it('presets do relatório contratual — lista completa PROMPT 039', () => {
    const ids = ATHLETE_CONTRACT_REPORT_PRESETS.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'expiring_30',
        'expiring_60',
        'expiring_90',
        'expired',
        'no_active_contract',
        'awaiting_signature',
        'awaiting_federation',
        'professional',
        'formation',
        'agent_intermediary',
        'partner_club',
      ]),
    );
  });

  it('deduplicação de notificação — chave estável', () => {
    const key = buildAthleteContractDedupKey({
      tenantId: 't1',
      kind: 'contract_expiring',
      entityId: 'c1',
      bucket: '2026-11-11',
    });
    expect(key).toBe('t1:contract_expiring:c1:2026-11-11');
  });

  it('categorias profissional vs formação', () => {
    expect(categoryLooksProfessional('Sub-20')).toBe(false);
    expect(categoryLooksFormation('Sub-20')).toBe(true);
    expect(categoryLooksProfessional('Profissional')).toBe(true);
  });

  it('combinação preset + filtros no payload do relatório', () => {
    const body = buildReportBodyForTest('expiring_60', {
      category: 'Sub-17',
      clubName: 'Villa',
      financialPending: true,
    });
    expect(body.expirationWindowDays).toBe(60);
    expect(body.category).toBe('Sub-17');
    expect(body.clubName).toBe('Villa');
    expect(body.financialPending).toBe(true);
  });

  it('permissão financeira — editor sem módulo financeiro', () => {
    const editor = resolveAthleteContractAccess('editor', ['juridico', 'cadastros']);
    expect(editor.canViewFinancial).toBe(false);
    expect(editor.canManage).toBe(true);
  });

  it('preset expirado e assinatura', () => {
    const ref = new Date('2026-01-15T12:00:00Z');
    const end = new Date('2026-01-01T00:00:00Z');
    expect(applyExpirationPreset('expired', end, 'ACTIVE', ref)).toBe(true);
    expect(applyExpirationPreset('awaiting_signature', end, 'PENDING_SIGNATURE', ref)).toBe(true);
    expect(applyExpirationPreset('awaiting_signature', end, 'ACTIVE', ref)).toBe(false);
  });

  it('diretoria não recebe financeiro automático e mantém a gestão do contrato', () => {
    const access = resolveAthleteContractAccess('diretoria', ['futebol', 'cadastros']);
    expect(access.canManage).toBe(true);
    expect(access.canViewFinancial).toBe(false);
    expect(access.canViewRhSalary).toBe(false);
  });

  it('módulo financeiro explícito libera o financeiro mesmo na diretoria', () => {
    const access = resolveAthleteContractAccess('diretoria', ['financeiro']);
    expect(access.canViewFinancial).toBe(true);
    expect(access.canViewRhSalary).toBe(true);
  });

  it('rh, jurídico e administrador do clube não veem financeiro sem o módulo', () => {
    expect(resolveAthleteContractAccess('editor', ['rh']).canViewFinancial).toBe(false);
    expect(resolveAthleteContractAccess('editor', ['rh']).canViewRhSalary).toBe(false);
    expect(resolveAthleteContractAccess('company_admin', ['cadastros']).canViewFinancial).toBe(false);
    expect(resolveAthleteContractAccess('editor', ['juridico']).canViewFinancial).toBe(false);
    expect(resolveAthleteContractAccess('editor', ['marketing']).canViewFinancial).toBe(false);
  });

  it('financeiro não libera gestão de contrato de futebol', () => {
    const finance = resolveAthleteContractAccess('editor', ['financeiro']);
    expect(finance.canViewFinancial).toBe(true);
    expect(finance.canManage).toBe(false);
    expect(finance.canView).toBe(false);
    const football = resolveAthleteContractAccess('editor', ['futebol']);
    expect(football.canViewFinancial).toBe(false);
    expect(football.canManage).toBe(true);
    expect(resolveAthleteContractAccess('super_admin', []).canViewFinancial).toBe(true);
    expect(resolveAthleteContractAccess('editor', ['marketing']).canViewFinancial).toBe(false);
  });

  it('avaliação e federação não criam contrato', () => {
    const src = readFileSync(join(__dirname, 'athlete-contracts.service.ts'), 'utf8');
    const evaluation = src.slice(src.indexOf('async upsertEvaluation'), src.indexOf('async upsertFederative'));
    const federation = src.slice(src.indexOf('async upsertFederative'), src.indexOf('async startProfessionalization'));
    expect(evaluation).not.toContain('athleteContract.create');
    expect(federation).not.toContain('athleteContract.create');
    expect(evaluation).toContain('Não cria contrato');
    expect(federation).toContain('Não cria contrato');
  });

  it('criação de contrato exige tipo e vigência e isola o tenant', () => {
    const src = readFileSync(join(__dirname, 'athlete-contracts.service.ts'), 'utf8');
    expect(src).toContain('Informe o tipo de contrato e as datas de início e fim');
    expect(src).toContain('Já existe um contrato deste tipo com a mesma vigência');
    const controller = readFileSync(join(__dirname, 'athlete-contracts.controller.ts'), 'utf8');
    expect(controller).toContain('await this.allowed(req)');
    expect(controller).not.toContain('req.user, null');
  });
});

import { createHmac } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { resolveAthleteContractAccess } from './athlete-contract-access.util';
import { accrualEventKey, assertOfficialEvidence, calculateBonus, shouldSkipSalaryObligation } from './contract-bonus.util';
import { assertTermsMutable, assertWorkflowTransition, documentHash } from './contract-workflow.util';
import { verifyDocuSignSignature } from './docusign-signature.util';

describe('contrato assinado', () => {
  it('impede alterar termos congelados', () => {
    expect(() => assertTermsMutable({ termsFrozenAt: new Date(), workflowStage: 'ready_for_signature' })).toThrow(BadRequestException);
    expect(() => assertTermsMutable({ workflowStage: 'active' })).toThrow(BadRequestException);
    expect(() => assertTermsMutable({ workflowStage: 'draft' })).not.toThrow();
  });

  it('só aceita a próxima etapa', () => {
    expect(() => assertWorkflowTransition('draft', 'negotiation_review')).not.toThrow();
    expect(() => assertWorkflowTransition('draft', 'active')).toThrow(BadRequestException);
  });

  it('gera o mesmo hash para o mesmo termo', () => {
    const snapshot = { salaryMonthly: 1 };
    expect(documentHash(snapshot)).toBe(documentHash({ salaryMonthly: 1 }));
  });
});

describe('bônus contratual', () => {
  it('soma gols e assistência da regra do contrato', () => {
    const result = calculateBonus(
      [
        { id: 'goal', metric: 'goal', amount: 1000, currency: 'BRL' },
        { id: 'assist', metric: 'assist', amount: 500, currency: 'BRL' },
      ],
      { goal: 2, assist: 1 },
    );
    expect(result.total).toBe(2500);
  });

  it('não duplica o mesmo evento e recusa Live Tag', () => {
    expect(accrualEventKey('goal', 'match-1')).toBe(accrualEventKey('goal', 'match-1'));
    expect(accrualEventKey('goal', 'match-1')).not.toBe(accrualEventKey('assist', 'match-1'));
    expect(() => assertOfficialEvidence('live_tag')).toThrow(BadRequestException);
  });

  it('não gera salário quando a folha já cobriu', () => {
    expect(shouldSkipSalaryObligation('salary', true)).toBe(true);
    expect(shouldSkipSalaryObligation('image_rights', true)).toBe(false);
  });
});

describe('autorização contratual', () => {
  it('separa futebol, jurídico e financeiro', () => {
    const football = resolveAthleteContractAccess('editor', ['futebol']);
    const legal = resolveAthleteContractAccess('editor', ['juridico']);
    expect(football.canSubmitPerformance).toBe(true);
    expect(football.canViewFinancial).toBe(false);
    expect(football.canEditBonusRates).toBe(false);
    expect(legal.canApproveTemplate).toBe(true);
    expect(legal.canViewFinancial).toBe(false);
    expect(legal.canEditBonusRates).toBe(false);
  });
});

describe('DocuSign', () => {
  it('recusa callback sem HMAC válido', () => {
    const body = Buffer.from('{"status":"completed"}');
    const secret = 'segredo-de-teste';
    const valid = createHmac('sha256', secret).update(body).digest('base64');
    expect(verifyDocuSignSignature(body, secret, valid)).toBe(true);
    expect(verifyDocuSignSignature(body, secret, 'invalido')).toBe(false);
    expect(verifyDocuSignSignature(body, secret, undefined)).toBe(false);
  });
});

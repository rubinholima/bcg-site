import { BadRequestException } from '@nestjs/common';

export type BonusMetric = 'goal' | 'assist' | 'appearance' | 'qualification' | 'title' | 'milestone' | 'other';

export type BonusRuleInput = {
  id: string;
  metric: BonusMetric;
  amount: number;
  currency: string;
  capAmount?: number | null;
};

export function accrualEventKey(metric: string, eventRef: string): string {
  const ref = eventRef.trim();
  if (!ref) throw new BadRequestException('Informe a referência do evento.');
  return `${metric}:${ref}`;
}

export function assertOfficialEvidence(evidenceKind: string): void {
  if (evidenceKind === 'live_tag') {
    throw new BadRequestException('Evento de Live Tag não comprova bônus.');
  }
  if (evidenceKind !== 'official_stat' && evidenceKind !== 'manual') {
    throw new BadRequestException('Tipo de evidência inválido.');
  }
}

export function bonusDueDate(triggerOn: Date, paymentDeadlineDays: number): Date {
  const due = new Date(triggerOn);
  due.setUTCDate(due.getUTCDate() + Math.max(0, paymentDeadlineDays));
  return due;
}

export function calculateBonus(rules: BonusRuleInput[], counts: Partial<Record<BonusMetric, number>>) {
  const lines = rules
    .map((rule) => {
      const count = counts[rule.metric] ?? 0;
      if (count <= 0) return null;
      const raw = roundMoney(rule.amount * count);
      const amount = rule.capAmount != null ? Math.min(raw, rule.capAmount) : raw;
      return {
        ruleId: rule.id,
        metric: rule.metric,
        count,
        currency: rule.currency,
        amount,
      };
    })
    .filter((line): line is NonNullable<typeof line> => !!line);
  return {
    currency: lines[0]?.currency ?? 'BRL',
    total: roundMoney(lines.reduce((sum, line) => sum + line.amount, 0)),
    lines,
  };
}

export function shouldSkipSalaryObligation(classification: string, payrollAlreadyCovers: boolean): boolean {
  return classification === 'salary' && payrollAlreadyCovers;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

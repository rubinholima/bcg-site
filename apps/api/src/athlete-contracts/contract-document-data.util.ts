import { integerWordsPtBr, moneyDigitsPtBr, moneyWordsPtBr } from './contract-money.util';

export type ContractDocumentInput = {
  club?: { legalName?: string | null; taxId?: string | null; address?: string | null; representative?: string | null; qualification?: string | null };
  athlete?: {
    fullName?: string | null;
    birthDate?: string | null;
    nationality?: string | null;
    cpf?: string | null;
    rg?: string | null;
    cbf?: string | null;
    address?: string | null;
    category?: string | null;
    email?: string | null;
    phone?: string | null;
    maritalStatus?: string | null;
    profession?: string | null;
  };
  guardians?: Array<{ name?: string | null; relationship?: string | null; cpf?: string | null }>;
  contract?: {
    instrumentKind?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    signatureDate?: string | null;
    signatureLocation?: string | null;
    currency?: string | null;
    monthlyAmount?: number | null;
    imageRightsMonthly?: number | null;
    scholarshipMonthly?: number | null;
    totalAmount?: number | null;
    signingBonusTotal?: number | null;
    installmentAmount?: number | null;
    performanceBonus?: number | null;
    goalBonus?: number | null;
    assistBonus?: number | null;
    qualificationBonus?: number | null;
    qualificationSecondaryBonus?: number | null;
    titleBonus?: number | null;
    qualificationCompetition?: string | null;
    qualificationCompetitionDetail?: string | null;
    qualificationSecondaryCompetition?: string | null;
    qualificationSecondaryCompetitionDetail?: string | null;
    titleCompetition?: string | null;
    paymentDeadlineDays?: number | null;
    indemnificationAmount?: number | null;
    compensatoryAmount?: number | null;
    formationCostMonthly?: number | null;
    scholarshipSub13Year1?: number | null;
    scholarshipSub13Year2?: number | null;
    scholarshipSub15Year1?: number | null;
    scholarshipSub15Year2?: number | null;
    scholarshipSub17Year1?: number | null;
    scholarshipSub17Year2?: number | null;
    scholarshipSub20?: number | null;
    counterpartyName?: string | null;
    commissionPercentage?: number | null;
    economicPercentage?: number | null;
    installments?: Array<{ dueDate?: string | null; amount?: number | null }>;
    conditions?: string | null;
  };
};

const FINANCIAL_KEYS = new Set([
  'contract.amount',
  'contract.monthlyAmount',
  'contract.monthlySalary',
  'contract.monthlySalaryWords',
  'contract.imageRights',
  'contract.imageRightsWords',
  'contract.imageRightsMonthly',
  'contract.scholarshipMonthly',
  'contract.scholarshipMonthlyWords',
  'contract.signingBonusTotal',
  'contract.signingBonusTotalWords',
  'contract.installmentAmount',
  'contract.installmentAmountWords',
  'contract.performanceBonus',
  'contract.performanceBonusWords',
  'contract.goalBonus',
  'contract.goalBonusWords',
  'contract.assistBonus',
  'contract.assistBonusWords',
  'contract.qualificationBonus',
  'contract.qualificationBonusWords',
  'contract.qualificationSecondaryBonus',
  'contract.qualificationSecondaryBonusWords',
  'contract.titleBonus',
  'contract.titleBonusWords',
  'contract.indemnificationAmount',
  'contract.indemnificationAmountWords',
  'contract.compensatoryAmount',
  'contract.compensatoryAmountWords',
  'contract.formationCostMonthly',
  'contract.formationCostMonthlyWords',
  'contract.scholarshipSub13Year1',
  'contract.scholarshipSub13Year1Words',
  'contract.scholarshipSub13Year2',
  'contract.scholarshipSub13Year2Words',
  'contract.scholarshipSub15Year1',
  'contract.scholarshipSub15Year1Words',
  'contract.scholarshipSub15Year2',
  'contract.scholarshipSub15Year2Words',
  'contract.scholarshipSub17Year1',
  'contract.scholarshipSub17Year1Words',
  'contract.scholarshipSub17Year2',
  'contract.scholarshipSub17Year2Words',
  'contract.scholarshipSub20',
  'contract.scholarshipSub20Words',
  'contract.totalAmount',
  'contract.commissionPercentage',
  'contract.economicPercentage',
]);

export function formationScholarship(amount: number | null | undefined): number | null {
  return amount == null || Number.isNaN(Number(amount)) ? null : Number(amount);
}

function moneyPair(value: number | null | undefined): { digits: string; words: string } {
  if (value == null || Number.isNaN(Number(value))) return { digits: '', words: '' };
  return { digits: moneyDigitsPtBr(Number(value)), words: moneyWordsPtBr(Number(value)) };
}

function sameInstallment(input: ContractDocumentInput): number | null {
  if (input.contract?.installmentAmount != null) return input.contract.installmentAmount;
  const amounts = (input.contract?.installments ?? []).map((item) => item.amount).filter((item): item is number => item != null);
  if (!amounts.length) return null;
  return amounts.every((item) => item === amounts[0]) ? amounts[0] : null;
}

function primaryAmount(input: ContractDocumentInput): number | null {
  const kind = input.contract?.instrumentKind;
  const monthly = input.contract?.monthlyAmount ?? null;
  const scholarship = formationScholarship(input.contract?.scholarshipMonthly);
  const image = input.contract?.imageRightsMonthly ?? null;
  const signing = input.contract?.signingBonusTotal ?? (kind === 'signing_bonus' ? input.contract?.totalAmount ?? null : null);
  const performance = input.contract?.performanceBonus ?? null;
  if (kind === 'professional_employment') return monthly;
  if (kind === 'sports_formation') return scholarship;
  if (kind === 'image_rights') return image;
  if (kind === 'signing_bonus') return signing;
  if (kind === 'performance_bonus') return performance;
  const present = [monthly, scholarship, image, signing, performance, input.contract?.indemnificationAmount ?? null].filter(
    (item): item is number => item != null,
  );
  return present.length === 1 ? present[0] : null;
}

export type BonusRuleDocument = {
  metric: string;
  amount: number;
  currency?: string | null;
  competitionLabel?: string | null;
  paymentDeadlineDays?: number | null;
};

function currencyLabel(currency: string): string {
  const folded = currency.trim().toUpperCase();
  if (!folded) return '';
  if (folded === 'BRL' || folded === 'R$') return 'R$';
  return currency.trim();
}

function termNumber(terms: Record<string, unknown>, key: string): number | null {
  const value = terms[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function termText(terms: Record<string, unknown>, key: string): string {
  const value = terms[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function bonusFieldsFromRules(rules: BonusRuleDocument[], terms: Record<string, unknown> = {}) {
  const matches = (metric: string) => rules.filter((rule) => rule.metric === metric);
  const amountOf = (metric: string, index: number, termKey: string): number | null => {
    const rule = matches(metric)[index];
    if (rule && Number.isFinite(Number(rule.amount))) return Number(rule.amount);
    return termNumber(terms, termKey);
  };
  const labelOf = (metric: string, index: number, termKey: string): string => {
    const label = matches(metric)[index]?.competitionLabel?.trim();
    return label || termText(terms, termKey);
  };
  const deadlineRule = rules.find((rule) => rule.paymentDeadlineDays != null);
  const deadline = deadlineRule?.paymentDeadlineDays ?? termNumber(terms, 'paymentDeadlineDays');
  const currency = currencyLabel(rules.find((rule) => rule.currency?.trim())?.currency || termText(terms, 'currency'));
  const qualificationCompetition = labelOf('qualification', 0, 'qualificationCompetition');
  const qualificationSecondaryCompetition = labelOf('qualification', 1, 'qualificationSecondaryCompetition');
  return {
    currency,
    goalBonus: amountOf('goal', 0, 'goalAmount'),
    assistBonus: amountOf('assist', 0, 'assistAmount'),
    qualificationBonus: amountOf('qualification', 0, 'qualificationAmount'),
    qualificationSecondaryBonus: amountOf('qualification', 1, 'qualificationSecondaryAmount'),
    titleBonus: amountOf('title', 0, 'titleAmount'),
    qualificationCompetition,
    qualificationCompetitionDetail: labelOf('qualification', 0, 'qualificationCompetitionDetail') || qualificationCompetition,
    qualificationSecondaryCompetition,
    qualificationSecondaryCompetitionDetail: labelOf('qualification', 1, 'qualificationSecondaryCompetitionDetail') || qualificationSecondaryCompetition,
    titleCompetition: labelOf('title', 0, 'titleCompetition'),
    paymentDeadlineDays: deadline,
  };
}

export function buildDocumentValues(input: ContractDocumentInput): Record<string, string> {
  const guardian = input.guardians?.[0];
  const monthly = moneyPair(input.contract?.monthlyAmount);
  const image = moneyPair(input.contract?.imageRightsMonthly);
  const scholarship = moneyPair(formationScholarship(input.contract?.scholarshipMonthly));
  const signing = moneyPair(input.contract?.signingBonusTotal ?? (input.contract?.instrumentKind === 'signing_bonus' ? input.contract?.totalAmount : null));
  const installment = moneyPair(sameInstallment(input));
  const performance = moneyPair(input.contract?.performanceBonus);
  const goal = moneyPair(input.contract?.goalBonus);
  const assist = moneyPair(input.contract?.assistBonus);
  const qualification = moneyPair(input.contract?.qualificationBonus);
  const qualificationSecondary = moneyPair(input.contract?.qualificationSecondaryBonus);
  const title = moneyPair(input.contract?.titleBonus);
  const deadline = input.contract?.paymentDeadlineDays;
  const indemnification = moneyPair(input.contract?.indemnificationAmount);
  const compensatory = moneyPair(input.contract?.compensatoryAmount);
  const formationCost = moneyPair(input.contract?.formationCostMonthly);
  const scholarshipSub13Year1 = moneyPair(input.contract?.scholarshipSub13Year1);
  const scholarshipSub13Year2 = moneyPair(input.contract?.scholarshipSub13Year2);
  const scholarshipSub15Year1 = moneyPair(input.contract?.scholarshipSub15Year1);
  const scholarshipSub15Year2 = moneyPair(input.contract?.scholarshipSub15Year2);
  const scholarshipSub17Year1 = moneyPair(input.contract?.scholarshipSub17Year1);
  const scholarshipSub17Year2 = moneyPair(input.contract?.scholarshipSub17Year2);
  const scholarshipSub20 = moneyPair(input.contract?.scholarshipSub20);
  const amount = moneyPair(primaryAmount(input));
  const values: Record<string, string> = {
    'club.legalName': input.club?.legalName ?? '',
    'club.taxId': input.club?.taxId ?? '',
    'club.address': input.club?.address ?? '',
    'club.representative': input.club?.representative ?? '',
    'club.qualification': input.club?.qualification ?? '',
    'athlete.fullName': input.athlete?.fullName ?? '',
    'athlete.birthDate': input.athlete?.birthDate ?? '',
    'athlete.nationality': input.athlete?.nationality ?? '',
    'athlete.cpf': input.athlete?.cpf ?? '',
    'athlete.rg': input.athlete?.rg ?? '',
    'athlete.cbf': input.athlete?.cbf ?? '',
    'athlete.address': input.athlete?.address ?? '',
    'athlete.category': input.athlete?.category ?? '',
    'athlete.email': input.athlete?.email ?? '',
    'athlete.phone': input.athlete?.phone ?? '',
    'athlete.maritalStatus': input.athlete?.maritalStatus ?? '',
    'athlete.profession': input.athlete?.profession ?? '',
    'guardian.name': guardian?.name ?? '',
    'guardian.relationship': guardian?.relationship ?? '',
    'guardian.cpf': guardian?.cpf ?? '',
    'party.legalName': input.contract?.counterpartyName ?? '',
    'contract.startDate': input.contract?.startDate ?? '',
    'contract.endDate': input.contract?.endDate ?? '',
    'contract.signatureDate': input.contract?.signatureDate ?? '',
    'contract.signatureLocation': input.contract?.signatureLocation ?? '',
    'contract.currency': input.contract?.currency ?? '',
    'contract.amount': amount.digits,
    'contract.monthlyAmount': monthly.digits,
    'contract.monthlySalary': monthly.digits,
    'contract.monthlySalaryWords': monthly.words,
    'contract.imageRights': image.digits,
    'contract.imageRightsWords': image.words,
    'contract.imageRightsMonthly': image.digits,
    'contract.scholarshipMonthly': scholarship.digits,
    'contract.scholarshipMonthlyWords': scholarship.words,
    'contract.signingBonusTotal': signing.digits,
    'contract.signingBonusTotalWords': signing.words,
    'contract.installmentAmount': installment.digits,
    'contract.installmentAmountWords': installment.words,
    'contract.performanceBonus': performance.digits,
    'contract.performanceBonusWords': performance.words,
    'contract.goalBonus': goal.digits,
    'contract.goalBonusWords': goal.words,
    'contract.assistBonus': assist.digits,
    'contract.assistBonusWords': assist.words,
    'contract.qualificationBonus': qualification.digits,
    'contract.qualificationBonusWords': qualification.words,
    'contract.qualificationSecondaryBonus': qualificationSecondary.digits,
    'contract.qualificationSecondaryBonusWords': qualificationSecondary.words,
    'contract.titleBonus': title.digits,
    'contract.titleBonusWords': title.words,
    'contract.qualificationCompetition': input.contract?.qualificationCompetition ?? '',
    'contract.qualificationCompetitionDetail': input.contract?.qualificationCompetitionDetail ?? '',
    'contract.qualificationSecondaryCompetition': input.contract?.qualificationSecondaryCompetition ?? '',
    'contract.qualificationSecondaryCompetitionDetail': input.contract?.qualificationSecondaryCompetitionDetail ?? '',
    'contract.titleCompetition': input.contract?.titleCompetition ?? '',
    'contract.paymentDeadlineDays': deadline == null ? '' : String(deadline),
    'contract.paymentDeadlineDaysWords': deadline == null ? '' : integerWordsPtBr(deadline),
    'contract.indemnificationAmount': indemnification.digits,
    'contract.indemnificationAmountWords': indemnification.words,
    'contract.compensatoryAmount': compensatory.digits,
    'contract.compensatoryAmountWords': compensatory.words,
    'contract.formationCostMonthly': formationCost.digits,
    'contract.formationCostMonthlyWords': formationCost.words,
    'contract.scholarshipSub13Year1': scholarshipSub13Year1.digits,
    'contract.scholarshipSub13Year1Words': scholarshipSub13Year1.words,
    'contract.scholarshipSub13Year2': scholarshipSub13Year2.digits,
    'contract.scholarshipSub13Year2Words': scholarshipSub13Year2.words,
    'contract.scholarshipSub15Year1': scholarshipSub15Year1.digits,
    'contract.scholarshipSub15Year1Words': scholarshipSub15Year1.words,
    'contract.scholarshipSub15Year2': scholarshipSub15Year2.digits,
    'contract.scholarshipSub15Year2Words': scholarshipSub15Year2.words,
    'contract.scholarshipSub17Year1': scholarshipSub17Year1.digits,
    'contract.scholarshipSub17Year1Words': scholarshipSub17Year1.words,
    'contract.scholarshipSub17Year2': scholarshipSub17Year2.digits,
    'contract.scholarshipSub17Year2Words': scholarshipSub17Year2.words,
    'contract.scholarshipSub20': scholarshipSub20.digits,
    'contract.scholarshipSub20Words': scholarshipSub20.words,
    'contract.conditions': input.contract?.conditions ?? '',
  };
  return values;
}

export function missingDocumentValues(placeholders: string[], values: Record<string, string>): string[] {
  return [...new Set(placeholders.filter((key) => !values[key]?.trim()))];
}

export function redactFinancialValues(values: Record<string, string>, canViewFinancial: boolean): Record<string, string> {
  if (canViewFinancial) return values;
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, FINANCIAL_KEYS.has(key) ? '' : value]));
}

export function installmentRepeats(input: ContractDocumentInput): Record<string, Array<Record<string, string>>> {
  return {
    installments: (input.contract?.installments ?? []).map((item) => ({
      dueDate: item.dueDate ?? '',
      amount: item.amount == null ? '' : moneyDigitsPtBr(item.amount),
      amountWords: item.amount == null ? '' : moneyWordsPtBr(item.amount),
    })),
  };
}

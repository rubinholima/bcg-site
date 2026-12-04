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
  'contract.imageRightsMonthly',
  'contract.scholarshipMonthly',
  'contract.totalAmount',
  'contract.commissionPercentage',
  'contract.economicPercentage',
]);

export function formationScholarship(amount: number | null | undefined): number | null {
  return amount == null || Number.isNaN(Number(amount)) ? null : Number(amount);
}

export function buildDocumentValues(input: ContractDocumentInput): Record<string, string> {
  const guardian = input.guardians?.[0];
  const monthly = input.contract?.monthlyAmount;
  const scholarship = formationScholarship(input.contract?.scholarshipMonthly);
  const amount = monthly ?? input.contract?.imageRightsMonthly ?? scholarship ?? input.contract?.totalAmount;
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
    'guardian.name': guardian?.name ?? '',
    'guardian.relationship': guardian?.relationship ?? '',
    'guardian.cpf': guardian?.cpf ?? '',
    'party.legalName': input.contract?.counterpartyName ?? '',
    'contract.startDate': input.contract?.startDate ?? '',
    'contract.endDate': input.contract?.endDate ?? '',
    'contract.signatureDate': input.contract?.signatureDate ?? '',
    'contract.signatureLocation': input.contract?.signatureLocation ?? '',
    'contract.currency': input.contract?.currency ?? '',
    'contract.amount': amount == null ? '' : String(amount),
    'contract.monthlyAmount': monthly == null ? '' : String(monthly),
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
      amount: item.amount == null ? '' : String(item.amount),
    })),
  };
}

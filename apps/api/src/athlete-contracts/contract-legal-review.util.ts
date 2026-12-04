export type LegalReviewInput = {
  instrumentKind?: string | null;
  clubModel?: string | null;
  athleteBirthDate?: string | null;
  category?: string | null;
  financialTerms?: {
    unilateralExtension?: boolean;
    automaticDeduction?: boolean;
    referencesPreContract?: boolean;
    preContractId?: string | null;
    scholarshipMonthly?: number | null;
    scholarshipCategory?: string | null;
    legalReferenceNote?: string | null;
  } | null;
};

export function legalReviewFlags(input: LegalReviewInput): string[] {
  const flags: string[] = [];
  const terms = input.financialTerms ?? {};
  if (terms.unilateralExtension) flags.push('unilateral_extension');
  if (terms.automaticDeduction) flags.push('automatic_deduction');
  if (input.instrumentKind === 'sports_formation') flags.push('formation_compensation');
  if (input.instrumentKind === 'economic_rights_assignment') flags.push('economic_rights_conditions');
  if (input.instrumentKind === 'intermediation_exclusivity') flags.push('intermediation_exclusivity');
  if (isMinor(input.athleteBirthDate)) flags.push('minor_representation');
  if ((terms.referencesPreContract || input.instrumentKind === 'performance_bonus') && !terms.preContractId) {
    flags.push('missing_pre_contract');
  }
  if (terms.scholarshipMonthly != null && !terms.scholarshipCategory && !input.category) {
    flags.push('missing_scholarship_category');
  }
  if (terms.legalReferenceNote) flags.push('legal_reference_check');
  if (input.clubModel === 'boston_city' || input.clubModel === 'villa_nova') flags.push(`model_${input.clubModel}`);
  return flags;
}

function isMinor(birthDate?: string | null): boolean {
  if (!birthDate) return false;
  const born = new Date(`${birthDate.slice(0, 10)}T12:00:00.000Z`);
  if (Number.isNaN(born.getTime())) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  const month = now.getUTCMonth() - born.getUTCMonth();
  if (month < 0 || (month === 0 && now.getUTCDate() < born.getUTCDate())) age -= 1;
  return age < 18;
}

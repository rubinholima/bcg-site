import { createHash } from 'crypto';
import { BadRequestException } from '@nestjs/common';

export const INSTRUMENT_KINDS = [
  'professional_employment',
  'sports_formation',
  'image_rights',
  'signing_bonus',
  'performance_bonus',
  'economic_rights_assignment',
  'intermediation_exclusivity',
  'amendment_or_termination',
] as const;

export type InstrumentKind = (typeof INSTRUMENT_KINDS)[number];

export const WORKFLOW_STAGES = [
  'draft',
  'negotiation_review',
  'internal_approval',
  'legal_review',
  'ready_for_signature',
  'sent_for_signature',
  'partially_signed',
  'fully_signed',
  'pending_federal_registration',
  'active',
  'expired',
  'terminated',
] as const;

export type WorkflowStage = (typeof WORKFLOW_STAGES)[number];

const NEXT: Record<WorkflowStage, WorkflowStage[]> = {
  draft: ['negotiation_review'],
  negotiation_review: ['draft', 'internal_approval'],
  internal_approval: ['negotiation_review', 'legal_review'],
  legal_review: ['internal_approval', 'ready_for_signature'],
  ready_for_signature: ['sent_for_signature'],
  sent_for_signature: ['partially_signed', 'fully_signed'],
  partially_signed: ['fully_signed'],
  fully_signed: ['pending_federal_registration', 'active'],
  pending_federal_registration: ['active'],
  active: ['expired', 'terminated'],
  expired: [],
  terminated: [],
};

export const LOCKED_TERM_STAGES = new Set<WorkflowStage>([
  'ready_for_signature',
  'sent_for_signature',
  'partially_signed',
  'fully_signed',
  'pending_federal_registration',
  'active',
  'expired',
  'terminated',
]);

export function isInstrumentKind(value: string): value is InstrumentKind {
  return (INSTRUMENT_KINDS as readonly string[]).includes(value);
}

export function assertWorkflowTransition(from: WorkflowStage | null, to: WorkflowStage): void {
  const current = from ?? 'draft';
  if (!NEXT[current]?.includes(to)) {
    throw new BadRequestException('Transição de etapa contratual não permitida.');
  }
}

export function termsAreFrozen(input: {
  termsFrozenAt?: Date | null;
  workflowStage?: string | null;
}): boolean {
  if (input.termsFrozenAt) return true;
  return !!input.workflowStage && LOCKED_TERM_STAGES.has(input.workflowStage as WorkflowStage);
}

const SIGNED_STATUSES = new Set(['SIGNED', 'COMPLETED', 'FULLY_SIGNED']);

export function signedTermsLocked(input: {
  termsFrozenAt?: Date | null;
  workflowStage?: string | null;
  signatureStatus?: string | null;
}): boolean {
  if (termsAreFrozen(input)) return true;
  return SIGNED_STATUSES.has((input.signatureStatus ?? '').toUpperCase());
}

export function assertTermsMutable(input: {
  termsFrozenAt?: Date | null;
  workflowStage?: string | null;
  signatureStatus?: string | null;
}): void {
  if (signedTermsLocked(input)) {
    throw new BadRequestException('Contrato assinado não pode ser alterado. Use um aditivo.');
  }
}

export function documentHash(snapshot: unknown): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

export function freezeSnapshot(input: {
  instrumentKind: string | null;
  startDate: string | null;
  endDate: string | null;
  financialTerms: unknown;
  documentData?: unknown;
  templateVersionId: string | null;
}): { snapshot: Record<string, unknown>; hash: string } {
  const snapshot = {
    instrumentKind: input.instrumentKind,
    startDate: input.startDate,
    endDate: input.endDate,
    financialTerms: input.financialTerms ?? null,
    documentData: input.documentData ?? null,
    templateVersionId: input.templateVersionId,
  };
  return { snapshot, hash: documentHash(snapshot) };
}

export function signedContractCanCreateObligation(stage: string | null): boolean {
  return stage === 'fully_signed' || stage === 'active' || stage === 'pending_federal_registration';
}

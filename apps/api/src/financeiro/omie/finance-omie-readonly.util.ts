/** Métodos oficiais de leitura usados pelo financeiro. POST na Omie não significa escrita. */
export const OMIE_FINANCE_READ_ALLOWLIST = [
  { path: '/financas/contapagar/', call: 'ListarContasPagar' },
  { path: '/financas/contapagar/', call: 'ConsultarContaPagar' },
  { path: '/financas/contareceber/', call: 'ListarContasReceber' },
  { path: '/financas/contareceber/', call: 'ConsultarContaReceber' },
  { path: '/geral/clientes/', call: 'ListarClientes' },
  { path: '/geral/clientes/', call: 'ConsultarCliente' },
  { path: '/geral/contacorrente/', call: 'ListarContasCorrentes' },
  { path: '/geral/categorias/', call: 'ListarCategorias' },
  { path: '/geral/departamentos/', call: 'ListarDepartamentos' },
  { path: '/financas/mf/', call: 'ListarMovimentos' },
  { path: '/geral/projetos/', call: 'ListarProjetos' },
] as const;

const WRITE_CALL = /^(Incluir|Alterar|Excluir|Upsert|Lancar|Lançar|Cancelar|Baixar|Conciliar|Importar)/i;

export function assertOmieFinanceReadOnly(path: string, call: string): void {
  if (WRITE_CALL.test(call)) {
    throw new Error('Método de escrita Omie não é permitido.');
  }
  const allowed = OMIE_FINANCE_READ_ALLOWLIST.some((item) => item.path === path && item.call === call);
  if (!allowed) throw new Error('Método Omie fora da lista de leitura do financeiro.');
}

export const OMIE_PAGE_SIZE = 100;
export const OMIE_MOVEMENT_PAGE_SIZE = 50;
export const OMIE_PAGES_PER_BATCH = 40;

export function syncCoverage(input: {
  startPage: number;
  pagesProcessed: number;
  totalPages: number | null;
  lastPageFull: boolean;
  failed: boolean;
}): { status: 'complete' | 'partial'; nextPage: number | null; complete: boolean } {
  if (input.failed) {
    return { status: 'partial', nextPage: input.startPage + input.pagesProcessed, complete: false };
  }
  if (input.pagesProcessed <= 0) return { status: 'complete', nextPage: null, complete: true };
  const lastPage = input.startPage + input.pagesProcessed - 1;
  const reachedTotal = input.totalPages != null && lastPage >= input.totalPages;
  if (!input.lastPageFull || reachedTotal) return { status: 'complete', nextPage: null, complete: true };
  return { status: 'partial', nextPage: lastPage + 1, complete: false };
}

export function omieRetryDecision(fault: string, attempt: number): { retry: boolean; delayMs: number } {
  if (/chave|secret|app_key|app_secret|não autoriz|nao autoriz|invalid app/i.test(fault)) {
    return { retry: false, delayMs: 0 };
  }
  if (/429|rate|limite de requisi|too many|consumo indevido|8020/i.test(fault) && attempt < 3) {
    return { retry: true, delayMs: 500 * 2 ** attempt };
  }
  if (/timeout|temporar|503|502/i.test(fault) && attempt < 2) return { retry: true, delayMs: 400 };
  return { retry: false, delayMs: 0 };
}

export function redactOmieText(text: string): string {
  return text
    .replace(/app_key\\?"?\s*[:=]\s*\\?"?[^"'\s,}\\]+/gi, 'app_key:[redacted]')
    .replace(/app_secret\\?"?\s*[:=]\s*\\?"?[^"'\s,}\\]+/gi, 'app_secret:[redacted]');
}

export function maskAccountNumber(value: string | null): string | null {
  if (!value?.trim()) return null;
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;
  return digits.length <= 4 ? '****' : `****${digits.slice(-4)}`;
}

export function normalizeOmieAccount(row: Record<string, unknown>) {
  const externalId = text(row.nCodCC ?? row.codigo);
  if (!externalId) return null;
  return {
    externalId,
    name: text(row.descricao) ?? 'Conta sem nome informado',
    accountType: text(row.tipo_conta_corrente ?? row.tipo) ?? null,
    institution: text(row.codigo_banco) ?? null,
    currency: text(row.codigo_moeda ?? row.moeda) ?? null,
    active: row.inativo === 'S' ? false : row.inativo === 'N' ? true : null,
    maskedAccount: maskAccountNumber(text(row.numero_conta_corrente)),
    balance: null as number | null,
  };
}

export function normalizeOmieCategory(row: Record<string, unknown>) {
  const externalId = text(row.codigo);
  if (!externalId) return null;
  const code = externalId;
  const classification = row.conta_receita === 'S' || code.startsWith('1')
    ? 'income'
    : row.conta_despesa === 'S' || code.startsWith('2')
      ? 'expense'
      : null;
  return {
    externalId,
    name: text(row.descricao) ?? externalId,
    parentExternalId: text(row.categoria_superior),
    classification,
    active: row.conta_inativa === 'S' ? false : row.conta_inativa === 'N' ? true : null,
  };
}

export function normalizeOmieParticipant(row: Record<string, unknown>) {
  const externalId = text(row.codigo_cliente_omie);
  if (!externalId) return null;
  const tags = Array.isArray(row.tags) ? row.tags.map((tag) => text((tag as { tag?: unknown }).tag)).filter(Boolean) : [];
  return {
    externalId,
    legalName: text(row.razao_social),
    tradeName: text(row.nome_fantasia),
    documentNumber: text(row.cnpj_cpf),
    roles: tags,
    active: row.inativo === 'S' ? false : row.inativo === 'N' ? true : null,
  };
}

export function normalizeOmieDepartment(row: Record<string, unknown>) {
  const externalId = text(row.codigo);
  if (!externalId) return null;
  return { externalId, name: text(row.descricao) ?? externalId, active: row.inativo === 'S' ? false : null };
}

export function normalizeOmieMovements(rows: Record<string, unknown>[]) {
  return rows.flatMap((row) => {
    const detail = (row.detalhes ?? {}) as Record<string, unknown>;
    const resumo = (row.resumo ?? {}) as Record<string, unknown>;
    const externalSettlementId = text(detail.nCodBaixa ?? detail.nCodMovCC);
    const relatedTitleExternalId = text(detail.nCodTitulo ?? detail.cCodIntTitulo);
    if (!externalSettlementId) return [];
    const paid = money(resumo.nValPago ?? detail.nValorMovCC);
    const departments = Array.isArray(row.departamentos) ? row.departamentos : [];
    return [{
      externalSettlementId,
      relatedTitleExternalId,
      settlementDate: text(detail.dDtPagamento ?? detail.dDtCredito),
      principal: money(detail.nValorTitulo),
      paidAmount: paid,
      interest: money(resumo.nJuros ?? detail.nJuros),
      penalty: money(resumo.nMulta ?? detail.nMulta),
      discount: money(resumo.nDesconto ?? detail.nDesconto),
      accountExternalId: text(detail.nCodCC),
      status: text(detail.cStatus),
      incomplete: paid == null,
      departments,
    }];
  });
}

export function classifyMirrorForCanonical(input: {
  linked: boolean;
  conflict: boolean;
  ambiguous: boolean;
  accountMapped: boolean;
  categoryMapped: boolean;
  participantMapped: boolean;
  sourceStatus: string | null;
  settlementCompleteness: 'verified' | 'incomplete' | 'none';
}): string {
  if (input.conflict) return 'conflict';
  if (input.linked) return 'already_linked';
  if (input.ambiguous) return 'ambiguous';
  const settled = /pago|recebido|liquidado/i.test(input.sourceStatus ?? '');
  if (settled && input.settlementCompleteness !== 'verified') return 'historical_unverified';
  if (!input.accountMapped) return 'missing_account';
  if (!input.categoryMapped) return 'missing_category';
  if (!input.participantMapped) return 'missing_participant';
  if (input.settlementCompleteness === 'incomplete') return 'missing_settlement';
  return 'ready';
}

export function matchParticipantIdentity(input: {
  externalId: string;
  documentNumber: string | null;
  knownExternalIds: string[];
  documents: Record<string, string[]>;
}): 'existing_external' | 'document' | 'ambiguous' | 'pending' {
  if (input.knownExternalIds.includes(input.externalId)) return 'existing_external';
  if (!input.documentNumber) return 'pending';
  const hits = input.documents[input.documentNumber] ?? [];
  if (hits.length > 1) return 'ambiguous';
  if (hits.length === 1) return 'document';
  return 'pending';
}

export function planCatalogUpsert(existing: string[], incoming: string[]) {
  const known = new Set(existing);
  const seen = new Set<string>();
  let created = 0;
  let unchanged = 0;
  for (const id of incoming) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (known.has(id)) unchanged += 1;
    else created += 1;
  }
  return { created, unchanged, duplicatePageIgnored: incoming.length - seen.size };
}

function text(value: unknown): string | null {
  if (value == null || value === '' || value === 0) return null;
  const raw = typeof value === 'number' ? (Number.isSafeInteger(value) ? String(value) : null) : String(value).trim();
  return raw || null;
}

function money(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

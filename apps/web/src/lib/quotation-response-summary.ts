export type QuotationInviteSnapshot = {
  supplierId?: string | null;
  supplierName?: string | null;
  supplierEmail?: string | null;
  status?: string | null;
  createdAt?: string | Date | null;
  expiresAt?: string | Date | null;
  submittedAt?: string | Date | null;
};

export type QuotationQuoteSnapshot = {
  id?: string;
  supplierId?: string | null;
  supplierName?: string | null;
  createdAt?: string | Date | null;
  totalAmount?: number | null;
  isWinner?: boolean;
};

export type AwaitingSupplierRow = {
  key: string;
  supplierName: string;
  email: string | null;
  invitedAt: string | Date | null;
  expiresAt: string | Date | null;
  status: "pending" | "expired";
  emailConfigured: boolean;
};

export type RespondedSupplierRow = {
  key: string;
  supplierName: string;
  respondedAt: string | Date | null;
  proposals: number;
  totalAmount: number | null;
  isWinner: boolean;
};

export type QuotationResponseSummary = {
  invited: number;
  responded: number;
  awaiting: number;
  cancelled: number;
  expired: number;
  progressLabel: string;
  awaitingSuppliers: AwaitingSupplierRow[];
  respondedSuppliers: RespondedSupplierRow[];
};

function supplierKey(id?: string | null, name?: string | null): string {
  const cleanId = id?.trim();
  if (cleanId) return `id:${cleanId}`;
  return `name:${(name ?? "").trim().toLowerCase()}`;
}

function asDate(value?: string | Date | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function awaitingDurationLabel(
  from: string | Date | null | undefined,
  now = new Date(),
): string {
  const start = asDate(from);
  if (!start) return "—";
  const minutes = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} dia(s)`;
}

export function summarizeQuotationResponses(input: {
  invites?: QuotationInviteSnapshot[];
  quotes?: QuotationQuoteSnapshot[];
  now?: Date;
}): QuotationResponseSummary {
  const now = input.now ?? new Date();
  const invites = input.invites ?? [];
  const quotes = input.quotes ?? [];

  const respondedKeys = new Set<string>();
  for (const quote of quotes) respondedKeys.add(supplierKey(quote.supplierId, quote.supplierName));
  for (const invite of invites) {
    if (invite.status === "submitted") respondedKeys.add(supplierKey(invite.supplierId, invite.supplierName));
  }

  const invited = new Map<string, QuotationInviteSnapshot>();
  const cancelled = new Set<string>();
  for (const invite of invites) {
    const key = supplierKey(invite.supplierId, invite.supplierName);
    if (invite.status === "cancelled") {
      cancelled.add(key);
      continue;
    }
    const current = invited.get(key);
    if (!current) {
      invited.set(key, invite);
      continue;
    }
    const currentAt = asDate(current.createdAt)?.getTime() ?? 0;
    const nextAt = asDate(invite.createdAt)?.getTime() ?? 0;
    if (invite.status === "submitted" || nextAt >= currentAt) invited.set(key, invite);
  }

  const awaitingSuppliers: AwaitingSupplierRow[] = [];
  let expired = 0;
  for (const [key, invite] of invited) {
    if (respondedKeys.has(key)) continue;
    const expiresAt = asDate(invite.expiresAt);
    const isExpired = Boolean(expiresAt && expiresAt.getTime() < now.getTime());
    if (isExpired) expired += 1;
    const email = invite.supplierEmail?.trim() || null;
    awaitingSuppliers.push({
      key,
      supplierName: invite.supplierName?.trim() || "Fornecedor",
      email,
      invitedAt: invite.createdAt ?? null,
      expiresAt: invite.expiresAt ?? null,
      status: isExpired ? "expired" : "pending",
      emailConfigured: Boolean(email),
    });
  }

  const respondedMap = new Map<string, RespondedSupplierRow>();
  for (const quote of quotes) {
    const key = supplierKey(quote.supplierId, quote.supplierName);
    const current = respondedMap.get(key);
    const respondedAt = quote.createdAt ?? null;
    if (!current) {
      respondedMap.set(key, {
        key,
        supplierName: quote.supplierName?.trim() || "Fornecedor",
        respondedAt,
        proposals: 1,
        totalAmount: quote.totalAmount ?? null,
        isWinner: Boolean(quote.isWinner),
      });
      continue;
    }
    current.proposals += 1;
    current.isWinner = current.isWinner || Boolean(quote.isWinner);
    const currentAt = asDate(current.respondedAt)?.getTime() ?? 0;
    const nextAt = asDate(respondedAt)?.getTime() ?? 0;
    if (nextAt >= currentAt) current.respondedAt = respondedAt;
  }
  for (const invite of invites) {
    if (invite.status !== "submitted") continue;
    const key = supplierKey(invite.supplierId, invite.supplierName);
    if (respondedMap.has(key)) continue;
    respondedMap.set(key, {
      key,
      supplierName: invite.supplierName?.trim() || "Fornecedor",
      respondedAt: invite.submittedAt ?? null,
      proposals: 1,
      totalAmount: null,
      isWinner: false,
    });
  }

  const respondedAmongInvited = [...invited.keys()].filter((key) => respondedKeys.has(key)).length;
  const invitedCount = invited.size;

  return {
    invited: invitedCount,
    responded: respondedMap.size,
    awaiting: awaitingSuppliers.length,
    cancelled: cancelled.size,
    expired,
    progressLabel: `${respondedAmongInvited}/${invitedCount}`,
    awaitingSuppliers,
    respondedSuppliers: [...respondedMap.values()],
  };
}

import { randomUUID } from 'node:crypto';

export const PURCHASE_EXECUTION_SNAPSHOT = 'purchase_execution_snapshot';

type ItemIdentity = { requestItemId?: string; productId?: string };

export function purchaseItemId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
    ? value
    : undefined;
}

export function identifyRequestItems<T extends object>(items: T[], previous?: unknown) {
  const stored = new Map<string, ItemIdentity>();
  if (Array.isArray(previous)) {
    for (const item of previous as ItemIdentity[]) {
      const id = purchaseItemId(item?.requestItemId);
      if (id) stored.set(id, item);
    }
  }
  return items.map((item) => {
    const requested = item as ItemIdentity;
    const existingId = purchaseItemId(requested.requestItemId);
    const existing = existingId ? stored.get(existingId) : undefined;
    const requestItemId = existingId && existing && existing.productId === requested.productId
      ? existingId
      : randomUUID();
    stored.delete(requestItemId);
    return { ...item, requestItemId };
  });
}

export function linkDocumentItems<T extends ItemIdentity>(items: T[], requestItems: unknown) {
  const request = Array.isArray(requestItems) ? requestItems as ItemIdentity[] : [];
  const used = new Set<string>();
  return items.map((item) => {
    const id = purchaseItemId(item.requestItemId);
    const source = id && !used.has(id) && request.find((line) => line?.requestItemId === id);
    const { requestItemId: _id, productId: _product, ...data } = item;
    if (!id || !source) {
      const documentedProduct = _product && request.some((line) => line?.productId === _product);
      return documentedProduct ? { ...data, productId: _product } : data;
    }
    used.add(id);
    return { ...data, requestItemId: id, ...(source.productId ? { productId: source.productId } : {}) };
  });
}

import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, type Product } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { isFootballPurchaseDepartment } from './purchase-football-gate.util';
import { dateKeyInBrazil } from '../common/brazil-time.util';

export const origins = ['direct', 'order', 'opening', 'donation', 'return', 'adjustment', 'transfer'] as const;
export type Operator = { userId: string; name: string };
export type Tx = Prisma.TransactionClient;
export type Access = Operator & { tenantId: string; manage: boolean; finance: boolean; reconcile: boolean; admin: boolean };

class EntryLine {
  @IsString() productId: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() itemId?: string;
  @IsOptional() @IsInt() @Min(0) received?: number;
  @IsInt() @Min(1) @Max(2147483647) quantity: number;
  @IsOptional() @Matches(/^\d{1,10}(\.\d{1,2})?$/) unitPrice?: string;
}
class Selection {
  @IsString() id: string;
  @IsString() version: string;
}
export class EntryInput {
  @IsUUID() requestKey: string;
  @IsIn(origins) origin: typeof origins[number];
  @IsString() receivedOn: string;
  @IsOptional() @IsString() purchasedOn?: string;
  @IsOptional() @IsIn(['BRL', 'USD', 'EUR']) currency?: string;
  @IsOptional() @IsString() supplierId?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() fromDepartmentId?: string;
  @IsOptional() @IsString() orderId?: string;
  @IsOptional() @IsString() evidenceId?: string;
  @IsOptional() @IsString() movementId?: string;
  @IsOptional() @IsString() @MaxLength(80) invoiceNumber?: string;
  @IsOptional() @IsString() @MaxLength(30) invoiceSeries?: string;
  @IsOptional() @IsString() @MaxLength(250) source?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => EntryLine) items: EntryLine[];
}
export class ClassificationInput {
  @IsUUID() requestKey: string;
  @IsIn(origins.filter((o) => o !== 'order')) origin: typeof origins[number];
  @IsOptional() @IsString() supplierId?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() evidenceId?: string;
  @IsOptional() @IsString() @MaxLength(80) invoiceNumber?: string;
  @IsOptional() @IsString() @MaxLength(30) invoiceSeries?: string;
  @IsString() @MaxLength(500) reason: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100)
  @ValidateNested({ each: true }) @Type(() => Selection) selection: Selection[];
  @IsBoolean() confirmed: boolean;
  @IsOptional() @IsUUID() previewId?: string;
}
export class VerifyInput {
  @IsString() financeId: string;
  @IsString() version: string;
}
export class ReturnInput {
  @IsString() version: string;
  @IsString() @MaxLength(500) reason: string;
}
export class CorrectionInput extends ReturnInput {
  @IsOptional() @IsString() @MaxLength(80) invoiceNumber?: string;
  @IsOptional() @IsString() @MaxLength(30) invoiceSeries?: string;
  @IsOptional() @IsString() evidenceId?: string;
}

export function evidenceMime(file: { buffer: Buffer; mimetype: string }) {
  const mime = file?.mimetype;
  if (file?.buffer?.length && ((mime === 'application/pdf' && file.buffer.subarray(0,5).toString() === '%PDF-') ||
      (mime === 'image/png' && file.buffer.subarray(0,8).toString('hex') === '89504e470d0a1a0a') ||
      (mime === 'image/jpeg' && file.buffer.subarray(0,3).toString('hex') === 'ffd8ff'))) return mime;
  throw new BadRequestException('Use PDF, PNG ou JPEG.');
}

export function calendar(value: string) {
  const date = new Date(value + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value || value > dateKeyInBrazil(new Date())) {
    throw new BadRequestException('Informe uma data válida até hoje.');
  }
  return date;
}

export function invoiceKey(supplierId?: string | null, number?: string | null, series?: string | null) {
  if (!supplierId || !number?.trim()) return null;
  const normalize = (v: string) => v.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+(?=\d)/, '');
  if (!normalize(number)) throw new BadRequestException('Número de nota inválido.');
  return [supplierId, normalize(series ?? ''), normalize(number)].join(':');
}

export function audit(tx: Tx, tenantId: string, actor: Operator, entityId: string, action: string, metadata: object) {
  return tx.procurementAuditLog.create({
    data: { tenantId, entityType: 'stock_movement', entityId, action,
      actorUserId: actor.userId, actorName: actor.name, metadata: JSON.parse(JSON.stringify(metadata)) },
  });
}

// Only BRL valuations enter the existing product price fields. Unknown costs stay unknown.
export async function postStock(tx: Tx, product: Product, actor: Operator, data: {
  entryId: string; quantity: number; unitPrice: Prisma.Decimal | null; currency: string;
  departmentId?: string | null; type: string; referenceType?: string; referenceId?: string;
  notes?: string; entryItemId?: string; unit?: string;
}) {
  const { currency, unit, ...movement } = data;
  const currentStock = product.currentStock + data.quantity;
  if (currentStock < 0 || currentStock > 2147483647) throw new BadRequestException('Quantidade incompatível com o saldo.');
  const price = data.quantity > 0 && currency === 'BRL' ? data.unitPrice : null;
  const pricing = price ? {
    currentPrice: price,
    ...(['purchase', 'opening'].includes(data.type) ? { purchasePrice: price } : {}),
    averagePrice: product.currentStock && product.averagePrice
      ? product.averagePrice.mul(product.currentStock).plus(price.mul(data.quantity)).div(currentStock).toDecimalPlaces(2)
      : price,
  } : {};
  const changed = await tx.product.updateMany({
    where: { id: product.id, tenantId: product.tenantId, currentStock: product.currentStock },
    data: { currentStock, ...pricing },
  });
  if (changed.count !== 1) throw new ConflictException('Saldo alterado. Atualize a tela.');
  const row = await tx.stockMovement.create({
    data: { ...movement, productId: product.id, entryUnit: unit || product.unit },
  });
  await audit(tx, product.tenantId, actor, row.id, 'inventory_entry', {
    before: { stock: product.currentStock }, after: { ...row, currency, stock: currentStock },
  });
  return row;
}

export const approvedExpense: Prisma.FinanceiroLancamentoWhereInput = {
  tipo: 'pagar', status: { in: ['pendente', 'parcial', 'pago'] }, cancelledAt: null,
  approvedAt: { not: null }, approvedByUserId: { not: null }, ownershipKind: 'native',
  transactionKind: 'operating_expense', sourceId: null,
  OR: [{ sourceModule: null }, { sourceModule: 'financeiro' }],
  AND: [{ OR: [{ recordOrigin: null }, { recordOrigin: { not: 'omie' } }] }],
};

// Recheck the canonical obligation at read time, including changes after reconciliation.
export async function verifiedEntries(tx: Tx, tenantId: string, ids: string[]) {
  const verified = new Set<string>();
  if (!ids.length) return verified;
  const rows = await tx.inventoryEntry.findMany({
    where: { tenantId, id: { in: [...new Set(ids)] }, status: 'verified', origin: 'direct',
      evidenceId: { not: null }, supplier: { tenantId }, finance: { ...approvedExpense, tenantId } },
    select: { id: true, supplierId: true, currency: true, invoiceNumber: true,
      department: { select: { name: true, tenantId: true } },
      finance: { select: { id: true, supplierId: true, currency: true, valor: true, documentNumber: true } },
      movements: { select: { department: { select: { name: true, tenantId: true } }, quantity: true, unitPrice: true, product: { select: { tenantId: true } } } } },
  });
  const conflicts = await tx.financeOmieMirrorRecord.findMany({
    where: { tenantId, financeiroLancamentoId: { in: rows.flatMap((r) => r.finance ? [r.finance.id] : []) },
      omieReconciliationState: { in: ['DIFFERENCE', 'POSSIBLE_MATCH'] } },
    select: { financeiroLancamentoId: true },
  });
  const rejected = new Set(conflicts.map((r) => r.financeiroLancamentoId));
  for (const e of rows) {
    const f = e.finance;
    if (e.department?.tenantId !== tenantId || isFootballPurchaseDepartment(e.department.name) ||
        e.movements.some((m) => m.department && (m.department.tenantId !== tenantId || isFootballPurchaseDepartment(m.department.name)))) continue;
    if (!f || rejected.has(f.id) || f.supplierId !== e.supplierId || f.currency !== e.currency ||
        !e.movements.length || e.movements.some((m) => m.product.tenantId !== tenantId || !m.unitPrice || m.quantity <= 0)) continue;
    if (e.invoiceNumber && f.documentNumber && invoiceKey(e.supplierId, e.invoiceNumber) !== invoiceKey(e.supplierId, f.documentNumber)) continue;
    const total = e.movements.reduce((sum, m) => sum.plus(m.unitPrice!.mul(m.quantity)), new Prisma.Decimal(0));
    if (f.valor.eq(total)) verified.add(e.id);
  }
  return verified;
}

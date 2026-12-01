import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceAuditService } from './finance-audit.service';
import { assertRefundWithin, installmentTotalsReconcile } from './finance-operational.logic';
import { moneyDecimal, moneyToNumber, splitInstallmentAmounts } from './finance-money.util';

@Injectable()
export class FinanceCardOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
  ) {}

  async registerPurchase(
    tenantId: string,
    input: {
      financeAccountId: string;
      descricao: string;
      amount: number;
      purchaseDate: string;
      currency?: string;
      supplierId?: string;
      financeCategoryId?: string;
      costCenterId?: string;
      installmentCount?: number;
      statementId?: string;
      idempotencyKey: string;
    },
    actorUserId?: string | null,
  ) {
    const card = await this.cardAccount(tenantId, input.financeAccountId);
    const count = input.installmentCount ?? 1;
    if (count < 1) throw new BadRequestException('Quantidade de parcelas inválida.');
    const existing = await this.prisma.financeiroLancamento.findFirst({
      where: {
        tenantId,
        sourceModule: 'financeiro',
        sourceType: count > 1 ? 'card_installment' : 'card_purchase',
        sourceId: count > 1 ? `${input.idempotencyKey}:1` : input.idempotencyKey,
      },
    });
    if (existing) return { lancamentoIds: [existing.id], duplicated: true };
    const total = moneyDecimal(input.amount);
    const parts = count > 1 ? splitInstallmentAmounts(total, count) : [total];
    if (!installmentTotalsReconcile(total, parts)) {
      throw new BadRequestException('Parcelas não fecham o valor da compra.');
    }
    if (input.statementId) {
      const statement = await this.prisma.financeCardStatement.findFirst({
        where: { id: input.statementId, tenantId },
      });
      if (!statement) throw new BadRequestException('Fatura não pertence a esta empresa.');
    }
    if (input.costCenterId) {
      const center = await this.prisma.financeCostCenter.findFirst({
        where: { id: input.costCenterId, tenantId, active: true },
      });
      if (!center) throw new BadRequestException('Centro de custo inválido para esta empresa.');
    }
    const ids = await this.prisma.$transaction(async (tx) => {
      const group =
        count > 1
          ? await tx.financeInstallmentGroup.create({
              data: {
                tenantId,
                reference: input.idempotencyKey,
                totalAmount: total,
                installmentCount: count,
                currency: card.currency,
                tipo: 'pagar',
                notes: 'Compra de cartão',
                createdByUserId: actorUserId ?? null,
              },
            })
          : null;
      const created: string[] = [];
      for (let index = 0; index < parts.length; index++) {
        const due = this.addMonths(input.purchaseDate, index);
        const lanc = await tx.financeiroLancamento.create({
          data: {
            tenantId,
            tipo: 'pagar',
            status: 'pendente',
            descricao: count > 1 ? `${input.descricao} (${index + 1}/${count})` : input.descricao,
            valor: parts[index],
            originalAmount: parts[index],
            currency: card.currency,
            dueDate: new Date(`${due}T00:00:00.000Z`),
            issueDate: new Date(`${input.purchaseDate.slice(0, 10)}T00:00:00.000Z`),
            competenceDate: new Date(`${input.purchaseDate.slice(0, 10)}T00:00:00.000Z`),
            supplierId: input.supplierId || null,
            financeCategoryId: input.financeCategoryId || null,
            financeAccountId: card.id,
            recordOrigin: 'manual_cup360',
            transactionKind: 'operating_expense',
            cardEventKind: count > 1 ? 'installment' : 'purchase',
            installmentGroupId: group?.id,
            installmentNumber: count > 1 ? index + 1 : null,
            installmentCount: count > 1 ? count : null,
            sourceModule: 'financeiro',
            sourceType: count > 1 ? 'card_installment' : 'card_purchase',
            sourceId: count > 1 ? `${input.idempotencyKey}:${index + 1}` : input.idempotencyKey,
            createdByUserId: actorUserId ?? null,
          },
        });
        if (input.costCenterId) {
          await tx.financeAllocationLine.create({
            data: {
              tenantId,
              financeiroLancamentoId: lanc.id,
              costCenterId: input.costCenterId,
              amount: parts[index],
              allocationMode: 'amount',
            },
          });
        }
        if (input.statementId) {
          await tx.financeCardStatementItem.create({
            data: {
              tenantId,
              statementId: input.statementId,
              financeiroLancamentoId: lanc.id,
              amount: parts[index],
              description: lanc.descricao,
              itemKind: count > 1 ? 'installment' : 'purchase',
            },
          });
        }
        created.push(lanc.id);
      }
      return created;
    });
    await this.audit.log({
      tenantId,
      eventType: 'card_purchase',
      actorUserId,
      metadata: { lancamentoIds: ids, amount: input.amount, installments: count },
    });
    return { lancamentoIds: ids, duplicated: false };
  }

  async registerRefund(
    tenantId: string,
    input: { purchaseId: string; amount: number; refundDate: string; reason: string; idempotencyKey: string },
    actorUserId?: string | null,
  ) {
    const purchase = await this.prisma.financeiroLancamento.findFirst({
      where: { id: input.purchaseId, tenantId },
    });
    if (!purchase || (purchase.cardEventKind !== 'purchase' && purchase.cardEventKind !== 'installment')) {
      throw new NotFoundException('Compra de cartão não encontrada.');
    }
    const prior = await this.prisma.financeiroLancamento.findMany({
      where: { tenantId, sourceModule: 'financeiro', sourceType: 'card_refund', referencia: purchase.id },
    });
    const already = prior.reduce((acc, row) => acc + moneyToNumber(row.valor), 0);
    try {
      assertRefundWithin(moneyToNumber(purchase.valor), already, input.amount);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Estorno inválido.');
    }
    const dup = prior.find((row) => row.sourceId === input.idempotencyKey);
    if (dup) return { lancamentoId: dup.id, duplicated: true };
    const row = await this.prisma.financeiroLancamento.create({
      data: {
        tenantId,
        tipo: 'pagar',
        status: 'pago',
        descricao: `Estorno: ${purchase.descricao}`,
        valor: moneyDecimal(input.amount),
        originalAmount: moneyDecimal(input.amount),
        currency: purchase.currency,
        dueDate: new Date(`${input.refundDate.slice(0, 10)}T00:00:00.000Z`),
        financeAccountId: purchase.financeAccountId,
        recordOrigin: 'manual_cup360',
        transactionKind: 'operating_expense',
        cardEventKind: 'refund',
        referencia: purchase.id,
        sourceModule: 'financeiro',
        sourceType: 'card_refund',
        sourceId: input.idempotencyKey,
        notas: input.reason.trim(),
        createdByUserId: actorUserId ?? null,
      },
    });
    await this.audit.log({
      tenantId,
      financeiroLancamentoId: purchase.id,
      eventType: 'card_refund',
      actorUserId,
      metadata: { refundId: row.id, amount: input.amount, reason: input.reason },
    });
    return { lancamentoId: row.id, duplicated: false };
  }

  async registerAdjustment(
    tenantId: string,
    input: { statementId: string; amount: number; description: string; kind: 'adjustment' | 'fee' | 'interest' },
    actorUserId?: string | null,
  ) {
    const statement = await this.prisma.financeCardStatement.findFirst({
      where: { id: input.statementId, tenantId },
    });
    if (!statement) throw new NotFoundException('Fatura não encontrada.');
    if (statement.status === 'paid') {
      throw new BadRequestException('Fatura paga não pode ser reescrita. Registre um ajuste auditado em fatura aberta.');
    }
    const item = await this.prisma.financeCardStatementItem.create({
      data: {
        tenantId,
        statementId: statement.id,
        amount: moneyDecimal(input.amount),
        description: input.description.trim(),
        itemKind: input.kind,
      },
    });
    await this.audit.log({
      tenantId,
      eventType: 'card_adjustment',
      actorUserId,
      metadata: { statementId: statement.id, itemId: item.id, amount: input.amount, kind: input.kind },
    });
    return item;
  }

  private async cardAccount(tenantId: string, id: string) {
    const card = await this.prisma.financeAccount.findFirst({
      where: { id, tenantId, accountType: 'CREDIT_CARD', active: true },
    });
    if (!card) throw new BadRequestException('Conta de cartão inválida.');
    return card;
  }

  private addMonths(iso: string, months: number): string {
    const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
    const cursor = new Date(Date.UTC(year, month - 1 + months, 1));
    const dim = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
    const clamped = Math.min(day, dim);
    const next = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), clamped));
    return next.toISOString().slice(0, 10);
  }
}

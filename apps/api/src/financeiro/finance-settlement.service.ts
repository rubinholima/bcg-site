import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceAuditService } from './finance-audit.service';
import { FinanceDelegationService } from './finance-delegation.service';
import { FinancePayrollDeductionService } from './finance-payroll-deduction.service';
import type { CognitoJwtPayload } from '../auth/jwt-auth.guard';
import { hasFinanceCapability } from './finance-access.util';
import { ModulesService } from '../modules/modules.service';
import {
  computeSettlementFinal,
  moneyDecimal,
  moneyEquals,
  moneyToNumber,
  moneyZero,
  obligationAmount,
} from './finance-money.util';

export type CreateSettlementInput = {
  tenantId: string;
  financeiroLancamentoId: string;
  idempotencyKey: string;
  settledAt: string;
  amountSettled: number;
  interestAmount?: number;
  penaltyAmount?: number;
  discountAmount?: number;
  abatementAmount?: number;
  otherAdjustmentAmount?: number;
  financePaymentMethodId?: string;
  actualFinanceAccountId?: string;
  settlementKind?: 'monetary' | 'non_cash';
  nonCashType?: 'permuta' | 'compensation' | 'other';
  manualSettlement?: boolean;
  manualReason?: string;
  accountOverrideReason?: string;
  referenceNotes?: string;
};

@Injectable()
export class FinanceSettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
    private readonly delegations: FinanceDelegationService,
    private readonly payrollDeduction: FinancePayrollDeductionService,
    private readonly modulesService: ModulesService,
  ) {}

  private async assertPayPermission(
    user: CognitoJwtPayload,
    tenantId: string,
    opts: { manual?: boolean; accountOverride?: boolean },
  ) {
    const role = user.role ?? user['cognito:groups']?.[0] ?? 'user';
    if (role === 'super_admin') return;
    const slugs = await this.modulesService.getSlugsForActor(user.sub, role);
    const userId = user.sub;
    const canPay =
      hasFinanceCapability(slugs, 'finance_pay', role) ||
      (await this.delegations.hasActiveDelegation(tenantId, userId, 'finance_pay'));
    if (!canPay) throw new ForbiddenException('Sem permissão para registrar pagamento.');

    if (opts.manual) {
      const canManual =
        hasFinanceCapability(slugs, 'finance_manual_settlement', role) ||
        (await this.delegations.hasActiveDelegation(tenantId, userId, 'finance_manual_settlement'));
      if (!canManual) throw new ForbiddenException('Sem permissão para baixa manual.');
    }
    if (opts.accountOverride) {
      const canOverride =
        hasFinanceCapability(slugs, 'finance_payment_account_override', role) ||
        (await this.delegations.hasActiveDelegation(
          tenantId,
          userId,
          'finance_payment_account_override',
        ));
      if (!canOverride) throw new ForbiddenException('Sem permissão para alterar conta de pagamento.');
    }
  }

  async createSettlement(
    user: CognitoJwtPayload,
    actorUserId: string | null,
    actorName: string | null,
    input: CreateSettlementInput,
  ) {
    const existing = await this.prisma.financeSettlement.findFirst({
      where: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey.trim() },
    });
    if (existing) return this.serializeSettlement(existing);

    const lanc = await this.prisma.financeiroLancamento.findFirst({
      where: { id: input.financeiroLancamentoId, tenantId: input.tenantId },
    });
    if (!lanc) throw new NotFoundException('Lançamento não encontrado.');
    if (lanc.status === 'cancelado') {
      throw new BadRequestException('Lançamento cancelado não pode ser baixado.');
    }
    const legacyCount = await this.prisma.financeSettlement.count({
      where: { financeiroLancamentoId: lanc.id },
    });
    if (legacyCount === 0 && lanc.status === 'pago' && lanc.settledAt) {
      throw new BadRequestException(
        'Registro com baixa legada. Use fluxo de correção ou conciliação.',
      );
    }

    const plannedId = lanc.financeAccountId;
    const kind = input.settlementKind === 'non_cash' ? 'non_cash' : 'monetary';
    const actualId = input.actualFinanceAccountId?.trim() || '';
    const accountOverride = kind === 'monetary' && Boolean(plannedId && plannedId !== actualId);
    if (accountOverride && !input.accountOverrideReason?.trim()) {
      throw new BadRequestException('Informe o motivo da conta efetiva diferente da planejada.');
    }

    await this.assertPayPermission(user, input.tenantId, {
      manual: input.manualSettlement,
      accountOverride,
    });

    if (kind === 'non_cash') {
      if (!input.nonCashType) throw new BadRequestException('Informe o tipo da liquidação não monetária.');
      if (!input.manualReason?.trim() && !input.referenceNotes?.trim()) {
        throw new BadRequestException('Informe o motivo da liquidação não monetária.');
      }
    } else {
      const account = await this.prisma.financeAccount.findFirst({
        where: { id: actualId, tenantId: input.tenantId, active: true },
      });
      if (!account) throw new BadRequestException('Conta financeira efetiva inválida.');
      if (account.currency !== lanc.currency) {
        throw new BadRequestException('Moeda da conta incompatível com o lançamento.');
      }
    }

    const amountSettled = moneyDecimal(input.amountSettled);
    if (amountSettled.lte(0)) throw new BadRequestException('Valor da baixa deve ser positivo.');

    const finalAmount = computeSettlementFinal({
      amountSettled,
      interestAmount: moneyDecimal(input.interestAmount ?? 0),
      penaltyAmount: moneyDecimal(input.penaltyAmount ?? 0),
      discountAmount: moneyDecimal(input.discountAmount ?? 0),
      abatementAmount: moneyDecimal(input.abatementAmount ?? 0),
      otherAdjustmentAmount: moneyDecimal(input.otherAdjustmentAmount ?? 0),
    });

    const ob = obligationAmount(lanc);
    const already = moneyDecimal(lanc.amountSettledTotal);
    const remaining = ob.sub(already);
    if (finalAmount.gt(remaining)) {
      throw new BadRequestException('Baixa excede o saldo em aberto do lançamento.');
    }

    const isPayrollMethod =
      input.financePaymentMethodId != null
        ? (
            await this.prisma.financePaymentMethod.findFirst({
              where: { id: input.financePaymentMethodId, tenantId: input.tenantId },
            })
          )?.semanticKey === 'PAYROLL_DEDUCTION'
        : false;

    try {
      const settlement = await this.prisma.$transaction(async (tx) => {
        const row = await tx.financeSettlement.create({
          data: {
            tenantId: input.tenantId,
            financeiroLancamentoId: lanc.id,
            idempotencyKey: input.idempotencyKey.trim(),
            settledAt: new Date(input.settledAt),
            amountSettled,
            interestAmount: moneyDecimal(input.interestAmount ?? 0),
            penaltyAmount: moneyDecimal(input.penaltyAmount ?? 0),
            discountAmount: moneyDecimal(input.discountAmount ?? 0),
            abatementAmount: moneyDecimal(input.abatementAmount ?? 0),
            otherAdjustmentAmount: moneyDecimal(input.otherAdjustmentAmount ?? 0),
            finalAmount,
            financePaymentMethodId: input.financePaymentMethodId ?? null,
            plannedFinanceAccountId: plannedId,
            actualFinanceAccountId: kind === 'non_cash' ? null : actualId,
            settlementKind: kind,
            nonCashType: kind === 'non_cash' ? input.nonCashType : null,
            manualSettlement: input.manualSettlement ?? false,
            manualReason: input.manualReason?.trim() || null,
            accountOverride,
            accountOverrideReason: accountOverride
              ? input.accountOverrideReason?.trim() || null
              : null,
            referenceNotes: input.referenceNotes?.trim() || null,
            performedByUserId: actorUserId,
            performedByName: actorName,
          },
        });

        const newTotal = already.add(finalAmount);
        const fullySettled = newTotal.gte(ob);
        const nextStatus = fullySettled ? 'pago' : 'parcial';

        await tx.financeiroLancamento.update({
          where: { id: lanc.id },
          data: {
            amountSettledTotal: newTotal,
            financeAccountSettledId: kind === 'non_cash' ? lanc.financeAccountSettledId : actualId,
            status: nextStatus,
            settledAt: fullySettled ? new Date(input.settledAt) : lanc.settledAt,
            settlementAmount: fullySettled ? finalAmount : lanc.settlementAmount,
          },
        });

        return row;
      });

      await this.audit.log({
        tenantId: input.tenantId,
        financeiroLancamentoId: lanc.id,
        eventType:
          kind === 'non_cash'
            ? 'non_cash_settlement'
            : input.manualSettlement
              ? 'manual_settlement'
              : 'settled',
        actorUserId,
        actorName,
        metadata: {
          settlementId: settlement.id,
          plannedFinanceAccountId: plannedId,
          actualFinanceAccountId: actualId,
          accountOverride,
          finalAmount: moneyToNumber(finalAmount),
          settlementKind: kind,
          nonCashType: input.nonCashType ?? null,
          accountingReviewRequired: kind === 'non_cash',
        },
      });

      if (accountOverride) {
        await this.audit.log({
          tenantId: input.tenantId,
          financeiroLancamentoId: lanc.id,
          eventType: 'payment_account_override',
          actorUserId,
          actorName,
          metadata: {
            plannedFinanceAccountId: plannedId,
            actualFinanceAccountId: actualId,
            reason: input.accountOverrideReason,
          },
        });
      }

      if (isPayrollMethod && lanc.tipo === 'receber') {
        // handled by payroll deduction scheduler — cash settlement cancels link
      } else if (lanc.payrollDeductionStatus !== 'none') {
        await this.payrollDeduction.cancelForCashSettlement(
          input.tenantId,
          lanc.id,
          actorUserId,
        );
      }

      return this.serializeSettlement(settlement);
    } catch (e) {
      if ((e as { code?: string })?.code === 'P2002') {
        const dup = await this.prisma.financeSettlement.findFirst({
          where: { tenantId: input.tenantId, idempotencyKey: input.idempotencyKey.trim() },
        });
        if (dup) return this.serializeSettlement(dup);
      }
      throw e;
    }
  }

  async reverseSettlement(
    user: CognitoJwtPayload,
    actorUserId: string | null,
    actorName: string | null,
    tenantId: string,
    settlementId: string,
    reason: string,
  ) {
    if (!reason.trim()) throw new BadRequestException('Informe o motivo do estorno.');
    await this.assertPayPermission(user, tenantId, { manual: true });
    const row = await this.prisma.financeSettlement.findFirst({
      where: { id: settlementId, tenantId },
    });
    if (!row) throw new NotFoundException('Baixa não encontrada.');
    if (row.reversedAt) throw new BadRequestException('Baixa já estornada.');
    const lanc = await this.prisma.financeiroLancamento.findFirst({
      where: { id: row.financeiroLancamentoId, tenantId },
    });
    if (!lanc) throw new NotFoundException('Lançamento não encontrado.');
    const nextTotal = moneyDecimal(lanc.amountSettledTotal).sub(row.finalAmount);
    if (nextTotal.lt(0)) throw new BadRequestException('Estorno deixaria o saldo inconsistente.');
    const ob = obligationAmount(lanc);
    const nextStatus = moneyEquals(nextTotal, moneyZero())
      ? 'pendente'
      : nextTotal.gte(ob)
        ? 'pago'
        : 'parcial';
    await this.prisma.$transaction(async (tx) => {
      await tx.financeSettlement.update({
        where: { id: row.id },
        data: {
          reversedAt: new Date(),
          reversedByUserId: actorUserId,
          reversalReason: reason.trim(),
        },
      });
      await tx.financeiroLancamento.update({
        where: { id: lanc.id },
        data: {
          amountSettledTotal: nextTotal,
          status: nextStatus,
          settledAt: nextStatus === 'pago' ? lanc.settledAt : null,
        },
      });
    });
    await this.audit.log({
      tenantId,
      financeiroLancamentoId: lanc.id,
      eventType: row.settlementKind === 'non_cash' ? 'non_cash_settlement_reversal' : 'settlement_reversal',
      actorUserId,
      actorName,
      metadata: {
        settlementId: row.id,
        settlementKind: row.settlementKind,
        restoredAmount: moneyToNumber(row.finalAmount),
        reason: reason.trim(),
        cashMovementCreated: false,
      },
    });
    return { id: row.id, status: nextStatus, outstanding: moneyToNumber(ob.sub(nextTotal)) };
  }

  async listSettlements(tenantId: string, lancamentoId: string) {
    const rows = await this.prisma.financeSettlement.findMany({
      where: { tenantId, financeiroLancamentoId: lancamentoId },
      orderBy: { settledAt: 'asc' },
      include: {
        proofs: { select: { id: true, fileName: true, uploadedAt: true } },
        financePaymentMethod: { select: { id: true, name: true } },
        actualFinanceAccount: { select: { id: true, name: true } },
        plannedFinanceAccount: { select: { id: true, name: true } },
      },
    });
    return rows.map((r) => ({
      ...this.serializeSettlement(r),
      proofs: r.proofs,
      paymentMethodName: r.financePaymentMethod?.name ?? null,
      actualAccountName: r.actualFinanceAccount?.name ?? null,
      plannedAccountName: r.plannedFinanceAccount?.name ?? null,
    }));
  }

  async pendingByPlannedAccount(
    tenantId: string,
    financeAccountId: string,
    tipo: 'pagar' | 'receber',
    filters?: {
      vencimentoDe?: string;
      vencimentoAte?: string;
      busca?: string;
      supplierId?: string;
      status?: string;
    },
  ) {
    const where: Prisma.FinanceiroLancamentoWhereInput = {
      tenantId,
      tipo,
      financeAccountId,
      status: { in: ['pendente', 'parcial'] },
      transactionKind: { not: 'internal_transfer' },
    };
    const st = filters?.status?.trim();
    if (st === 'pendente' || st === 'parcial') where.status = st;
    const de = filters?.vencimentoDe?.trim();
    const ate = filters?.vencimentoAte?.trim();
    if (de || ate) {
      where.dueDate = {};
      if (de) (where.dueDate as Prisma.DateTimeFilter).gte = new Date(`${de}T00:00:00.000Z`);
      if (ate) (where.dueDate as Prisma.DateTimeFilter).lte = new Date(`${ate}T23:59:59.999Z`);
    }
    const q = filters?.busca?.trim();
    if (q) {
      where.OR = [
        { contraparte: { contains: q, mode: 'insensitive' } },
        { descricao: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (filters?.supplierId?.trim()) where.supplierId = filters.supplierId.trim();

    const rows = await this.prisma.financeiroLancamento.findMany({
      where,
      orderBy: { dueDate: 'asc' },
      take: 500,
    });
    return rows.map((r) => ({
      ...r,
      valor: moneyToNumber(r.valor),
      amountSettledTotal: moneyToNumber(r.amountSettledTotal),
      remainingBalance: moneyToNumber(obligationAmount(r).sub(r.amountSettledTotal)),
      legacySettled:
        r.status === 'pago' &&
        r.settledAt != null &&
        !(r as { settlements?: unknown[] }).settlements,
    }));
  }

  serializeSettlement(row: {
    id: string;
    tenantId: string;
    financeiroLancamentoId: string;
    settledAt: Date;
    amountSettled: Prisma.Decimal;
    finalAmount: Prisma.Decimal;
    manualSettlement: boolean;
    accountOverride: boolean;
    [key: string]: unknown;
  }) {
    return {
      ...row,
      amountSettled: moneyToNumber(row.amountSettled as Prisma.Decimal),
      finalAmount: moneyToNumber(row.finalAmount as Prisma.Decimal),
    };
  }

  legacyInfo(lanc: {
    status: string;
    settledAt: Date | null;
    settlements?: { length: number } | unknown[];
  }) {
    const count = Array.isArray(lanc.settlements) ? lanc.settlements.length : 0;
    return {
      isLegacySettled: lanc.status === 'pago' && lanc.settledAt != null && count === 0,
      label: 'Baixa legada',
    };
  }

  remainingBalance(lanc: {
    originalAmount?: Prisma.Decimal | null;
    valor: Prisma.Decimal;
    amountSettledTotal: Prisma.Decimal;
  }): number {
    return moneyToNumber(obligationAmount(lanc).sub(lanc.amountSettledTotal));
  }
}

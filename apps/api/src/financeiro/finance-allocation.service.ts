import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { moneyDecimal, moneyEquals, moneyToNumber, obligationAmount } from './finance-money.util';
import { FinanceAuditService } from './finance-audit.service';
import {
  amountsFromPercents,
  assertAllocationScope,
  assertAmountAllocation,
  type AllocationDraft,
} from './finance-operational.logic';

export type AllocationLineInput = {
  financeCategoryId?: string;
  description?: string;
  amount?: number;
  percent?: number;
  costCenterId?: string;
  departmentId?: string;
  projectLabel?: string;
  footballCategory?: string;
  allocationMode?: 'amount' | 'percent';
};

@Injectable()
export class FinanceAllocationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
  ) {}

  async replaceLines(
    tenantId: string,
    lancamentoId: string,
    lines: AllocationLineInput[],
    actorUserId?: string | null,
  ) {
    const lanc = await this.prisma.financeiroLancamento.findFirst({
      where: { id: lancamentoId, tenantId },
    });
    if (!lanc) throw new NotFoundException('Lançamento não encontrado.');

    const target = obligationAmount(lanc);
    const mode = lines.some((l) => l.allocationMode === 'percent' || l.percent != null) ? 'percent' : 'amount';
    const drafts: AllocationDraft[] = [];
    const resolved: Array<AllocationLineInput & { amount: number }> = [];
    if (mode === 'percent') {
      const percents = lines.map((l) => l.percent ?? 0);
      let amounts: ReturnType<typeof amountsFromPercents>;
      try {
        amounts = amountsFromPercents(target, percents);
      } catch (e) {
        throw new BadRequestException(e instanceof Error ? e.message : 'Rateio percentual inválido.');
      }
      lines.forEach((line, index) => {
        resolved.push({ ...line, amount: moneyToNumber(amounts[index]), allocationMode: 'percent' });
      });
    } else {
      try {
        assertAmountAllocation(target, lines.map((l) => l.amount ?? 0));
      } catch (e) {
        throw new BadRequestException(e instanceof Error ? e.message : 'Rateio inválido.');
      }
      lines.forEach((line) => resolved.push({ ...line, amount: line.amount ?? 0, allocationMode: 'amount' }));
    }
    for (const line of resolved) {
      if (line.costCenterId) {
        const center = await this.prisma.financeCostCenter.findFirst({
          where: { id: line.costCenterId, tenantId, active: true },
        });
        if (!center) throw new BadRequestException('Centro de custo inválido para esta empresa.');
      }
      if (line.departmentId) {
        const department = await this.prisma.department.findFirst({
          where: { id: line.departmentId, tenantId },
        });
        if (!department) throw new BadRequestException('Departamento inválido para esta empresa.');
      }
      drafts.push({
        tenantId,
        costCenterId: line.costCenterId,
        departmentId: line.departmentId,
        projectLabel: line.projectLabel,
        footballCategory: line.footballCategory,
        financeCategoryId: line.financeCategoryId,
        description: line.description,
      });
    }
    try {
      assertAllocationScope(tenantId, drafts);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Rateio inválido.');
    }
    if (!moneyEquals(
      resolved.reduce((acc, l) => acc.add(moneyDecimal(l.amount)), moneyDecimal(0)),
      target,
    )) {
      throw new BadRequestException('Rateio deve totalizar o valor do lançamento.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.financeAllocationLine.deleteMany({
        where: { tenantId, financeiroLancamentoId: lancamentoId },
      });
      let order = 0;
      for (const line of resolved) {
        await tx.financeAllocationLine.create({
          data: {
            tenantId,
            financeiroLancamentoId: lancamentoId,
            financeCategoryId: line.financeCategoryId ?? null,
            costCenterId: line.costCenterId ?? null,
            departmentId: line.departmentId ?? null,
            projectLabel: line.projectLabel?.trim() || null,
            footballCategory: line.footballCategory?.trim() || null,
            allocationMode: line.allocationMode ?? 'amount',
            percent: line.percent != null ? moneyDecimal(line.percent) : null,
            description: line.description?.trim() || null,
            amount: moneyDecimal(line.amount),
            sortOrder: order++,
          },
        });
      }
    });

    await this.audit.log({
      tenantId,
      financeiroLancamentoId: lancamentoId,
      eventType: 'classification_changed',
      actorUserId: actorUserId ?? null,
      metadata: { lineCount: lines.length },
    });

    return this.list(tenantId, lancamentoId);
  }

  async list(tenantId: string, lancamentoId: string) {
    return this.prisma.financeAllocationLine.findMany({
      where: { tenantId, financeiroLancamentoId: lancamentoId },
      orderBy: { sortOrder: 'asc' },
      include: {
        financeCategory: { select: { id: true, name: true, parentId: true } },
        costCenter: { select: { id: true, code: true, name: true } },
      },
    });
  }
}

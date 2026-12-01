import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceAuditService } from './finance-audit.service';
import {
  FINANCE_RECURRENCE_AUTO_ENABLED,
  RECURRENCE_FREQUENCIES,
  amountsFromPercents,
  isoDateOnly,
  occurrenceKey,
  previewOccurrences,
  type RecurrenceFrequency,
} from './finance-operational.logic';
import { moneyDecimal, moneyToNumber } from './finance-money.util';

export type RecurrenceInput = {
  tipo: 'pagar' | 'receber';
  descricao: string;
  amount: number;
  currency?: string;
  supplierId?: string;
  customerId?: string;
  financeCategoryId?: string;
  costCenterId?: string;
  financeAccountId?: string;
  startDate: string;
  endDate?: string | null;
  frequency: RecurrenceFrequency;
  anchorDay?: number;
  notes?: string;
  allocationJson?: Prisma.InputJsonValue;
};

@Injectable()
export class FinanceRecurrenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
  ) {}

  automaticSchedulerEnabled(): boolean {
    return FINANCE_RECURRENCE_AUTO_ENABLED;
  }

  async list(
    tenantId: string,
    filters?: {
      status?: string;
      frequency?: string;
      search?: string;
      supplierId?: string;
      customerId?: string;
      financeCategoryId?: string;
      costCenterId?: string;
    },
  ) {
    return this.prisma.financeRecurrenceTemplate.findMany({
      where: {
        tenantId,
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.frequency ? { frequency: filters.frequency } : {}),
        ...(filters?.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(filters?.customerId ? { customerId: filters.customerId } : {}),
        ...(filters?.financeCategoryId ? { financeCategoryId: filters.financeCategoryId } : {}),
        ...(filters?.costCenterId ? { costCenterId: filters.costCenterId } : {}),
        ...(filters?.search ? { descricao: { contains: filters.search, mode: 'insensitive' } } : {}),
      },
      orderBy: { nextOccurrenceDate: 'asc' },
      include: { occurrences: { orderBy: { dueDate: 'desc' }, take: 12 } },
    });
  }

  async create(tenantId: string, input: RecurrenceInput, actorUserId?: string | null) {
    this.assertTemplate(input);
    const anchor = input.anchorDay ?? Number(isoDateOnly(input.startDate).slice(8, 10));
    const [next] = previewOccurrences({
      start: input.startDate,
      frequency: input.frequency,
      anchorDay: anchor,
      end: input.endDate,
      count: 1,
    });
    const row = await this.prisma.financeRecurrenceTemplate.create({
      data: {
        tenantId,
        tipo: input.tipo,
        descricao: input.descricao.trim(),
        amount: moneyDecimal(input.amount),
        currency: input.currency?.trim() || 'BRL',
        supplierId: input.supplierId || null,
        customerId: input.customerId || null,
        financeCategoryId: input.financeCategoryId || null,
        costCenterId: input.costCenterId || null,
        financeAccountId: input.financeAccountId || null,
        startDate: new Date(`${isoDateOnly(input.startDate)}T00:00:00.000Z`),
        endDate: input.endDate ? new Date(`${isoDateOnly(input.endDate)}T00:00:00.000Z`) : null,
        frequency: input.frequency,
        anchorDay: anchor,
        status: 'active',
        nextOccurrenceDate: next ? new Date(`${next}T00:00:00.000Z`) : null,
        notes: input.notes?.trim() || null,
        allocationJson: input.allocationJson,
        createdByUserId: actorUserId ?? null,
      },
    });
    await this.audit.log({
      tenantId,
      eventType: 'recurrence_created',
      actorUserId,
      metadata: { templateId: row.id, frequency: row.frequency, amount: input.amount },
    });
    return this.serialize(row);
  }

  async update(
    tenantId: string,
    id: string,
    input: Partial<RecurrenceInput> & { status?: 'active' | 'paused' | 'ended' },
    actorUserId?: string | null,
  ) {
    const current = await this.prisma.financeRecurrenceTemplate.findFirst({ where: { id, tenantId } });
    if (!current) throw new NotFoundException('Recorrência não encontrada.');
    const row = await this.prisma.financeRecurrenceTemplate.update({
      where: { id },
      data: {
        ...(input.descricao !== undefined ? { descricao: input.descricao.trim() } : {}),
        ...(input.amount !== undefined ? { amount: moneyDecimal(input.amount) } : {}),
        ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
        ...(input.endDate !== undefined
          ? { endDate: input.endDate ? new Date(`${isoDateOnly(input.endDate)}T00:00:00.000Z`) : null }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        ...(input.allocationJson !== undefined ? { allocationJson: input.allocationJson } : {}),
        ...(input.costCenterId !== undefined ? { costCenterId: input.costCenterId || null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updatedByUserId: actorUserId ?? null,
      },
    });
    if (input.status === 'ended') {
      await this.prisma.financeRecurrenceOccurrence.updateMany({
        where: { tenantId, templateId: id, status: 'scheduled' },
        data: { status: 'cancelled' },
      });
    }
    const eventType =
      input.status === 'paused'
        ? 'recurrence_paused'
        : input.status === 'active'
          ? 'recurrence_resumed'
          : input.status === 'ended'
            ? 'recurrence_ended'
            : 'recurrence_updated';
    await this.audit.log({
      tenantId,
      eventType,
      actorUserId,
      metadata: {
        templateId: id,
        previous: { status: current.status, descricao: current.descricao },
        next: { status: row.status, descricao: row.descricao },
      },
    });
    return this.serialize(row);
  }

  preview(template: { startDate: Date; endDate: Date | null; frequency: string; anchorDay: number }, count = 6) {
    return previewOccurrences({
      start: isoDateOnly(template.startDate),
      frequency: template.frequency as RecurrenceFrequency,
      anchorDay: template.anchorDay,
      end: template.endDate ? isoDateOnly(template.endDate) : null,
      count,
    });
  }

  async generate(
    tenantId: string,
    templateId: string,
    throughDate: string,
    actorUserId?: string | null,
  ) {
    const template = await this.prisma.financeRecurrenceTemplate.findFirst({
      where: { id: templateId, tenantId },
    });
    if (!template) throw new NotFoundException('Recorrência não encontrada.');
    if (template.status !== 'active') {
      throw new BadRequestException('Só uma recorrência ativa pode gerar ocorrências.');
    }
    const dates = previewOccurrences({
      start: isoDateOnly(template.startDate),
      frequency: template.frequency as RecurrenceFrequency,
      anchorDay: template.anchorDay,
      end: template.endDate ? isoDateOnly(template.endDate) : throughDate,
      count: 36,
    }).filter((date) => date <= isoDateOnly(throughDate));
    const created: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const due of dates) {
        const key = occurrenceKey(template.id, due);
        const existing = await tx.financeRecurrenceOccurrence.findFirst({
          where: { tenantId, occurrenceKey: key },
        });
        if (existing?.financeiroLancamentoId) continue;
        const occurrence =
          existing ??
          (await tx.financeRecurrenceOccurrence.create({
            data: {
              tenantId,
              templateId: template.id,
              occurrenceKey: key,
              dueDate: new Date(`${due}T00:00:00.000Z`),
              status: 'scheduled',
            },
          }));
        if (occurrence.status === 'generated') continue;
        const lanc = await tx.financeiroLancamento.create({
          data: {
            tenantId,
            tipo: template.tipo,
            status: 'pendente',
            descricao: template.descricao,
            valor: template.amount,
            originalAmount: template.amount,
            currency: template.currency,
            dueDate: new Date(`${due}T00:00:00.000Z`),
            supplierId: template.supplierId,
            customerId: template.customerId,
            financeCategoryId: template.financeCategoryId,
            financeAccountId: template.financeAccountId,
            recordOrigin: 'manual_cup360',
            transactionKind: template.tipo === 'receber' ? 'operating_income' : 'operating_expense',
            sourceModule: 'financeiro',
            sourceType: 'recurrence',
            sourceId: key,
            recurrenceTemplateId: template.id,
            recurrenceOccurrenceId: occurrence.id,
            createdByUserId: actorUserId ?? null,
          },
        });
        await this.copyAllocations(tx, tenantId, lanc.id, template);
        await tx.financeRecurrenceOccurrence.update({
          where: { id: occurrence.id },
          data: { status: 'generated', financeiroLancamentoId: lanc.id, generatedAt: new Date() },
        });
        created.push(lanc.id);
      }
      const upcoming = previewOccurrences({
        start: dates.at(-1) ?? isoDateOnly(template.startDate),
        frequency: template.frequency as RecurrenceFrequency,
        anchorDay: template.anchorDay,
        end: template.endDate ? isoDateOnly(template.endDate) : null,
        count: 2,
      });
      const next = upcoming.find((date) => date > isoDateOnly(throughDate)) ?? null;
      await tx.financeRecurrenceTemplate.update({
        where: { id: template.id },
        data: { nextOccurrenceDate: next ? new Date(`${next}T00:00:00.000Z`) : null },
      });
    });
    await this.audit.log({
      tenantId,
      eventType: 'recurrence_generated',
      actorUserId,
      metadata: { templateId, throughDate: isoDateOnly(throughDate), createdCount: created.length },
    });
    return { createdCount: created.length, lancamentoIds: created, automatic: false };
  }

  private async copyAllocations(
    tx: Prisma.TransactionClient,
    tenantId: string,
    lancamentoId: string,
    template: {
      allocationJson: Prisma.JsonValue | null;
      costCenterId: string | null;
      financeCategoryId: string | null;
      amount: Prisma.Decimal;
    },
  ) {
    const lines = this.allocationRows(template);
    if (!lines.length) return;
    const centerIds = [...new Set(lines.flatMap((line) => (line.costCenterId ? [line.costCenterId] : [])))];
    const departmentIds = [...new Set(lines.flatMap((line) => (line.departmentId ? [line.departmentId] : [])))];
    if (centerIds.length) {
      const found = await tx.financeCostCenter.count({ where: { tenantId, id: { in: centerIds } } });
      if (found !== centerIds.length) {
        throw new BadRequestException('Centro de custo da recorrência não pertence à empresa.');
      }
    }
    if (departmentIds.length) {
      const found = await tx.department.count({ where: { tenantId, id: { in: departmentIds } } });
      if (found !== departmentIds.length) {
        throw new BadRequestException('Departamento da recorrência não pertence à empresa.');
      }
    }
    await tx.financeAllocationLine.createMany({
      data: lines.map((line) => ({ ...line, tenantId, financeiroLancamentoId: lancamentoId })),
    });
  }

  private allocationRows(template: {
    allocationJson: Prisma.JsonValue | null;
    costCenterId: string | null;
    financeCategoryId: string | null;
    amount: Prisma.Decimal;
  }) {
    const raw = template.allocationJson;
    if (Array.isArray(raw) && raw.length > 0) {
      const drafts = raw.map((line, index) => {
        if (!line || typeof line !== 'object' || Array.isArray(line)) {
          throw new BadRequestException('Rateio da recorrência inválido.');
        }
        const row = line as Record<string, unknown>;
        return {
          financeCategoryId: typeof row.financeCategoryId === 'string' ? row.financeCategoryId : null,
          costCenterId: typeof row.costCenterId === 'string' ? row.costCenterId : null,
          departmentId: typeof row.departmentId === 'string' ? row.departmentId : null,
          projectLabel: typeof row.projectLabel === 'string' ? row.projectLabel : null,
          footballCategory: typeof row.footballCategory === 'string' ? row.footballCategory : null,
          allocationMode: row.allocationMode === 'percent' ? 'percent' : 'amount',
          percent: row.percent == null || row.percent === '' ? null : moneyDecimal(String(row.percent)),
          description: typeof row.description === 'string' ? row.description : null,
          amount: row.amount == null || row.amount === '' ? template.amount : moneyDecimal(String(row.amount)),
          sortOrder: index,
        };
      });
      if (drafts.some((line) => line.allocationMode === 'percent')) {
        const amounts = amountsFromPercents(template.amount, drafts.map((line) => line.percent ?? 0));
        return drafts.map((line, index) => ({ ...line, amount: amounts[index] }));
      }
      return drafts;
    }
    if (!template.costCenterId) return [];
    return [
      {
        financeCategoryId: template.financeCategoryId,
        costCenterId: template.costCenterId,
        departmentId: null,
        projectLabel: null,
        footballCategory: null,
        allocationMode: 'amount',
        percent: null,
        description: null,
        amount: template.amount,
        sortOrder: 0,
      },
    ];
  }

  private assertTemplate(input: RecurrenceInput) {
    if (!RECURRENCE_FREQUENCIES.includes(input.frequency)) {
      throw new BadRequestException('Frequência inválida.');
    }
    if (!(input.amount > 0)) throw new BadRequestException('Valor da recorrência deve ser positivo.');
    if (input.tipo !== 'pagar' && input.tipo !== 'receber') {
      throw new BadRequestException('Tipo da recorrência inválido.');
    }
  }

  private serialize<T extends { amount: Prisma.Decimal }>(row: T) {
    return { ...row, amount: moneyToNumber(row.amount) };
  }
}

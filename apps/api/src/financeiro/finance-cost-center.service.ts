import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceAuditService } from './finance-audit.service';
import { assertCostCenterParent, assertUniqueCostCenterCode } from './finance-operational.logic';
import { cadastroUpper, cadastroUpperRequired } from '../common/cadastro-text';

export type CostCenterInput = {
  code: string;
  name: string;
  description?: string;
  parentId?: string | null;
  departmentId?: string | null;
  footballCategory?: string | null;
  projectLabel?: string | null;
  legalEntityLabel?: string | null;
  active?: boolean;
};

@Injectable()
export class FinanceCostCenterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: FinanceAuditService,
  ) {}

  async list(
    tenantId: string,
    filters?: { search?: string; departmentId?: string; active?: string },
  ) {
    const active =
      filters?.active === 'true' ? true : filters?.active === 'false' ? false : undefined;
    const rows = await this.prisma.financeCostCenter.findMany({
      where: {
        tenantId,
        ...(active !== undefined ? { active } : {}),
        ...(filters?.departmentId ? { departmentId: filters.departmentId } : {}),
        ...(filters?.search
          ? {
              OR: [
                { name: { contains: filters.search, mode: 'insensitive' } },
                { code: { contains: filters.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ code: 'asc' }],
      include: {
        department: { select: { id: true, name: true } },
        _count: { select: { allocationLines: true } },
      },
    });
    return rows.map((row) => ({
      ...row,
      transactionCount: row._count.allocationLines,
    }));
  }

  async create(tenantId: string, input: CostCenterInput, actorUserId?: string | null) {
    const code = input.code.trim().toUpperCase();
    const existing = await this.prisma.financeCostCenter.findMany({
      where: { tenantId },
      select: { id: true, tenantId: true, parentId: true, code: true },
    });
    try {
      assertUniqueCostCenterCode(existing.map((row) => row.code), code);
      assertCostCenterParent(existing, null, input.parentId ?? null, tenantId);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Centro de custo inválido.');
    }
    if (input.departmentId) await this.assertDepartment(tenantId, input.departmentId);
    const row = await this.prisma.financeCostCenter.create({
      data: {
        tenantId,
        code,
        name: cadastroUpperRequired(input.name),
        description: cadastroUpper(input.description),
        parentId: input.parentId || null,
        departmentId: input.departmentId || null,
        footballCategory: input.footballCategory?.trim() || null,
        projectLabel: input.projectLabel?.trim() || null,
        legalEntityLabel: input.legalEntityLabel?.trim() || null,
        active: input.active ?? true,
        createdByUserId: actorUserId ?? null,
        updatedByUserId: actorUserId ?? null,
      },
    });
    await this.audit.log({
      tenantId,
      eventType: 'cost_center_created',
      actorUserId,
      metadata: { costCenterId: row.id, code: row.code, name: row.name },
    });
    return row;
  }

  async update(
    tenantId: string,
    id: string,
    input: Partial<CostCenterInput>,
    actorUserId?: string | null,
  ) {
    const current = await this.prisma.financeCostCenter.findFirst({ where: { id, tenantId } });
    if (!current) throw new NotFoundException('Centro de custo não encontrado.');
    const existing = await this.prisma.financeCostCenter.findMany({
      where: { tenantId },
      select: { id: true, tenantId: true, parentId: true, code: true },
    });
    if (input.code && input.code.trim().toUpperCase() !== current.code) {
      try {
        assertUniqueCostCenterCode(
          existing.filter((row) => row.id !== id).map((row) => row.code),
          input.code,
        );
      } catch (e) {
        throw new BadRequestException(e instanceof Error ? e.message : 'Código inválido.');
      }
    }
    const parentId = input.parentId === undefined ? current.parentId : input.parentId;
    try {
      assertCostCenterParent(
        existing.map((row) => ({ ...row, parentId: row.id === id ? parentId : row.parentId })),
        id,
        parentId,
        tenantId,
      );
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Hierarquia inválida.');
    }
    if (input.departmentId) await this.assertDepartment(tenantId, input.departmentId);
    const row = await this.prisma.financeCostCenter.update({
      where: { id },
      data: {
        ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
        ...(input.name !== undefined ? { name: cadastroUpperRequired(input.name) } : {}),
        ...(input.description !== undefined ? { description: cadastroUpper(input.description) } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId || null } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId || null } : {}),
        ...(input.footballCategory !== undefined
          ? { footballCategory: input.footballCategory?.trim() || null }
          : {}),
        ...(input.projectLabel !== undefined ? { projectLabel: input.projectLabel?.trim() || null } : {}),
        ...(input.legalEntityLabel !== undefined
          ? { legalEntityLabel: input.legalEntityLabel?.trim() || null }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        updatedByUserId: actorUserId ?? null,
      },
    });
    await this.audit.log({
      tenantId,
      eventType: input.active === false ? 'cost_center_deactivated' : 'cost_center_updated',
      actorUserId,
      metadata: {
        costCenterId: id,
        previous: { code: current.code, name: current.name, active: current.active, parentId: current.parentId },
        next: { code: row.code, name: row.name, active: row.active, parentId: row.parentId },
      },
    });
    return row;
  }

  private async assertDepartment(tenantId: string, departmentId: string) {
    const department = await this.prisma.department.findFirst({ where: { id: departmentId, tenantId } });
    if (!department) throw new BadRequestException('Departamento não pertence a esta empresa.');
  }
}

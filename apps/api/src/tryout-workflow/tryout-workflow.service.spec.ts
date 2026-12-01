import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TryoutWorkflowService } from './tryout-workflow.service';
import {
  isLegacyTryoutReviewRecord,
  isProspectInTryoutWorkflow,
} from './tryout-workflow.constants';
import { isProspectMinorFromBirthDate } from './tryout-age.util';
import { TryoutProspectDocumentsService } from './tryout-prospect-documents.service';

describe('Tryout workflow — regras de negócio', () => {
  it('legado flowPath=tryout sem stage/periodo não entra no workflow ativo', () => {
    expect(
      isLegacyTryoutReviewRecord({
        flowPath: 'tryout',
        tryoutWorkflowActivatedAt: null,
        tryoutWorkflowStage: null,
        tryoutPeriodStartedAt: null,
      }),
    ).toBe(true);
    expect(
      isProspectInTryoutWorkflow({
        flowPath: 'tryout',
        tryoutWorkflowStage: null,
        tryoutWorkflowActivatedAt: null,
      }),
    ).toBe(false);
  });

  it('menor exige autorização do responsável nos documentos', () => {
    const svc = new TryoutProspectDocumentsService({} as never, {} as never);
    const minor = svc.evaluateBlockingFromTypes(['identidade'], '2012-01-01');
    expect(minor.satisfied).toBe(false);
    expect(minor.missing).toContain('autorizacao_responsavel');
    const adult = svc.evaluateBlockingFromTypes(['identidade'], '1995-01-01');
    expect(adult.satisfied).toBe(true);
  });

  it('isProspectMinorFromBirthDate', () => {
    expect(isProspectMinorFromBirthDate('2015-06-01')).toBe(true);
    expect(isProspectMinorFromBirthDate('1990-06-01')).toBe(false);
  });
});

describe('TryoutWorkflowService — tenant isolation', () => {
  const tenantAccess = {
    assertCanAccessTenant: jest.fn((allowed: string[] | null, tenantId: string) => {
      if (allowed !== null && !allowed.includes(tenantId)) {
        throw new ForbiddenException('Acesso negado a esta empresa.');
      }
    }),
  };

  const prisma = {
    scoutingProspect: {
      findUnique: jest.fn(),
    },
  };

  const service = new TryoutWorkflowService(
    prisma as never,
    {} as never,
    {} as never,
    tenantAccess as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('nega prospect de outro tenant', async () => {
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-b',
    });
    await expect(
      service.getDossier('p1', ['tenant-a']),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('TryoutWorkflowService — renewPeriod desativado', () => {
  const service = new TryoutWorkflowService(
    {} as never,
    {} as never,
    {} as never,
    { assertCanAccessTenant: jest.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
  );

  it('renewPeriod lança BadRequestException', async () => {
    await expect(service.renewPeriod('x', {}, 'a')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('TryoutWorkflowService — avaliação semanal e gerência', () => {
  const tenantAccess = {
    assertCanAccessTenant: jest.fn(),
  };

  const prisma = {
    scoutingProspect: {
      findUnique: jest.fn(),
    },
    technicalStaff: {
      findFirst: jest.fn(),
    },
    tryoutCoachEvaluation: {
      findFirst: jest.fn(),
    },
  };

  const physioTryout = {
    getOperationalStatusForProspect: jest.fn(),
  };

  const service = new TryoutWorkflowService(
    prisma as never,
    {} as never,
    physioTryout as never,
    tenantAccess as never,
    {} as never,
    {} as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('createCoachEvaluation exige justificativa', async () => {
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 't1',
      flowPath: 'tryout',
      tryoutWorkflowActivatedAt: new Date(),
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutCycleNumber: 1,
      birthDate: '2000-01-01',
    });
    await expect(
      service.createCoachEvaluation(
        'p1',
        {
          staffId: 's1',
          technicalRating: 3,
          physicalRating: 3,
          tacticalRating: 3,
          cognitiveRating: 3,
          descriptiveObservation: 'Ok',
          justification: '   ',
          outcome: 'aprovado',
        },
        ['t1'],
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('createCoachEvaluation impede segunda avaliação no mesmo ciclo', async () => {
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 't1',
      flowPath: 'tryout',
      tryoutWorkflowActivatedAt: new Date(),
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutCycleNumber: 1,
      tryoutPeriodStartedAt: new Date(),
      tryoutPeriodEndsAt: new Date(),
      birthDate: '2000-01-01',
    });
    prisma.technicalStaff.findFirst.mockResolvedValue({ id: 's1', role: 'tecnico', name: 'Coach' });
    physioTryout.getOperationalStatusForProspect.mockResolvedValue({ canStartFieldEvaluation: true });
    prisma.tryoutCoachEvaluation.findFirst.mockResolvedValue({ id: 'ev1', cycleNumber: 1 });

    await expect(
      service.createCoachEvaluation(
        'p1',
        {
          staffId: 's1',
          technicalRating: 3,
          physicalRating: 3,
          tacticalRating: 3,
          cognitiveRating: 3,
          descriptiveObservation: 'Ok',
          justification: 'Motivo',
          outcome: 'aprovado',
        },
        ['t1'],
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('recordTryoutManagerDecision nega role não autorizada', async () => {
    await expect(
      service.recordTryoutManagerDecision(
        'p1',
        { decision: 'aprovado', presentationDate: '2026-10-01' },
        { role: 'editor' },
        ['t1'],
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('assertValidCoachStaff via createCoachEvaluation — staff de outro tenant', async () => {
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 't1',
      flowPath: 'tryout',
      tryoutWorkflowActivatedAt: new Date(),
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutCycleNumber: 1,
      birthDate: '2000-01-01',
    });
    prisma.technicalStaff.findFirst.mockResolvedValue(null);

    await expect(
      service.createCoachEvaluation(
        'p1',
        {
          staffId: 's-other',
          technicalRating: 3,
          physicalRating: 3,
          tacticalRating: 3,
          cognitiveRating: 3,
          descriptiveObservation: 'Ok',
          justification: 'Motivo',
          outcome: 'aprovado',
        },
        ['t1'],
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Tryout — treinador, handoff e isolamento', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');

  const tenantAccess = {
    assertCanAccessTenant: jest.fn((allowed: string[] | null, tenantId: string) => {
      if (allowed !== null && !allowed.includes(tenantId)) {
        throw new ForbiddenException('Acesso negado a esta empresa.');
      }
    }),
  };

  function build() {
    const prisma = {
      scoutingProspect: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      technicalStaff: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
      tryoutCoachEvaluation: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      user: { findFirst: jest.fn(), findMany: jest.fn() },
      platformAnnouncement: {
        findFirst: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      player: { create: jest.fn() },
    };
    const workflowEvents = { append: jest.fn() };
    const physio = { getOperationalStatusForProspect: jest.fn() };
    const service = new TryoutWorkflowService(
      prisma as never,
      { sendMail: jest.fn() } as never,
      physio as never,
      tenantAccess as never,
      workflowEvents as never,
      {} as never,
      {} as never,
    );
    return { prisma, service, workflowEvents, physio };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lista treinadores do clube pelo nome da função e prioriza a categoria', async () => {
    const { prisma, service } = build();
    prisma.technicalStaff.findMany.mockResolvedValue([
      {
        id: 'med',
        name: 'MEDICO',
        role: 'Médico',
        categories: ['sub12'],
        contractEnd: null,
        jobRole: { name: 'Médico', code: null },
      },
      {
        id: 'coach-other-cat',
        name: 'TECNICO SUB15',
        role: 'Técnico',
        categories: ['sub15'],
        contractEnd: null,
        jobRole: { name: 'Técnico', code: null },
      },
      {
        id: 'coach',
        name: 'TECNICO SUB12',
        role: 'Técnico',
        categories: ['sub12'],
        contractEnd: null,
        jobRole: { name: 'Técnico', code: null },
      },
      {
        id: 'ended',
        name: 'TECNICO ENCERRADO',
        role: 'tecnico',
        categories: ['sub12'],
        contractEnd: new Date('2020-01-01'),
        jobRole: null,
      },
    ]);
    const rows = await service.listCoachesForTryout('tenant-a', ['tenant-a'], 'sub12');
    expect(prisma.technicalStaff.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: 'tenant-a' } }),
    );
    expect(rows.map((r) => r.id)).toEqual(['coach', 'coach-other-cat']);
    expect(rows[0]?.matchesCategory).toBe(true);
    expect(rows[1]?.matchesCategory).toBe(false);
  });

  it('exclui treinador de outro clube', async () => {
    const { service } = build();
    await expect(service.listCoachesForTryout('tenant-b', ['tenant-a'])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('reatribuição do mesmo treinador não duplica pendência nem aviso', async () => {
    const { prisma, service } = build();
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-a',
      name: 'ATLETA',
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutWorkflowActivatedAt: new Date(),
      responsibleCoachStaffId: 'coach',
    });
    await service.setResponsibleCoach('p1', { staffId: 'coach' }, ['tenant-a'], 'user-1');
    expect(prisma.scoutingProspect.update).not.toHaveBeenCalled();
    expect(prisma.platformAnnouncement.create).not.toHaveBeenCalled();
  });

  it('atribuição cria um aviso e a repetição do mesmo treinador não cria outro', async () => {
    const { prisma, service } = build();
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-a',
      name: 'ATLETA',
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutWorkflowActivatedAt: new Date(),
      responsibleCoachStaffId: null,
      responsibleCoachHistory: [],
    });
    prisma.technicalStaff.findFirst.mockResolvedValue({
      id: 'coach',
      role: 'Técnico',
      name: 'COACH',
      email: 'coach@club.com',
      contractEnd: null,
      jobRole: { name: 'Técnico', code: null },
    });
    prisma.user.findFirst.mockImplementation(async (args: { where?: { email?: unknown; role?: string } }) => {
      if (args?.where?.email) return { id: 'coach-user', email: 'coach@club.com', role: 'editor' };
      if (args?.where?.role === 'super_admin') return { id: 'admin' };
      return { id: 'actor', email: 'ops@club.com', role: 'editor' };
    });
    prisma.platformAnnouncement.findFirst.mockResolvedValue(null);
    prisma.scoutingProspect.update.mockResolvedValue({ id: 'p1' });
    await service.setResponsibleCoach('p1', { staffId: 'coach' }, ['tenant-a'], 'actor');
    expect(prisma.platformAnnouncement.create).toHaveBeenCalledTimes(1);
    expect(prisma.platformAnnouncement.create.mock.calls[0][0].data.title).toBe(
      'Nova avaliação de Tryout',
    );

    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-a',
      name: 'ATLETA',
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutWorkflowActivatedAt: new Date(),
      responsibleCoachStaffId: 'coach',
    });
    prisma.platformAnnouncement.create.mockClear();
    await service.setResponsibleCoach('p1', { staffId: 'coach' }, ['tenant-a'], 'actor');
    expect(prisma.platformAnnouncement.create).not.toHaveBeenCalled();
  });

  it('treinador não atribuído não avalia e a semana intermediária não decide o elenco', async () => {
    const { prisma, service, physio } = build();
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-a',
      tryoutWorkflowStage: 'em_avaliacao_campo',
      tryoutWorkflowActivatedAt: new Date(),
      tryoutCycleNumber: 1,
      responsibleCoachStaffId: 'coach',
      birthDate: '2000-01-01',
    });
    prisma.technicalStaff.findFirst.mockImplementation(async (args: { where?: { email?: unknown } }) => {
      if (args?.where?.email) return null;
      return { id: 'coach', role: 'tecnico', contractEnd: null, jobRole: null };
    });
    prisma.tryoutCoachEvaluation.findFirst.mockResolvedValue(null);
    physio.getOperationalStatusForProspect.mockResolvedValue({ canStartFieldEvaluation: true });
    prisma.user.findFirst.mockResolvedValue({ id: 'u2', email: 'outro@club.com', role: 'editor' });
    await expect(
      service.createCoachEvaluation(
        'p1',
        {
          staffId: 'coach',
          technicalRating: 4,
          physicalRating: 4,
          tacticalRating: 4,
          cognitiveRating: 4,
          descriptiveObservation: 'Bom volume.',
          justification: 'Segue na semana.',
          outcome: 'aprovado',
        },
        ['tenant-a'],
        'u2',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('contador do treinador usa só avaliações atribuídas a ele', async () => {
    const { prisma, service } = build();
    prisma.user.findFirst.mockResolvedValue({ id: 'u1', email: 'coach@club.com', role: 'editor' });
    prisma.technicalStaff.findMany.mockResolvedValue([{ id: 'coach' }]);
    prisma.scoutingProspect.findMany.mockResolvedValue([
      {
        id: 'p1',
        tenantId: 'tenant-a',
        name: 'ATLETA',
        targetCategory: 'sub12',
        position: 'ATA',
        tryoutCycleNumber: 1,
        tryoutWorkflowStage: 'em_avaliacao_campo',
        responsibleCoachHistory: [{ at: '2026-11-01T12:00:00.000Z' }],
      },
    ]);
    const inbox = await service.listCoachInbox('u1', ['tenant-a'], 'tenant-a');
    expect(inbox.count).toBe(1);
    expect(inbox.pendingAthleteCount).toBe(1);
    expect(inbox.items[0]?.href).toBe('/dashboard/futebol/treinadores/tryouts/p1');
    expect(inbox.items[0]?.status).toBe('in_progress');

    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-b',
      responsibleCoachStaffId: 'coach',
    });
    await expect(service.getCoachAssignment('p1', 'u1', ['tenant-a'])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-a',
      responsibleCoachStaffId: 'outro',
    });
    prisma.user.findFirst.mockResolvedValue({ id: 'u2', email: 'intruso@club.com', role: 'editor' });
    prisma.technicalStaff.findFirst.mockResolvedValue(null);
    await expect(service.getCoachAssignment('p1', 'u2', ['tenant-a'])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    prisma.technicalStaff.findMany.mockResolvedValue([]);
    const missing = await service.listCoachInbox('u1', ['tenant-a']);
    expect(missing.eligible).toBe(true);
    expect(missing.count).toBe(0);
    expect(missing.unresolved).toContain('comissão técnica');

    prisma.technicalStaff.findMany.mockResolvedValue([{ id: 'coach' }]);
    prisma.scoutingProspect.findMany.mockResolvedValue([
      {
        id: 'p9',
        tenantId: 'tenant-a',
        name: 'EXTRA',
        targetCategory: 'sub12',
        position: 'MEI',
        tryoutCycleNumber: 2,
        tryoutWorkflowStage: 'em_avaliacao_campo',
        responsibleCoachHistory: [],
      },
    ]);
    prisma.tryoutCoachEvaluation.findMany.mockResolvedValue([
      { prospectId: 'p9', cycleNumber: 1, outcome: 'mais_uma_semana' },
    ]);
    const extra = await service.listCoachInbox('u1', ['tenant-a']);
    expect(extra.pendingAthleteCount).toBe(1);
    expect(extra.items[0]?.status).toBe('additional');

    expect(prisma.scoutingProspect.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          responsibleCoachStaffId: { in: ['coach'] },
          tenantId: 'tenant-a',
        }),
      }),
    );
  });

  it('gerente vê a fila real e editor não registra a decisão', async () => {
    const { prisma, service } = build();
    prisma.scoutingProspect.findMany.mockResolvedValue([
      {
        id: 'p1',
        tenantId: 'tenant-a',
        name: 'ATLETA',
        targetCategory: 'sub12',
        position: 'ATA',
        responsibleCoachStaffId: 'coach',
        updatedAt: new Date('2026-11-02T12:00:00.000Z'),
      },
    ]);
    prisma.tryoutCoachEvaluation.findFirst.mockResolvedValue({
      cycleNumber: 1,
      outcome: 'aprovado',
      staffName: 'COACH',
      descriptiveObservation: 'Aprovado tecnicamente.',
      evaluatedAt: new Date('2026-11-02T12:00:00.000Z'),
    });
    prisma.technicalStaff.findFirst.mockResolvedValue({ name: 'COACH' });
    const inbox = await service.listManagerInbox({ role: 'gerente' }, ['tenant-a'], 'tenant-a');
    expect(inbox.count).toBe(1);
    expect(inbox.items[0]?.recommendation).toBe('Aprovado');

    await expect(
      service.recordTryoutManagerDecision(
        'p1',
        { decision: 'aprovado' },
        { role: 'editor' },
        ['tenant-a'],
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejeição do gerente exige justificativa e não apaga a avaliação do treinador', async () => {
    const { prisma, service } = build();
    prisma.scoutingProspect.findUnique.mockResolvedValue({
      id: 'p1',
      tenantId: 'tenant-a',
      tryoutWorkflowStage: 'aguardando_gerencia',
      tryoutWorkflowActivatedAt: new Date(),
    });
    prisma.tryoutCoachEvaluation.findFirst.mockResolvedValue({ outcome: 'aprovado' });
    await expect(
      service.recordTryoutManagerDecision(
        'p1',
        { decision: 'reprovado' },
        { role: 'gerente', name: 'Gerente' },
        ['tenant-a'],
        'gerente-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.scoutingProspect.update).not.toHaveBeenCalled();
    expect(prisma.player.create).not.toHaveBeenCalled();
  });

  it('aprovação do treinador não cria atleta e o financeiro permanece fora do fluxo', () => {
    const src = fs.readFileSync(
      path.join(__dirname, 'tryout-workflow.service.ts'),
      'utf8',
    );
    const weekly = src.slice(
      src.indexOf("dto.outcome === 'mais_uma_semana'"),
      src.indexOf("dto.outcome === 'mais_uma_semana'") + 700,
    );
    expect(weekly).toContain('em_avaliacao_campo');
    expect(weekly).not.toContain('aguardando_gerencia');
    expect(src).not.toContain('promoteToPlayer');
    expect(src).not.toContain('player.create');
    expect(src).not.toContain('canViewFinancial');
    expect(src).not.toContain('financeiro');
  });
});


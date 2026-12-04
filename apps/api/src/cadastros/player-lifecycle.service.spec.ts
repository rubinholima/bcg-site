import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PlayersService } from './players.service';

function serviceWith(prisma: Record<string, unknown>) {
  return new PlayersService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe('ciclo de vida do atleta', () => {
  const player = {
    id: 'p1',
    tenantId: 't1',
    status: 'available',
    deletedAt: null,
    inactivatedAt: null,
    situationBeforeInactivation: null,
    registrationProfile: { sports: { situation: 'ativo' } },
  };

  function prisma() {
    const client = {
      player: {
        findUnique: jest.fn(async () => ({ ...player })),
        update: jest.fn(async () => ({})),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
      playerLifecycleAudit: {
        create: jest.fn(async () => ({})),
      },
      $transaction: jest.fn(async (arg: unknown) => {
        if (typeof arg === 'function') return arg(client);
        return arg;
      }),
    };
    return client;
  }

  it('não apaga o atleta no endpoint antigo', async () => {
    const db = prisma();
    const svc = serviceWith(db);
    await expect(svc.remove('p1', ['t1'])).rejects.toBeInstanceOf(BadRequestException);
    expect(db.player.delete).not.toHaveBeenCalled();
    expect(db.player.deleteMany).not.toHaveBeenCalled();
  });

  it('inativa e move para a lixeira sem exclusão física', async () => {
    const db = prisma();
    const svc = serviceWith(db);
    const actor = { userId: 'user-1', role: 'editor' };

    await svc.applyPlayerLifecycle(
      { action: 'inactivate', playerIds: ['p1'], reason: 'Fim de contrato', inactivatedOn: '2026-12-01' },
      actor,
      ['t1'],
    );
    expect(db.player.delete).not.toHaveBeenCalled();
    expect(db.player.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ inactivatedByUserId: 'user-1' }),
      }),
    );
    expect(db.playerLifecycleAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'inactivation',
          userId: 'user-1',
          tenantId: 't1',
          previousStatus: 'ativo',
          resultingStatus: 'desligado',
        }),
      }),
    );

    db.player.findUnique.mockResolvedValue({
      ...player,
      inactivatedAt: new Date('2026-12-01T12:00:00.000Z'),
      registrationProfile: { sports: { situation: 'desligado' } },
    });
    await svc.applyPlayerLifecycle(
      { action: 'soft_delete', playerIds: ['p1', 'p1'], reason: 'Cadastro duplicado na operação' },
      actor,
      ['t1'],
    );
    expect(db.player.delete).not.toHaveBeenCalled();
    expect(db.playerLifecycleAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'soft_deletion',
          userId: 'user-1',
          resultingStatus: 'lixeira',
        }),
      }),
    );
  });

  it('restauração fica restrita ao super admin e devolve a situação anterior', async () => {
    const db = prisma();
    const svc = serviceWith(db);
    await expect(
      svc.restorePlayer('p1', 'Retorno', { userId: 'user-2', role: 'editor' }, ['t1']),
    ).rejects.toBeInstanceOf(ForbiddenException);

    db.player.findUnique.mockResolvedValue({
      ...player,
      deletedAt: new Date(),
      statusBeforeDelete: 'injured',
      situationBeforeDelete: 'emprestado',
    });
    await svc.restorePlayer('p1', 'Retorno autorizado', { userId: 'admin-1', role: 'super_admin' }, null);
    expect(db.player.delete).not.toHaveBeenCalled();
    expect(db.player.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          deletedAt: null,
          status: 'injured',
        }),
      }),
    );
    expect(db.playerLifecycleAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'restoration',
          userId: 'admin-1',
          previousStatus: 'lixeira',
          resultingStatus: 'emprestado',
        }),
      }),
    );
  });
});

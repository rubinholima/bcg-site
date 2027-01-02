import { ExternalCompetitionService } from './external-competition.service';
import { planRosterReconciliation } from '../federation/competition-monitor.logic';
import type { Prisma } from '@prisma/client';
import { canonicalId, identifyShirt, jerseyKey, jerseyLabel, projectIdentities, validShirt } from './jersey-identity';

const fixture = {
  id: 'game', competitionId: 'cup', homeClubId: 'home', awayClubId: 'away',
  competition: { tenantId: 'tenant', federation: 'fpf' },
} as Parameters<typeof identifyShirt>[1];
const verified = { ...fixture.competition, id: 'official', name: 'Atleta A', sourceIdentity: 'reg:42', currentClub: 'Mandante' };
const input = { clubId: 'home', shirtNumber: 10, registrationId: '42', role: 'starter' as const, evidence: 'Súmula 1' };

function example() {
  const athlete = { ...fixture.competition, id: 'participant', sourceIdentity: jerseyKey('game', 'home', 10),
    identityHistory: [] as Prisma.JsonValue[], name: jerseyLabel(10) };
  const slot = { id: 'slot', clubId: 'home', shirtNumber: 10, athleteId: athlete.id, athlete, role: 'unknown',
    provisional: true, club: { competitionId: 'cup', name: 'Mandante' } };
  const roster = [slot];
  const evaluations = ['a', 'b'].map((evaluatorUserId, i) => ({
    evaluatorUserId, athleteId: athlete.id, clubId: 'home', score: i ? 0 : 8.5,
    status: i ? 'draft' : 'completed', observations: [{ minute: 0, text: evaluatorUserId }],
  }));
  const db = {
    externalCompetitionRosterEntry: { findMany: async () => roster, count: async () => 0,
      update: jest.fn(({ data }) => Object.assign(slot, data)) },
    externalCompetitionAthlete: {
      findFirst: jest.fn().mockResolvedValue(verified), findMany: async () => [verified],
      update: jest.fn(({ data }) => Object.assign(athlete, data)),
    },
    talentMonitor: { findUnique: jest.fn().mockResolvedValue(null), update: jest.fn() },
  };
  const tx = db as unknown as Prisma.TransactionClient;
  async function report() {
    const game = structuredClone({ id: 'game', roster, evaluations });
    await projectIdentities(tx, [{ tenantId: 'tenant', fixtures: [game] }] as unknown as Parameters<typeof projectIdentities>[1]);
    return game;
  }
  return { athlete, slot, roster, evaluations, db, tx, report };
}

describe('Avaliação por camisa', () => {
  it('separa partidas e equipes e valida os extremos', () => {
    expect(new Set([jerseyKey('a', 'home', 10), jerseyKey('a', 'away', 10), jerseyKey('b', 'home', 10)]).size).toBe(3);
    expect(planRosterReconciliation([{ id: 'p', athleteKey: jerseyKey('a', 'home', 10), provisional: true }], ['reg:42']).removeProvisionalIds).toEqual([]);
    expect([0, 1, 10.5, 999, 1000].map(validShirt)).toEqual([false, true, false, true, false]);
  });

  it('reutiliza o participante após o bloqueio do jogo e respeita acesso complementar', async () => {
    const homeClub = { id: 'home', competitionId: 'cup', name: 'Mandante' };
    const game = {
      ...fixture, status: 'finished', homeClub, awayClub: { ...homeClub, id: 'away' },
      competition: { ...fixture.competition, id: 'cup', sourceKey: 'fpf:copinha-sil:2027' },
      assignments: [] as Array<{ status: string }>,
    };
    const athletes: Array<{ id: string }> = [];
    const slots: Array<{ clubId: string; athleteId: string; shirtNumber: number }> = [];
    const db = {
      $queryRaw: jest.fn(),
      $transaction: (fn: (tx: unknown) => unknown) => fn(db),
      externalCompetitionFixture: { findUnique: () => game },
      externalMatchAssignment: { findFirst: jest.fn().mockResolvedValue({ id: 'other-game' }) },
      externalCompetitionAthlete: { create: jest.fn(({ data }) => {
        const athlete = { ...data, id: 'a' + athletes.length };
        athletes.push(athlete);
        return athlete;
      }) },
      externalCompetitionRosterEntry: {
        findMany: ({ where }: { where: { clubId: string } }) => slots.filter(s => s.clubId === where.clubId)
          .map(s => ({ ...s, athlete: athletes.find(a => a.id === s.athleteId) })),
        create: jest.fn(({ data }) => { slots.push(data); return { athleteId: data.athleteId }; }),
      },
    };
    const tenants = { assertCanAccessTenant: (scope: string[], tenant: string) => {
      if (!scope.includes(tenant)) throw new Error('fora do clube');
    } };
    const service = new ExternalCompetitionService(db as never, tenants as never, null as never, null as never, null as never);
    const open = (actor: string, clubId = 'home', allowed = ['tenant']) =>
      service.selectShirt('game', { clubId, shirtNumber: 10 }, actor, allowed, false);
    await expect(open('a', 'home', ['other'])).rejects.toThrow();
    db.externalMatchAssignment.findFirst.mockResolvedValueOnce(null);
    await expect(open('outsider')).rejects.toThrow();
    game.assignments = [{ status: 'completed' }];
    await expect(open('a')).rejects.toThrow();
    game.assignments = [{ status: 'pending' }];
    const first = await open('a');
    game.assignments = [];
    expect(await open('b')).toEqual(first);
    expect(await open('a', 'away')).not.toEqual(first);
    expect(db.externalCompetitionAthlete.create).toHaveBeenCalledTimes(2);
    expect(db.$queryRaw).toHaveBeenCalledTimes(6);
  });

  it('mantém duas autorias e o rascunho original ao identificar sem atleta pré-selecionado', async () => {
    const { tx, db, report, evaluations, athlete } = example();
    expect((await report()).evaluations).toEqual([]);
    const before = structuredClone(evaluations);
    expect((await identifyShirt(tx, fixture, input, 'manager', 'súmula')).conflict).toBe(false);
    expect(canonicalId(athlete, fixture.id)).toBe('official');
    expect((await report()).evaluations).toEqual(before.map(e => ({ ...e, athleteId: 'official' })));
    expect(evaluations).toEqual(before);
    expect((await identifyShirt(tx, fixture, input, 'manager', 'súmula')).unchanged).toBe(true);
    expect(db.externalCompetitionAthlete.update).toHaveBeenCalledTimes(1);
    expect(db.externalCompetitionAthlete.findFirst).toHaveBeenCalledWith({ where: { ...fixture.competition, sourceIdentity: 'reg:42' } });
  });

  it('exige aprovação de divergência e impede associação cruzada', async () => {
    const { athlete, tx, report } = example();
    athlete.name = 'Outro nome';
    expect((await identifyShirt(tx, fixture, input, 'manager')).conflict).toBe(true);
    expect((await report()).roster).toHaveLength(0);
    const approved = { ...input, athleteId: athlete.id, resolveConflict: true };
    await expect(identifyShirt(tx, fixture, { ...approved, clubId: 'away' }, 'manager')).rejects.toThrow();
    await expect(identifyShirt(tx, { ...fixture, competition: { ...fixture.competition, tenantId: 'other' } }, approved, 'manager')).rejects.toThrow();
    expect((await identifyShirt(tx, fixture, approved, 'manager')).conflict).toBe(false);
    expect((await report()).roster).toHaveLength(1);
  });

  it('preserva destaques e só reúne monitoramentos após aprovação', async () => {
    const { tx, db, athlete } = example();
    const event = { action: 'highlight', actorId: 'a', fixtureId: fixture.id, reason: 'Passe' };
    const first = { id: 'first', stage: 'preliminar', history: [event] };
    const second = { id: 'second', status: 'active', history: [{ action: 'create' }] };
    db.talentMonitor.findUnique.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
      .mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    expect((await identifyShirt(tx, fixture, input, 'manager')).conflict).toBe(true);
    expect(db.talentMonitor.update).not.toHaveBeenCalled();
    const result = await identifyShirt(tx, fixture, { ...input, athleteId: athlete.id, resolveConflict: true }, 'manager');
    expect(result.conflict).toBe(false);
    expect(db.talentMonitor.update.mock.calls[0][0].data.history).toEqual([second.history[0], expect.any(Object), event]);
    expect(db.talentMonitor.update.mock.calls[1][0].data.status).toBe('linked');
  });

  it('não escolhe entre duplicatas nem promove camisa sem nome verificado', async () => {
    const { roster, slot, tx, db } = example();
    db.externalCompetitionAthlete.findFirst.mockResolvedValue(null);
    await expect(identifyShirt(tx, fixture, input, 'manager')).rejects.toThrow();
    roster.push({ ...slot, id: 'duplicate' });
    await expect(identifyShirt(tx, fixture, { ...input, name: 'Atleta A' }, 'manager')).rejects.toThrow();
    expect(db.externalCompetitionRosterEntry.update).not.toHaveBeenCalled();
  });
});

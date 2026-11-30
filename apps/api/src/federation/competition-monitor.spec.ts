import { readFileSync } from 'fs';
import { join } from 'path';
import { parseFpfGroupBulletin } from './fpf/fpf-group.parser';
import { parseFpfFixtureTable } from './fpf/fpf-fixture.parser';
import { parseFpfMatchReport } from './fpf/fpf-report.parser';
import {
  appendObservation,
  appendRevision,
  assertCanEvaluate,
  assertSeasonIsolation,
  assignmentNotice,
  classifyRating,
  externalAthleteKey,
  matchesAssignmentFilter,
  mergeDraft,
  nextAssignmentStatus,
  normalizeScore,
  planRosterReconciliation,
  planUpsert,
  scheduleConflict,
  starsFromScore,
  syntheticTestRoster,
  teamCoverage,
} from './competition-monitor.logic';
import { buildFmfExternalId } from '../fmf-scraper/fmf-fixture.util';

const groupsText = readFileSync(join(__dirname, 'fpf/fixtures/copinha-2027-grupos.txt'), 'utf8');
const fixtureText = readFileSync(join(__dirname, 'fpf/fixtures/copinha-2026-tabela-grupo01.txt'), 'utf8');

describe('monitoramento de competição FPF', () => {
  it('lê os 32 grupos e 128 clubes do boletim oficial de 2027', () => {
    const groups = parseFpfGroupBulletin(groupsText);
    expect(groups).toHaveLength(32);
    expect(groups.reduce((sum, group) => sum + group.clubs.length, 0)).toBe(128);
    expect(groups[30]?.city).toContain('Santo André');
    expect(groups[30]?.clubs.map((club) => club.name)).toEqual(expect.arrayContaining(['CRUZEIRO EC SAF']));
  });

  it('lê a tabela publicada de 2026 sem transformar isso em temporada 2027', () => {
    const parsed = parseFpfFixtureTable(fixtureText);
    expect(parsed.season).toBe('2026');
    expect(parsed.fixtures).toHaveLength(6);
    expect(parsed.fixtures[0]?.sourceKey).toBe('fpf:2026:jogo:1');
    expect(() => assertSeasonIsolation('2027', parsed.season!)).toThrow(/2026/);
  });

  it('não inventa escalação quando a fonte é só a tabela', () => {
    const report = parseFpfMatchReport(fixtureText);
    expect(report.lineupSupported).toBe(false);
    expect(report.players).toEqual([]);
    expect(report.fixtures[0]?.home).toContain('SANTA FÉ');
  });

  it('deduplica por identificador estável e não por nome', () => {
    expect(externalAthleteKey({ registrationId: 'BID-1', sourceAthleteId: '99' })).toBe('reg:BID-1');
    expect(externalAthleteKey({ sourceAthleteId: '99' })).toBe('src:99');
    expect(externalAthleteKey({})).toBeNull();
    const plan = planUpsert(['grupo-01'], ['grupo-01', 'grupo-02']);
    expect(plan.update).toEqual(['grupo-01']);
    expect(plan.create).toEqual(['grupo-02']);
  });

  it('preserva avaliação ao trocar escalação provisória pela oficial', () => {
    const plan = planRosterReconciliation(
      [{ id: 'p1', athleteKey: 'src:1', provisional: true }, { id: 'o1', athleteKey: 'src:2', provisional: false }],
      ['src:2'],
    );
    expect(plan.removeProvisionalIds).toEqual(['p1']);
    expect(plan.preservedEvaluations).toBe(true);
  });

  it('detecta conflito de agenda e nota sem valor padrão', () => {
    const conflict = scheduleConflict(
      [{ userId: 'coach', fixtureId: 'a', kickoffMs: 1_000 }],
      { userId: 'coach', fixtureId: 'b', kickoffMs: 1_000 + 60 * 60 * 1000 },
    );
    expect(conflict?.fixtureId).toBe('a');
    expect(starsFromScore(null)).toBeNull();
    expect(starsFromScore(8)).toBe(4);
    expect(assignmentNotice({ matchLabel: 'Grupo 1', deadline: null }).dispatch).toBe(false);
  });

  it('avalia os dois times sem nota padrão e sem misturar treinadores', () => {
    const home = syntheticTestRoster('home');
    const away = syntheticTestRoster('away');
    expect(home.synthetic).toBe(true);
    expect(home.source).not.toBe('fpf');
    expect(starsFromScore(7.5)).toBe(3.75);
    expect(starsFromScore(null)).toBeNull();
    expect(() => starsFromScore(7.2)).toThrow(/0,5/);
    const marks = [
      { athleteId: 'h9', score: 8, status: 'draft' },
      { athleteId: 'a14', score: null, status: 'did_not_play' },
    ];
    expect(classifyRating(marks[0])).toBe('above_7');
    expect(classifyRating({ athleteId: 'x', score: 6, status: 'draft' })).toBe('from_5_to_7');
    expect(classifyRating({ athleteId: 'y', score: 4, status: 'draft' })).toBe('below_5');
    expect(classifyRating(null)).toBe('unevaluated');
    expect(teamCoverage(['h9', 'h14'], marks).untouched).toBe(1);
    const draft = mergeDraft({ score: 8 }, { score: 7.5 }, true);
    expect(draft?.score).toBe(7.5);
    expect(appendObservation([{ minute: 15, text: 'Posicionamento' }], { minute: 38, text: 'Passe' })).toHaveLength(2);
    expect(appendRevision([{ score: 6 }], { score: 7.5, evaluatorUserId: 'coach' })).toHaveLength(2);
    expect(classifyRating({ athleteId: 'z', score: null, status: 'draft' })).toBe('unevaluated');
    expect(normalizeScore(0)).toBe(0);
    expect(starsFromScore(0)).toBe(0);
    expect(nextAssignmentStatus('pending', 'start')).toBe('in_progress');
    expect(nextAssignmentStatus('in_progress', 'complete')).toBe('completed');
    expect(nextAssignmentStatus('completed', 'reopen')).toBe('reopened');
    expect(() => assertCanEvaluate({ actorId: 'outro', assignedIds: ['coach'], coordinator: false })).toThrow(/designação/);
    assertCanEvaluate({ actorId: 'coach', assignedIds: ['coach'], coordinator: false });
    const now = new Date('2027-01-10T15:00:00').getTime();
    expect(matchesAssignmentFilter({ status: 'pending', kickoffMs: null }, 'upcoming', now)).toBe(true);
    expect(matchesAssignmentFilter({ status: 'completed', kickoffMs: now }, 'pending', now)).toBe(false);
    expect(away.players.map((player) => player.role)).toEqual(['starter', 'substitute']);
  });

  it('mantém a identidade externa da FMF', () => {
    expect(buildFmfExternalId(12, { fmfJogoNumber: 4, homeName: 'A', awayName: 'B' } as never)).toBe('fmf-d12-j4');
  });
});

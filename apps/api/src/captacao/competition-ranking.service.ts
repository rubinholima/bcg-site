import { projectIdentities } from './jersey-identity';
import { assessmentKind } from './copinha-access';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import {
  assertCanReadRanking,
  buildRanking,
  exportRows,
  publicVideoNote,
  type CoverageFixture,
  type RankingMark,
  type RankingMode,
  type RankingQuery,
  type RosterAthlete,
  type AthleteRanking,
} from '../federation/competition-ranking.logic';
import { collapseMarks, competitionContext, pageContext, type ScoredMark } from '../federation/competition-intelligence.logic';

type QueryInput = Record<string, string | undefined>;

function notes(value: Prisma.JsonValue | null) {
  if (!Array.isArray(value)) return null;
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const text = 'text' in item && typeof item.text === 'string' ? item.text : '';
    if (!text) return [];
    const minute = 'minute' in item && typeof item.minute === 'number' ? item.minute : 0;
    return [{ minute, text }];
  });
}

function numberOrNull(value?: string) {
  if (value == null || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

@Injectable()
export class CompetitionRankingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantAccessService,
  ) {}

  private async highlights(tenantId: string, athleteIds: string[]) {
    const result = new Map<string, string>();
    if (!athleteIds.length) return result;
    const records = await this.prisma.talentMonitor.findMany({
      where: { tenantId, athleteId: { in: [...new Set(athleteIds)] } }, select: { athleteId: true, history: true },
    });
    for (const { athleteId, history } of records) {
      if (!Array.isArray(history)) continue;
      for (const h of history) {
        if (!h || typeof h !== 'object' || Array.isArray(h) || h.action !== 'highlight' ||
            typeof h.fixtureId !== 'string' || typeof h.actorId !== 'string') continue;
        result.set([h.fixtureId, athleteId, h.actorId].join(':'), typeof h.reason === 'string' && h.reason || 'Monitorar');
      }
    }
    return result;
  }

  async ranking(competitionId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.report(competitionId, input, allowed, coordinator);
    return {
      competition: report.competition,
      methodology: report.methodology,
      mode: report.mode,
      preliminary: report.preliminary,
      total: report.total,
      page: report.page,
      pageSize: report.pageSize,
      rows: report.rows.map(({ matchRatings: _matches, ...row }) => row),
      metrics: report.metrics,
      charts: report.charts,
      coverage: report.coverage,
      highlights: report.highlights,
      evaluators: report.evaluators,
    };
  }

  async printData(competitionId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.report(competitionId, input, allowed, coordinator);
    return {
      competition: report.competition,
      methodology: report.methodology,
      mode: report.mode,
      preliminary: report.preliminary,
      metrics: report.metrics,
      rows: exportRows(report.dataset),
    };
  }

  async profile(competitionId: string, athleteId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.report(competitionId, { ...input, page: '1', pageSize: '1' }, allowed, coordinator);
    const athlete = report.dataset.find((row) => row.athleteId === athleteId);
    const record = athlete
      ? await this.prisma.externalCompetitionAthlete.findFirst({
        where: { id: athleteId, tenantId: report.competition.tenantId },
        select: { prospectId: true, federation: true, sourceIdentity: true },
      })
      : null;
    if (!athlete || !record) throw new NotFoundException('Atleta externo não encontrado neste recorte.');
    const threshold = numberOrNull(input.divergence) ?? 2;
    return {
      competition: report.competition,
      methodology: report.methodology,
      mode: report.mode,
      preliminary: report.preliminary,
      athlete,
      identity: record,
      threshold,
      flaggedMatches: athlete.matchRatings.filter((match) => match.spread != null && match.spread >= threshold).map((match) => match.fixtureId),
    };
  }

  async exportCsv(competitionId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.report(competitionId, input, allowed, coordinator);
    const rows = exportRows(report.dataset);
    const header = Object.keys(rows[0] ?? { posicao: '', atleta: '' });
    const body = rows.map((row) => header.map((key) => JSON.stringify(row[key as keyof typeof row] ?? '')).join(','));
    return [`"${report.methodology.replace(/"/g, '""')}"`, header.join(','), ...body].join('\n');
  }

  async exportXlsx(competitionId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.report(competitionId, input, allowed, coordinator);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(exportRows(report.dataset)), 'Ranking');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[report.methodology], [report.competition.name, report.competition.season, report.mode]]), 'Metodologia');
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  private async report(competitionId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    try {
      assertCanReadRanking(coordinator);
    } catch {
      throw new ForbiddenException('Avaliação consolidada restrita à coordenação.');
    }
    const competition = await this.prisma.externalCompetition.findUnique({
      where: { id: competitionId },
      include: {
        fixtures: {
          include: {
            group: true,
            homeClub: true,
            awayClub: true,
            assignments: { include: { user: { select: { id: true, name: true } } } },
            roster: { include: { athlete: true, club: true } },
            evaluations: { include: { evaluator: { select: { id: true, name: true } } } },
          },
        },
      },
    });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.tenants.assertCanAccessTenant(allowed, competition.tenantId);
    await projectIdentities(this.prisma, [competition]);
    const recommendations = await this.highlights(competition.tenantId, competition.fixtures.flatMap(f => f.evaluations.map(e => e.athleteId)));
    const assignmentStatus = new Map<string, string>();
    for (const fixture of competition.fixtures) {
      for (const assignment of fixture.assignments) assignmentStatus.set(`${fixture.id}:${assignment.userId}`, assignment.status);
    }
    const roster: RosterAthlete[] = [];
    const marks: RankingMark[] = [];
    const fixtures: CoverageFixture[] = competition.fixtures.map((fixture) => {
      const home = fixture.homeClub?.name ?? fixture.homeLabel ?? 'A definir';
      const away = fixture.awayClub?.name ?? fixture.awayLabel ?? 'A definir';
      for (const slot of fixture.roster) {
        roster.push({
          athleteId: slot.athleteId,
          name: slot.athlete.name,
          clubName: slot.club.name,
          crestUrl: slot.club.competitionId === competition.id ? slot.club.crestUrl : null,
          position: slot.athlete.position,
          birthDate: slot.athlete.birthDate,
          fixtureId: fixture.id,
          phase: fixture.phase,
          groupName: fixture.group?.name ?? null,
          kickoffMs: fixture.kickoffAt?.getTime() ?? null,
        });
      }
      for (const evaluation of fixture.evaluations) {
        const slot = fixture.roster.find((item) => item.athleteId === evaluation.athleteId);
        const clubName = slot?.club.name ?? null;
        const opponent = clubName && clubName === fixture.homeClub?.name ? away : home;
        marks.push({
          athleteId: evaluation.athleteId,
          athleteName: slot?.athlete.name ?? 'Atleta externo',
          clubName,
          position: slot?.athlete.position ?? evaluation.position,
          birthDate: slot?.athlete.birthDate ?? null,
          fixtureId: fixture.id,
          phase: fixture.phase,
          groupName: fixture.group?.name ?? null,
          matchLabel: `${home} x ${away}`,
          opponent,
          kickoffMs: fixture.kickoffAt?.getTime() ?? null,
          dateLabel: fixture.dateLabel,
          homeScore: fixture.homeScore,
          awayScore: fixture.awayScore,
          evaluatorUserId: evaluation.evaluatorUserId,
          evaluatorName: evaluation.evaluator.name,
          score: evaluation.score,
          participation: evaluation.participation,
          highlight: recommendations.get([fixture.id, evaluation.athleteId, evaluation.evaluatorUserId].join(':')),
          assessmentKind: assessmentKind(evaluation.revisions),
          evaluationStatus: evaluation.status,
          assignmentStatus: assignmentStatus.get(`${fixture.id}:${evaluation.evaluatorUserId}`) ?? null,
          updatedAtMs: evaluation.updatedAt.getTime(),
          observation: evaluation.observation,
          technicalNotes: evaluation.technicalNotes,
          strengths: evaluation.strengths,
          improvements: evaluation.improvements,
          recommendation: evaluation.recommendation,
          observations: notes(evaluation.observations),
          videoNote: publicVideoNote(evaluation.videoRef),
        });
      }
      return {
        fixtureId: fixture.id,
        official: fixture.status !== 'pending_teams',
        phase: fixture.phase,
        groupName: fixture.group?.name ?? null,
        kickoffMs: fixture.kickoffAt?.getTime() ?? null,
        label: `${home} x ${away}`,
        assignments: fixture.assignments.map((assignment) => ({ userId: assignment.userId, name: assignment.user.name, status: assignment.status })),
      };
    });
    let built;
    try {
      built = buildRanking(roster, marks, fixtures, this.toQuery(competition.season, input));
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Filtro inválido.');
    }
    const highlights = {
      position: this.top(built.dataset, (row) => row.position ?? 'Posição não informada'),
      club: this.top(built.dataset, (row) => row.clubName ?? 'Clube não informado'),
      age: this.top(built.dataset, (row) => row.age == null ? 'Idade não verificada' : String(row.age)),
    };
    return {
      competition: { id: competition.id, name: competition.name, season: competition.season, tenantId: competition.tenantId },
      ...built,
      highlights,
    };
  }

  private top(rows: Array<{ name: string; displayAverage: string | null; matches: number; athleteId: string; position: string | null; clubName: string | null; age: number | null }>, label: (row: { position: string | null; clubName: string | null; age: number | null }) => string) {
    const groups = new Map<string, Array<{ athleteId: string; name: string; displayAverage: string | null; matches: number }>>();
    for (const row of rows) {
      const key = label(row);
      const list = groups.get(key) ?? [];
      if (list.length < 5) list.push({ athleteId: row.athleteId, name: row.name, displayAverage: row.displayAverage, matches: row.matches });
      groups.set(key, list);
    }
    return [...groups.entries()].map(([name, athletes]) => ({ name, athletes }));
  }

  private toQuery(season: string, input: QueryInput): RankingQuery {
    const mode: RankingMode = input.mode === 'preliminary' ? 'preliminary' : 'finalized';
    return {
      mode,
      season: input.season ?? null,
      competitionSeason: season,
      club: input.club || null,
      group: input.group || null,
      phase: input.phase || null,
      fixtureId: input.fixtureId || null,
      name: input.name || null,
      position: input.position || null,
      ageMin: numberOrNull(input.ageMin),
      ageMax: numberOrNull(input.ageMax),
      ageUnknown: input.age === 'unknown',
      evaluatorId: input.evaluatorId || null,
      fromMs: input.from ? new Date(`${input.from}T00:00:00`).getTime() : null,
      toMs: input.to ? new Date(`${input.to}T23:59:59`).getTime() : null,
      minMatches: numberOrNull(input.minMatches),
      minEvaluations: numberOrNull(input.minEvaluations),
      execBand: input.execBand || null,
      athleteKind: input.athleteKind,
      minCompetitions: numberOrNull(input.minCompetitions),
      band: (input.band as RankingQuery['band']) || null,
      customMin: numberOrNull(input.customMin),
      customMax: numberOrNull(input.customMax),
      sort: (input.sort as RankingQuery['sort']) || 'average',
      page: numberOrNull(input.page) ?? 1,
      pageSize: numberOrNull(input.pageSize) ?? 25,
    };
  }

  async consolidated(tenantId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.crossReport(tenantId, input, allowed, coordinator);
    return this.publicReport(report);
  }

  async consolidatedPrint(tenantId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.crossReport(tenantId, input, allowed, coordinator);
    return {
      competition: report.competition,
      methodology: report.methodology,
      mode: report.mode,
      preliminary: report.preliminary,
      rows: this.crossRows(report.dataset),
    };
  }

  async consolidatedCsv(tenantId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.crossReport(tenantId, input, allowed, coordinator);
    const rows = this.crossRows(report.dataset);
    const header = Object.keys(rows[0] ?? { atleta: '' });
    const body = rows.map((row) => header.map((key) => JSON.stringify(row[key as keyof typeof row] ?? '')).join(','));
    return [`"${report.methodology.replace(/"/g, '""')}"`, header.join(','), ...body].join('\n');
  }

  async consolidatedXlsx(tenantId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.crossReport(tenantId, input, allowed, coordinator);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(this.crossRows(report.dataset)), 'Ranking');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[report.methodology], [report.competition.name, report.mode, report.preliminary ? 'preliminar' : 'consolidado']]), 'Metodologia');
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  async dossier(tenantId: string, athleteId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    const report = await this.crossReport(tenantId, { ...input, page: '1', pageSize: '100' }, allowed, coordinator);
    const athlete = report.dataset.find((row) => row.athleteId === athleteId) as (AthleteRanking & { competitionAverages?: Array<{ id: string; name: string; season: string | null; category: string | null; displayAverage: string | null; matches: number }> }) | undefined;
    const record = await this.prisma.externalCompetitionAthlete.findFirst({
      where: { id: athleteId, tenantId },
      include: { player: { select: { id: true, name: true } }, talentMonitors: { include: { interests: true, tasks: true } } },
    });
    if (!athlete || !record) throw new NotFoundException('Atleta externo não encontrado neste recorte.');
    const clubs = [...new Set(athlete.matchRatings.map((match) => match.opponent).filter(Boolean))];
    return {
      competition: report.competition,
      methodology: report.methodology,
      mode: report.mode,
      preliminary: report.preliminary,
      athlete,
      identity: {
        federation: record.federation,
        sourceIdentity: record.sourceIdentity,
        prospectId: record.prospectId,
        playerId: record.playerId,
        playerName: record.player?.name ?? null,
        clubs: [record.currentClub, ...clubs].filter(Boolean),
      },
      competitions: athlete.competitionAverages,
      monitoring: record.talentMonitors.map((item) => ({
        id: item.id,
        stage: item.stage,
        kinds: item.interests.map((interest) => interest.kind),
        tasks: item.tasks.map((task) => ({ id: task.id, title: task.title, status: task.status })),
        nextAction: item.nextAction,
      })),
      threshold: numberOrNull(input.divergence) ?? 2,
      flaggedMatches: athlete.matchRatings.filter((match) => match.spread != null && match.spread >= (numberOrNull(input.divergence) ?? 2)).map((match) => match.fixtureId),
    };
  }

  private crossRows(rows: Array<AthleteRanking & { competitions?: number; competitionAverages?: Array<{ name: string; season: string | null; displayAverage: string | null }> }>) {
    return rows.map((row) => ({
      ...exportRows([row])[0],
      competicoes: row.competitions ?? 0,
      medias: (row.competitionAverages ?? []).map((item) => `${item.name} ${item.season ?? ''} ${item.displayAverage ?? '—'}`).join(' | '),
    }));
  }

  private publicReport(report: Awaited<ReturnType<CompetitionRankingService['crossReport']>>) {
    return {
      competition: report.competition,
      methodology: report.methodology,
      mode: report.mode,
      preliminary: report.preliminary,
      total: report.total,
      page: report.page,
      pageSize: report.pageSize,
      reviews: report.dataset.filter(a => a.review).map(({ athleteId, name, displayAverage, highest, lowest }) =>
        ({ athleteId, name, displayAverage, highest, lowest })),
      rows: (report.rows as Array<AthleteRanking & { positionRank: number; competitionAverages?: Array<{ name: string; season: string | null; category: string | null; displayAverage: string | null }> }>).map(({ matchRatings: _matches, competitionAverages, ...row }) => ({
        ...row,
        competitionAverages,
      })),
      metrics: report.metrics,
      charts: report.charts,
      coverage: report.coverage,
      highlights: report.highlights,
      evaluators: report.evaluators,
    };
  }

  private async crossReport(tenantId: string, input: QueryInput, allowed: string[] | null, coordinator: boolean) {
    try {
      assertCanReadRanking(coordinator);
    } catch {
      throw new ForbiddenException('Avaliação consolidada restrita à coordenação.');
    }
    this.tenants.assertCanAccessTenant(allowed, tenantId);
    if (!tenantId) throw new BadRequestException('Informe a empresa.');
    const ids = (input.competitions || input.competition || '').split(',').map((item) => item.trim()).filter(Boolean);
    const seasons = (input.seasons ?? input.season ?? '').split(',').map((item) => item.trim()).filter(Boolean);
    const competitions = await this.prisma.externalCompetition.findMany({
      where: {
        tenantId,
        ...(ids.length ? { id: { in: ids } } : {}),
        ...(seasons.length ? { season: { in: seasons } } : {}),
        ...(input.origin ? { origin: input.origin } : {}),
        ...(input.category ? { category: input.category } : {}),
      },
      include: {
        fixtures: {
          include: {
            group: true,
            homeClub: true,
            awayClub: true,
            assignments: { include: { user: { select: { id: true, name: true } } } },
            roster: { where: { athlete: { tenantId }, club: { competition: { tenantId } } }, include: { athlete: true, club: true } },
            evaluations: { where: { athlete: { tenantId } }, include: { evaluator: { select: { id: true, name: true } }, athlete: true } },
          },
        },
      },
    });
    const roster: RosterAthlete[] = [];
    const marks: ScoredMark[] = [];
    await projectIdentities(this.prisma, competitions);
    const recommendations = await this.highlights(tenantId, competitions.flatMap(c => c.fixtures.flatMap(f => f.evaluations.map(e => e.athleteId))));
    const fixtures: CoverageFixture[] = [];
    const reportIds = competitions.flatMap((competition) => competition.fixtures.map((fixture) => fixture.fmfMatchReportId).filter((id): id is string => Boolean(id)));
    const operational = reportIds.length
      ? await this.prisma.coachMatchReport.findMany({
        where: { fmfMatchReportId: { in: reportIds }, status: { in: ['rascunho', 'finalizado'] } },
        include: { playerRatings: { include: { player: true } } },
      })
      : [];
    const athleteByPlayer = new Map<string, string>();
    for (const competition of competitions) {
      for (const fixture of competition.fixtures) {
        for (const slot of fixture.roster) {
          if (slot.athlete.playerId) athleteByPlayer.set(slot.athlete.playerId, slot.athleteId);
        }
      }
    }
    for (const competition of competitions) {
      for (const fixture of competition.fixtures) {
        const home = fixture.homeClub?.name ?? fixture.homeLabel ?? 'A definir';
        const away = fixture.awayClub?.name ?? fixture.awayLabel ?? 'A definir';
        const matchKey = fixture.fmfMatchReportId ? `fmf:${fixture.fmfMatchReportId}` : fixture.id;
        for (const slot of fixture.roster) {
          if (input.athleteKind === 'internal' && !slot.athlete.playerId) continue;
          if (input.athleteKind === 'external' && slot.athlete.playerId) continue;
          roster.push({
            athleteId: slot.athleteId,
            name: slot.athlete.name,
            clubName: slot.club.name,
            crestUrl: slot.club.competitionId === competition.id ? slot.club.crestUrl : null,
            position: slot.athlete.position,
            birthDate: slot.athlete.birthDate,
            fixtureId: matchKey,
            phase: fixture.phase,
            groupName: fixture.group?.name ?? null,
            kickoffMs: fixture.kickoffAt?.getTime() ?? null,
          });
        }
        for (const evaluation of fixture.evaluations) {
          if (input.athleteKind === 'internal' && !evaluation.athlete.playerId) continue;
          if (input.athleteKind === 'external' && evaluation.athlete.playerId) continue;
          const slot = fixture.roster.find((item) => item.athleteId === evaluation.athleteId);
          marks.push({
            athleteId: evaluation.athleteId,
            athleteName: slot?.athlete.name ?? evaluation.athlete.name,
            clubName: slot?.club.name ?? evaluation.athlete.currentClub,
            position: slot?.athlete.position ?? evaluation.position,
            birthDate: slot?.athlete.birthDate ?? evaluation.athlete.birthDate,
            fixtureId: fixture.id,
            canonicalMatchKey: matchKey,
            competitionId: competition.id,
            competitionName: competition.name,
            season: competition.season,
            category: competition.category,
            source: 'scouting',
            internalAthlete: Boolean(evaluation.athlete.playerId),
            phase: fixture.phase,
            groupName: fixture.group?.name ?? null,
            matchLabel: `${home} x ${away}`,
            opponent: (slot?.club.name ?? '') === (fixture.homeClub?.name ?? '') ? away : home,
            kickoffMs: fixture.kickoffAt?.getTime() ?? null,
            dateLabel: fixture.dateLabel,
            homeScore: fixture.homeScore,
            awayScore: fixture.awayScore,
            evaluatorUserId: evaluation.evaluatorUserId,
            evaluatorName: evaluation.evaluator.name,
            score: evaluation.score,
            participation: evaluation.participation,
            highlight: recommendations.get([fixture.id, evaluation.athleteId, evaluation.evaluatorUserId].join(':')),
            assessmentKind: assessmentKind(evaluation.revisions),
            evaluationStatus: evaluation.status,
            assignmentStatus: fixture.assignments.find((item) => item.userId === evaluation.evaluatorUserId)?.status ?? null,
            updatedAtMs: evaluation.updatedAt.getTime(),
            observation: evaluation.observation,
            technicalNotes: evaluation.technicalNotes,
            strengths: evaluation.strengths,
            improvements: evaluation.improvements,
            recommendation: evaluation.recommendation,
            observations: notes(evaluation.observations),
            videoNote: publicVideoNote(evaluation.videoRef),
          });
        }
        for (const report of operational.filter((item) => item.fmfMatchReportId === fixture.fmfMatchReportId)) {
          for (const rating of report.playerRatings) {
            const athleteId = athleteByPlayer.get(rating.playerId);
            if (!athleteId) continue;
            marks.push({
              athleteId,
              athleteName: rating.player.name,
              clubName: fixture.homeLabel,
              position: null,
              birthDate: rating.player.birthDate,
              fixtureId: fixture.id,
              canonicalMatchKey: matchKey,
              competitionId: competition.id,
              competitionName: competition.name,
              season: competition.season,
              category: competition.category,
              source: 'operational',
              internalAthlete: true,
              phase: fixture.phase,
              groupName: fixture.group?.name ?? null,
              matchLabel: `${home} x ${away}`,
              opponent: away,
              kickoffMs: fixture.kickoffAt?.getTime() ?? null,
              dateLabel: fixture.dateLabel,
              homeScore: fixture.homeScore,
              awayScore: fixture.awayScore,
              evaluatorUserId: report.authorUserId ?? report.staffId ?? `relatorio:${report.id}`,
              evaluatorName: 'Relatório operacional',
              score: rating.rating,
              participation: null,
              evaluationStatus: null,
              assignmentStatus: report.status === 'finalizado' ? 'completed' : 'in_progress',
              updatedAtMs: report.updatedAt.getTime(),
              observation: rating.individualReport,
              technicalNotes: null,
              observations: null,
              videoNote: null,
            });
          }
        }
        fixtures.push({
          fixtureId: matchKey,
          official: fixture.status !== 'pending_teams',
          phase: fixture.phase,
          groupName: fixture.group?.name ?? null,
          kickoffMs: fixture.kickoffAt?.getTime() ?? null,
          label: `${home} x ${away}`,
          assignments: fixture.assignments.map((assignment) => ({ userId: assignment.userId, name: assignment.user.name, status: assignment.status })),
        });
      }
    }
    const collapsed = collapseMarks(marks);
    let built;
    try {
      built = buildRanking(roster, collapsed, fixtures, { ...this.toQuery('all', { ...input, season: undefined }), competitionSeason: 'all', season: null });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Filtro inválido.');
    }
    const selectedMarks = new Set(built.dataset.flatMap(a => a.matchRatings.flatMap(m =>
      m.scores.map(score => [a.athleteId, m.fixtureId, score.evaluatorUserId].join(':')))));
    const scoped = collapsed.filter(m => selectedMarks.has([m.athleteId, m.fixtureId, m.evaluatorUserId].join(':')));
    const contextual = competitionContext(built.dataset, scoped, input.mode === 'preliminary' ? 'preliminary' : 'finalized', numberOrNull(input.minCompetitions));
    const paged = pageContext(contextual, numberOrNull(input.page) ?? 1, numberOrNull(input.pageSize) ?? 25);
    const monitors = await this.prisma.talentMonitor.findMany({
      where: { tenantId, athleteId: { in: paged.dataset.map((row) => row.athleteId) } },
      select: {
        athleteId: true, stage: true, status: true, interests: { select: { kind: true } },
        tasks: { select: { status: true, deadlineAt: true } },
      },
    });
    const monitoring = new Map(monitors.map((item) => [item.athleteId, item.status === 'archived' ? 'arquivado' : item.stage]));
    const photos = await this.prisma.externalCompetitionAthlete.findMany({
      where: { tenantId, id: { in: paged.rows.map((row) => row.athleteId) } },
      select: { id: true, player: { select: { photoUrl: true } } },
    });
    const active = monitors.filter(m => m.status === 'active');
    const keys = new Set(built.coverage.map(row => row.fixtureId));
    const selected = new Set(paged.dataset.map(a => a.athleteId));
    const second = new Set<string>();
    const actualFixtureIds = new Map<string, string>();
    const participating = new Set<string>();
    for (const competition of competitions) {
      for (const f of competition.fixtures) {
        if (!keys.has(f.fmfMatchReportId ? 'fmf:' + f.fmfMatchReportId : f.id)) continue;
        actualFixtureIds.set(f.fmfMatchReportId ? 'fmf:' + f.fmfMatchReportId : f.id, f.id);
        participating.add(competition.id);
        for (const a of f.assignments) {
          if (a.targetAthleteId && selected.has(a.targetAthleteId) && a.status !== 'completed' &&
              (!input.evaluatorId || a.userId === input.evaluatorId)) second.add(a.targetAthleteId);
        }
      }
    }
    const photoByAthlete = new Map(photos.map((item) => [item.id, item.player?.photoUrl ?? null]));
    return {
      competition: {
        id: competitions.map((item) => item.id).join(','),
        name: competitions.map((item) => item.name).join(', ') || 'Competições autorizadas',
        season: [...new Set(competitions.map((item) => item.season))].join(', '),
        tenantId,
      },
      methodology: built.methodology,
      mode: built.mode,
      preliminary: built.preliminary,
      total: paged.total,
      page: paged.page,
      pageSize: paged.pageSize,
      rows: paged.rows.map((row) => ({
        ...row,
        monitoring: monitoring.get(row.athleteId) ?? 'sem monitoramento',
        photoUrl: photoByAthlete.get(row.athleteId) ?? null,
      })),
      dataset: paged.dataset,
      metrics: {
        ...built.metrics, competitions: participating.size, matches: keys.size,
        evaluatedMatches: new Set(scoped.map(mark => mark.fixtureId)).size,
        monitored: active.length, pendingSecond: second.size,
        recruitmentInterests: active.filter(m => m.interests.some(i => i.kind === 'captacao_bcg')).length,
        representationInterests: active.filter(m => m.interests.some(i => i.kind === 'agenciamento')).length,
        overdueTasks: active.flatMap(m => m.tasks).filter(t => t.status !== 'concluida' && t.deadlineAt && t.deadlineAt.getTime() < Date.now()).length,
      },
      charts: built.charts,
      coverage: built.coverage.map(row => ({
        ...row, fixtureId: actualFixtureIds.get(row.fixtureId) ?? row.fixtureId,
      })),
      highlights: {
        position: this.top(paged.dataset, (row) => row.position ?? 'Posição não informada'),
        club: this.top(paged.dataset, (row) => row.clubName ?? 'Clube não informado'),
        age: this.top(paged.dataset, (row) => row.age == null ? 'Idade não verificada' : String(row.age)),
      },
      evaluators: built.evaluators,
    };
  }
}

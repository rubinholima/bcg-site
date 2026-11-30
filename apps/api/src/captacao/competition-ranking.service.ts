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
} from '../federation/competition-ranking.logic';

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
          evaluationStatus: evaluation.status,
          assignmentStatus: assignmentStatus.get(`${fixture.id}:${evaluation.evaluatorUserId}`) ?? null,
          updatedAtMs: evaluation.updatedAt.getTime(),
          observation: evaluation.observation,
          technicalNotes: evaluation.technicalNotes,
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
      band: (input.band as RankingQuery['band']) || null,
      customMin: numberOrNull(input.customMin),
      customMax: numberOrNull(input.customMax),
      sort: (input.sort as RankingQuery['sort']) || 'average',
      page: numberOrNull(input.page) ?? 1,
      pageSize: numberOrNull(input.pageSize) ?? 25,
    };
  }
}

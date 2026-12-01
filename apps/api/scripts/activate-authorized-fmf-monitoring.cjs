/**
 * Ativa o monitoramento das 13 competições da FMF já autorizadas.
 * Não designa coordenador, não cria avaliação e não reimporta súmula.
 * Uso: node scripts/activate-authorized-fmf-monitoring.cjs [--execute]
 */
const { PrismaClient } = require('@prisma/client');
const { competitionSourceKey, decideCoordinator, withCoordinatorHistory } = require('../dist/federation/competition-platform.logic');

const TARGETS = [
  ['boston-city-fc-brasil', 'SUB 13 - 1ª DIVISÃO 2026'],
  ['boston-city-fc-brasil', 'SUB 14 - 1ª DIVISÃO 2026'],
  ['boston-city-fc-brasil', 'SUB 15 - 1ª DIVISÃO - 2026'],
  ['boston-city-fc-brasil', 'SUB 17 - 1ª DIVISÃO - 2026'],
  ['boston-city-fc-brasil', 'SUB 20 - 1ª DIVISÃO - 2026'],
  ['boston-city-fc-brasil', 'TROFÉU INCONFIDÊNCIA - SUB 15 - 2026'],
  ['boston-city-fc-brasil', 'TROFÉU INCONFIDÊNCIA - SUB 20 - 2026'],
  ['villa-nova-saf', 'SUB 13 - 2ª DIVISÃO 2026'],
  ['villa-nova-saf', 'SUB 14 - 2ª DIVISÃO 2026'],
  ['villa-nova-saf', 'SUB 15 - 2ª DIVISÃO - 2026'],
  ['villa-nova-saf', 'SUB 17 - 2ª DIVISÃO - 2026'],
  ['villa-nova-saf', 'SUB 20 - 2ª DIVISÃO - 2026'],
  ['villa-nova-saf', 'MÓDULO II - 2026'],
];

function normalize(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

async function main() {
  const execute = process.argv.includes('--execute');
  const prisma = new PrismaClient();
  const before = await counts(prisma);
  const results = [];
  try {
    for (const [slug, name] of TARGETS) {
      results.push(await activateOne(prisma, slug, name, execute));
    }
    const copinha = await prisma.externalCompetition.findUnique({
      where: { id: 'cmx3xy8vk0001p8bue95ohc9w' },
      include: { _count: { select: { clubs: true, groups: true, fixtures: true } } },
    });
    const after = await counts(prisma);
    console.log(JSON.stringify({
      execute,
      results,
      before,
      after,
      copinha: copinha ? {
        id: copinha.id,
        sourceKey: copinha.sourceKey,
        clubs: copinha._count.clubs,
        groups: copinha._count.groups,
        fixtures: copinha._count.fixtures,
        coordinatorUserId: copinha.coordinatorUserId,
        syncEnabled: copinha.syncEnabled,
      } : null,
    }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

async function counts(prisma) {
  const [competitions, fixtures, reports, evaluations, assignments] = await Promise.all([
    prisma.externalCompetition.count(),
    prisma.externalCompetitionFixture.count(),
    prisma.fmfMatchReport.count(),
    prisma.externalMatchEvaluation.count(),
    prisma.externalMatchAssignment.count(),
  ]);
  return { competitions, fixtures, reports, evaluations, assignments };
}

async function activateOne(prisma, slug, name, execute) {
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!tenant) return { name, slug, status: 'skipped', reason: 'Clube não encontrado.' };
  const reports = await prisma.fmfMatchReport.findMany({ where: { tenantId: tenant.id, season: 2026 } });
  const matched = reports.filter((report) => normalize(report.competition) === normalize(name));
  const names = [...new Set(matched.map((report) => report.competition))];
  if (names.length !== 1) {
    return { name, slug, club: tenant.name, status: 'skipped', reason: names.length ? `Identidade ambígua: ${names.join(' | ')}` : 'Nenhuma súmula encontrada.', rawReports: matched.length };
  }
  const exactName = names[0];
  const categories = [...new Set(matched.map((report) => report.category).filter(Boolean))];
  const matches = new Set(matched.map((report) => report.externalMatchId));
  const sourceKey = competitionSourceKey('internal', '2026', exactName);
  if (sourceKey === 'fpf:copinha-sil:2027') return { name, status: 'skipped', reason: 'A Copinha não entra nesta ativação.' };
  const existing = await prisma.externalCompetition.findUnique({ where: { tenantId_sourceKey: { tenantId: tenant.id, sourceKey } } });
  const decision = decideCoordinator({ provided: false, existing: existing?.coordinatorUserId ?? null });
  const summary = {
    name: exactName,
    slug,
    club: tenant.name,
    season: '2026',
    categories,
    sourceKey,
    rawReports: matched.length,
    officialMatches: matches.size,
    existingCompetitionId: existing?.id ?? null,
    coordinatorUserId: decision.next,
    monitoringScope: 'both',
    status: execute ? 'activated' : 'dry-run',
  };
  if (!execute) return summary;
  await prisma.$transaction(async (tx) => {
    const competition = await tx.externalCompetition.upsert({
      where: { tenantId_sourceKey: { tenantId: tenant.id, sourceKey } },
      create: {
        tenantId: tenant.id,
        federation: 'fmf',
        sourceKey,
        name: exactName,
        season: '2026',
        origin: 'internal',
        category: categories.length === 1 ? categories[0] : null,
        monitoringScope: 'both',
        coordinatorUserId: null,
        methodologyNote: 'Monitoramento ligado a jogos já importados da FMF. Notas operacionais não são copiadas.',
        provenance: withCoordinatorHistory({ activation: 'prompt-093', categories }, null),
        syncEnabled: false,
      },
      update: {
        origin: 'internal',
        monitoringScope: 'both',
        syncEnabled: false,
      },
    });
    for (const report of matched) {
      await tx.externalCompetitionFixture.upsert({
        where: { competitionId_sourceKey: { competitionId: competition.id, sourceKey: `fmf-report:${report.externalMatchId}` } },
        create: {
          competitionId: competition.id,
          sourceKey: `fmf-report:${report.externalMatchId}`,
          fmfMatchReportId: report.id,
          phase: report.phase ?? 'group',
          dateLabel: report.matchDate.toISOString().slice(0, 10),
          timeLabel: report.kickoffTime,
          homeLabel: report.homeTeam,
          awayLabel: report.awayTeam,
          homeScore: report.homeScore,
          awayScore: report.awayScore,
          status: report.homeScore == null ? 'scheduled' : 'finished',
          sourceUrl: report.sourceUrl,
        },
        update: { fmfMatchReportId: report.id, homeScore: report.homeScore, awayScore: report.awayScore },
      });
    }
    summary.competitionId = competition.id;
  });
  return summary;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}

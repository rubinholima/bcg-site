/**
 * Arquiva rascunhos nativos vazios de contrato de atleta.
 * Não apaga o contrato nem o histórico de auditoria.
 *
 * Uso, a partir de apps/api, com o ambiente já carregado:
 *   node scripts/archive-empty-athlete-contract-drafts.cjs --tenant boston-city-fc-brasil
 *   node scripts/archive-empty-athlete-contract-drafts.cjs --tenant boston-city-fc-brasil --ids id1,id2 --execute
 *   node scripts/archive-empty-athlete-contract-drafts.cjs --tenant boston-city-fc-brasil --ids id1,id2 --recover --execute
 *
 * Sem --execute o script só lista. Sem --ids o modo de gravação recusa.
 */
const { PrismaClient } = require('@prisma/client');

const EMPTY_WHERE = `
  c.status = $2
  AND c."contractTypeId" IS NULL
  AND c."startDate" IS NULL
  AND c."endDate" IS NULL
  AND c."isLegacyImport" = false
  AND COALESCE(c."createdSource", 'native') = 'native'
  AND c."legalDocumentId" IS NULL
  AND COALESCE(c.notes, '') = ''
  AND NOT EXISTS (SELECT 1 FROM "AthleteContractAttachment" a WHERE a."contractId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "AthleteContractParty" p WHERE p."contractId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "AthleteContractParticipation" p3 WHERE p3."contractId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "AthleteContractFinanceLink" f WHERE f."contractId" = c.id)
  AND NOT EXISTS (
    SELECT 1 FROM "AthleteContractSignature" s
    WHERE s."contractId" = c.id
      AND (
        s."completedAt" IS NOT NULL
        OR s."manualDocumentKey" IS NOT NULL
        OR s."overallStatus" NOT IN ('PENDING', 'NOT_REQUIRED')
      )
  )
`;

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function has(name) {
  return process.argv.includes(name);
}

async function main() {
  const tenantSlug = arg('--tenant');
  const execute = has('--execute');
  const recover = has('--recover');
  const ids = (arg('--ids') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (!tenantSlug) {
    throw new Error('Informe --tenant com o slug do clube.');
  }
  if ((execute || recover) && ids.length === 0) {
    throw new Error('Informe --ids com a lista exata conferida no ensaio.');
  }

  const prisma = new PrismaClient();
  try {
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug }, select: { id: true, slug: true } });
    if (!tenant) throw new Error('Clube não encontrado.');

    const status = recover ? 'ARCHIVED' : 'DRAFT';
    const rows = await prisma.$queryRawUnsafe(
      `SELECT c.id, c."createdAt"::date::text AS created
       FROM "AthleteContract" c
       WHERE c."tenantId" = $1 AND ${EMPTY_WHERE}
       ORDER BY c."createdAt", c.id`,
      tenant.id,
      status,
    );
    const found = rows.map((row) => row.id);
    console.log(JSON.stringify({
      mode: execute ? (recover ? 'recover' : 'archive') : 'dry-run',
      tenant: tenant.slug,
      matches: found.length,
      ids: found,
    }));

    if (!execute) return;

    const missing = ids.filter((id) => !found.includes(id));
    const extra = found.filter((id) => !ids.includes(id));
    if (missing.length || extra.length || found.length !== ids.length) {
      throw new Error('A lista informada não confere com o ensaio. Nada foi gravado.');
    }

    await prisma.$transaction(async (tx) => {
      for (const id of ids) {
        const still = await tx.$queryRawUnsafe(
          `SELECT c.id FROM "AthleteContract" c WHERE c.id = $3 AND c."tenantId" = $1 AND ${EMPTY_WHERE} FOR UPDATE`,
          tenant.id,
          status,
          id,
        );
        if (!still.length) throw new Error('Um registro mudou antes da gravação. Operação cancelada.');
        const next = recover ? 'DRAFT' : 'ARCHIVED';
        await tx.athleteContract.update({ where: { id }, data: { status: next } });
        await tx.athleteContractAuditLog.create({
          data: {
            contractId: id,
            changeType: recover ? 'restore_empty_draft' : 'archive_empty_draft',
            after: {
              previousStatus: status,
              nextStatus: next,
              tenantSlug: tenant.slug,
              reason: 'rascunho nativo vazio sem tipo, vigência, parte ou documento',
            },
          },
        });
      }
    });
    console.log(JSON.stringify({ ok: true, changed: ids.length }));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

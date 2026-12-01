/**
 * Regulariza somente requisições históricas de Futebol que estão em
 * aguardando_financeiro sem aprovação, cotação, pedido, recebimento ou
 * lançamento financeiro. O destino é a fila real de aprovação do gerente.
 * Não cria aprovação, não altera valores e não envia e-mail.
 *
 * Uso, a partir de apps/api, com o ambiente já carregado:
 *   node scripts/repair-football-manager-queue.cjs --tenant boston-city-fc-brasil --ids id1,id2
 *   node scripts/repair-football-manager-queue.cjs --tenant boston-city-fc-brasil --ids id1,id2 --execute
 */
const { PrismaClient } = require('@prisma/client');

const REASON =
  'Regularização administrativa de requisição histórica do Futebol para cumprimento da aprovação gerencial obrigatória, sem aprovação retroativa.';

function norm(value) {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function assessFootballManagerRepair(row) {
  if (!row) return { action: 'skip', reason: 'requisicao-ausente' };
  if (row.tenantSlug !== 'boston-city-fc-brasil') return { action: 'skip', reason: 'clube-diferente' };
  if (!norm(row.departmentName).includes('FUTEBOL')) return { action: 'skip', reason: 'departamento-diferente' };
  if (row.managerApproved) return { action: 'skip', reason: 'ja-existe-aprovacao-do-gerente' };
  if (row.quotes > 0 || row.invites > 0 || row.orders > 0 || row.receipt || row.financeEntries > 0) {
    return { action: 'skip', reason: 'atividade-operacional-posterior' };
  }
  if (row.status === 'aguardando_gerente') return { action: 'already', reason: 'ja-esta-na-fila-do-gerente' };
  if (row.status !== 'aguardando_financeiro') return { action: 'skip', reason: 'status-nao-autorizado' };
  return { action: 'repair', reason: 'elegivel' };
}

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function loadRow(prisma, tenantId, id) {
  const row = await prisma.purchaseRequisition.findUnique({
    where: { id },
    select: {
      id: true,
      tenantId: true,
      status: true,
      departmentName: true,
      requestedByUserId: true,
      requestedByName: true,
      requestedAt: true,
      createdAt: true,
      totalEstimated: true,
      approvedTotal: true,
      items: true,
      approvals: { select: { role: true, decision: true } },
      _count: { select: { quotes: true, quoteInvites: true, purchaseOrders: true } },
      receipt: { select: { id: true } },
    },
  });
  if (!row || row.tenantId !== tenantId) return null;
  const financeEntries = await prisma.financeiroLancamento.count({
    where: { OR: [{ sourceId: id }, { sourceId: row.id }] },
  });
  return {
    id: row.id,
    tenantSlug: 'boston-city-fc-brasil',
    status: row.status,
    departmentName: row.departmentName,
    managerApproved: row.approvals.some((item) => item.role === 'gerente' && item.decision === 'approved'),
    quotes: row._count.quotes,
    invites: row._count.quoteInvites,
    orders: row._count.purchaseOrders,
    receipt: Boolean(row.receipt),
    financeEntries,
    snapshot: {
      requestedByUserId: row.requestedByUserId,
      requestedByName: row.requestedByName,
      requestedAt: row.requestedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      totalEstimated: row.totalEstimated,
      approvedTotal: row.approvedTotal,
      items: JSON.stringify(row.items),
    },
  };
}

async function main() {
  const tenantSlug = arg('--tenant');
  const execute = process.argv.includes('--execute');
  const ids = (arg('--ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  if (tenantSlug !== 'boston-city-fc-brasil') throw new Error('Informe --tenant boston-city-fc-brasil.');
  if (!ids.length) throw new Error('Informe --ids com as requisições autorizadas.');

  const prisma = new PrismaClient();
  const results = [];
  try {
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug }, select: { id: true } });
    if (!tenant) throw new Error('Clube não encontrado.');
    const managers = await prisma.user.findMany({
      where: { blocked: false, role: { in: ['gerente', 'gestor'] }, userTenants: { some: { tenantId: tenant.id } } },
      select: { id: true, name: true, role: true },
    });
    const odair = managers.find((user) => norm(user.name) === 'ODAIR BATISTELA JUNIOR' && user.role === 'gerente');
    if (!odair) throw new Error('O gerente responsável do Boston não está disponível. Nada foi gravado.');

    for (const id of ids) {
      const before = await loadRow(prisma, tenant.id, id);
      const decision = assessFootballManagerRepair(before);
      if (!execute || decision.action !== 'repair') {
        results.push({ id, mode: execute ? 'execute' : 'dry-run', ...decision, status: before?.status ?? null });
        continue;
      }
      const changed = await prisma.$transaction(async (tx) => {
        const current = await tx.purchaseRequisition.findUnique({
          where: { id },
          select: {
            id: true, tenantId: true, status: true, departmentName: true,
            approvals: { select: { role: true, decision: true } },
            _count: { select: { quotes: true, quoteInvites: true, purchaseOrders: true } },
            receipt: { select: { id: true } },
          },
        });
        const financeEntries = await tx.financeiroLancamento.count({ where: { sourceId: id } });
        const fresh = assessFootballManagerRepair(current && current.tenantId === tenant.id ? {
          tenantSlug,
          departmentName: current.departmentName,
          status: current.status,
          managerApproved: current.approvals.some((item) => item.role === 'gerente' && item.decision === 'approved'),
          quotes: current._count.quotes,
          invites: current._count.quoteInvites,
          orders: current._count.purchaseOrders,
          receipt: Boolean(current.receipt),
          financeEntries,
        } : null);
        if (fresh.action !== 'repair') return fresh;
        await tx.purchaseRequisition.update({ where: { id }, data: { status: 'aguardando_gerente' } });
        await tx.procurementAuditLog.create({
          data: {
            tenantId: tenant.id,
            entityType: 'purchase_requisition',
            entityId: id,
            action: 'return_to_manager_queue',
            actorName: 'PROMPT 092',
            metadata: {
              previousStatus: 'aguardando_financeiro',
              nextStatus: 'aguardando_gerente',
              managerUserId: odair.id,
              approvalCreated: false,
              reason: REASON,
            },
          },
        });
        return { action: 'repaired', reason: 'fila-do-gerente' };
      });
      const after = await loadRow(prisma, tenant.id, id);
      const preserved = Boolean(before && after)
        && before.snapshot.requestedByUserId === after.snapshot.requestedByUserId
        && before.snapshot.requestedByName === after.snapshot.requestedByName
        && before.snapshot.requestedAt === after.snapshot.requestedAt
        && before.snapshot.createdAt === after.snapshot.createdAt
        && before.snapshot.totalEstimated === after.snapshot.totalEstimated
        && before.snapshot.approvedTotal === after.snapshot.approvedTotal
        && before.snapshot.items === after.snapshot.items;
      results.push({
        id,
        mode: 'execute',
        ...changed,
        status: after?.status ?? null,
        preserved,
        managerApprovalCount: after?.managerApproved ? 1 : 0,
      });
    }
    console.log(JSON.stringify({ tenant: tenantSlug, manager: { id: odair.id, name: odair.name }, results }));
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = { assessFootballManagerRepair, REASON };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

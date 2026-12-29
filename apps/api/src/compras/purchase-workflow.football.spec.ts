import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PurchaseWorkflowService } from './purchase-workflow.service';
import { WorkflowNotifyService } from './workflow-notify.service';

function requisition(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    tenantId: 't1',
    status: 'rascunho',
    departmentName: 'FUTEBOL',
    requestedByUserId: 'requester',
    requestedByName: 'ANA',
    requestType: 'compra',
    justification: 'Treino',
    tenant: { id: 't1', name: 'Boston', slug: 'boston' },
    approvals: [],
    quotes: [],
    quoteInvites: [],
    selectedQuote: null,
    selectedQuoteId: null,
    purchaseOrders: [],
    receipt: null,
    items: [
      { description: 'BOLA', quantity: 2 },
      { description: 'CONE', quantity: 10 },
    ],
    totalEstimated: 150,
    approvedTotal: null,
    isPatrimonial: false,
    ...overrides,
  };
}

describe('PurchaseWorkflowService football flow', () => {
  const notify = {
    notifyNewRequisition: jest.fn().mockResolvedValue(undefined),
    notifyPendingFinanceiro: jest.fn().mockResolvedValue(undefined),
    notifyPendingGerente: jest.fn().mockResolvedValue(undefined),
    expirePurchaseNotices: jest.fn().mockResolvedValue(undefined),
    notifyPurchaseUserOnce: jest.fn().mockResolvedValue(undefined),
    purchaseMarker: (id: string) => `Requisicao ${id}`,
  };
  const prisma = {
    purchaseRequisition: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    purchaseApproval: { create: jest.fn().mockResolvedValue({ id: 'a1' }) },
    supplier: { findFirst: jest.fn().mockResolvedValue({ id: 's1', tenantId: 't1' }) },
    purchaseOrder: { create: jest.fn().mockResolvedValue({ id: 'o1' }) },
    procurementAuditLog: { create: jest.fn().mockResolvedValue({ id: 'audit1' }) },
    $transaction: jest.fn((execute: (tx: unknown) => unknown) => execute(prisma)),
    purchaseQuote: { create: jest.fn(), update: jest.fn() },
    purchaseSetting: { findUnique: jest.fn() },
    user: { findUnique: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    userTenant: { findFirst: jest.fn() },
    financeiroLancamento: { create: jest.fn() },
  };
  const service = new PurchaseWorkflowService(
    prisma as never,
    {} as never,
    {} as never,
    notify as never,
    { log: jest.fn() } as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ id: 'gerente', role: 'gerente' });
    prisma.userTenant.findFirst.mockResolvedValue({ userId: 'gerente', tenantId: 't1' });
    prisma.user.findMany.mockResolvedValue([{ id: 'gerente', name: 'GERENTE', role: 'gerente' }]);
    prisma.purchaseSetting.findUnique.mockResolvedValue({
      purchaseExecutorUserId: null,
      minQuotes: 1,
      maxQuotes: 4,
      approvalThresholdBrl: 5000,
    });
    prisma.purchaseRequisition.update.mockImplementation(async ({ data }: { data: { status: string } }) =>
      requisition(data),
    );
  });

  it('envia futebol para o gerente e não para o Compras', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(requisition());
    const result = await service.submitRequisition('r1', 'requester');
    expect(prisma.purchaseRequisition.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'aguardando_gerente' } }),
    );
    expect(notify.notifyNewRequisition).not.toHaveBeenCalled();
    expect(notify.notifyPurchaseUserOnce).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Nova requisição de compra', userId: 'gerente' }),
    );
    expect(result.status).toBe('aguardando_gerente');
  });

  it('mantém a requisição pendente quando não há gerente configurado', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(requisition());
    prisma.user.findMany.mockResolvedValue([]);
    const result = await service.submitRequisition('r1', 'requester');
    expect(result.status).toBe('aguardando_gerente');
    expect(result).toEqual(expect.objectContaining({ configurationIssue: expect.any(String) }));
    expect(notify.notifyNewRequisition).not.toHaveBeenCalled();
    expect(notify.notifyPurchaseUserOnce).not.toHaveBeenCalled();
  });

  it('preserva o envio direto dos outros departamentos', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(requisition({ departmentName: 'TI' }));
    await service.submitRequisition('r1', 'requester');
    expect(prisma.purchaseRequisition.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'enviada' } }),
    );
    expect(notify.notifyNewRequisition).toHaveBeenCalled();
  });

  it('impede cotação, status e ordem sem aprovação do gerente', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(requisition({ status: 'enviada' }));
    await expect(service.startQuotation('r1', 'compras')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.setStatusByCompras('r1', 'aprovada', { userId: 'compras', name: 'COMPRAS' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.createOrder('r1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.financeiroLancamento.create).not.toHaveBeenCalled();
  });

  it('rejeita gerente de outro clube e quem não é gerente', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({ status: 'aguardando_gerente' }),
    );
    prisma.userTenant.findFirst.mockResolvedValue(null);
    await expect(
      service.approve('r1', 'gerente', { userId: 'gerente', name: 'GERENTE' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    prisma.user.findUnique.mockResolvedValue({ id: 'admin', role: 'company_admin' });
    prisma.userTenant.findFirst.mockResolvedValue({ userId: 'admin', tenantId: 't1' });
    await expect(
      service.approve('r1', 'gerente', { userId: 'admin', name: 'ADMIN' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('aprovação do gerente entrega ao Compras e não ao Financeiro', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({ status: 'aguardando_gerente' }),
    );
    prisma.user.findMany.mockResolvedValue([{ id: 'buyer', name: 'COMPRAS', role: 'compras' }]);
    const result = await service.approve('r1', 'gerente', { userId: 'gerente', name: 'GERENTE' });
    expect(result.status).toBe('enviada');
    expect(notify.notifyPendingFinanceiro).not.toHaveBeenCalled();
    expect(prisma.purchaseApproval.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ role: 'gerente', decision: 'approved' }) }),
    );
    expect(notify.notifyPurchaseUserOnce).toHaveBeenCalled();
  });

  it('rejeição e pedido de informação exigem texto', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({ status: 'aguardando_gerente' }),
    );
    await expect(
      service.reject('r1', 'gerente', { userId: 'gerente', name: 'GERENTE' }, '  '),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.requestMoreInfo('r1', { userId: 'gerente', name: 'GERENTE' }, ''),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('registra pedido de informação sem mandar ao Compras', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({ status: 'aguardando_gerente' }),
    );
    const result = await service.requestMoreInfo(
      'r1',
      { userId: 'gerente', name: 'GERENTE' },
      'Falta o tamanho',
    );
    expect(result.status).toBe('aguardando_informacao');
    expect(notify.notifyNewRequisition).not.toHaveBeenCalled();
  });

  it('prepara a efetivação sem lançar despesa e sem executor inventado', async () => {
    const quote = { id: 'q1', requisitionId: 'r1', isWinner: true, totalAmount: 80, supplierId: 's1', items: [], supplierName: 'LOJA' };
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({
        status: 'em_cotacao',
        selectedQuoteId: 'q1',
        selectedQuote: quote,
        approvals: [{ role: 'gerente', decision: 'approved' }],
      }),
    );
    const result = await service.sendToExecution('r1', { userId: 'buyer', name: 'COMPRAS' });
    expect(result.status).toBe('aguardando_efetivacao');
    expect(result).toEqual(expect.objectContaining({ configurationIssue: expect.any(String) }));
    expect(notify.notifyPurchaseUserOnce).not.toHaveBeenCalled();
    expect(prisma.financeiroLancamento.create).not.toHaveBeenCalled();
    expect(prisma.purchaseQuote.update).not.toHaveBeenCalled();
  });

  it('confirma a compra uma vez e preserva o valor estimado', async () => {
    const quote = { id: 'q1', requisitionId: 'r1', isWinner: true, totalAmount: 80, supplierId: 's1', items: [{ description: 'BOLA' }] };
    prisma.purchaseSetting.findUnique.mockResolvedValue({ purchaseExecutorUserId: 'executor' });
    prisma.user.findFirst.mockResolvedValue({
      id: 'executor',
      role: 'ceo',
      userTenants: [{ tenantId: 't1' }],
    });
    prisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      role: where.id === 'executor' ? 'ceo' : 'compras',
    }));
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({
        status: 'aguardando_efetivacao',
        selectedQuoteId: 'q1',
        selectedQuote: quote,
        approvals: [
          { role: 'gerente', decision: 'approved', decidedAt: new Date(1) },
          { role: 'compras', decision: 'prepared', decidedAt: new Date(2) },
        ],
      }),
    );
    await expect(
      service.confirmPurchase('r1', { userId: 'buyer', name: 'COMPRAS' }, { actualAmount: 90 }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const confirmed = await service.confirmPurchase(
      'r1',
      { userId: 'executor', name: 'EXECUTOR' },
      { actualAmount: 90, marketplace: 'Mercado Livre', orderReference: 'ML-1' },
    );
    expect(confirmed.status).toBe('em_compra');
    expect(prisma.purchaseOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ totalAmount: 90 }) }),
    );
    expect(prisma.procurementAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityId: 'a1', metadata: expect.objectContaining({ actualAmount: 90 }) }),
    });
    expect(prisma.purchaseQuote.update).not.toHaveBeenCalled();
    expect(prisma.financeiroLancamento.create).not.toHaveBeenCalled();

    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({
        status: 'aguardando_efetivacao',
        selectedQuoteId: 'q1',
        selectedQuote: quote,
        approvals: [
          { role: 'gerente', decision: 'approved' },
          { role: 'efetivacao', decision: 'purchased' },
        ],
      }),
    );
    await expect(
      service.confirmPurchase('r1', { userId: 'executor', name: 'EXECUTOR' }, { actualAmount: 90 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('esconde do Compras a requisição de futebol ainda sem gerente', async () => {
    prisma.purchaseRequisition.findMany.mockResolvedValue([
      requisition({ status: 'enviada', approvals: [] }),
      requisition({ id: 'r2', departmentName: 'TI', status: 'enviada' }),
    ]);
    const rows = await service.findAll({ procurementInbox: true });
    expect(rows.map((row) => row.id)).toEqual(['r2']);
  });

  it('o fluxo financeiro dos outros departamentos permanece', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue(
      requisition({ departmentName: 'ADMINISTRATIVO', status: 'aguardando_gerente' }),
    );
    const result = await service.approve('r1', 'gerente', { userId: 'gerente', name: 'GERENTE' });
    expect(result.status).toBe('aguardando_financeiro');
    expect(notify.notifyPendingFinanceiro).toHaveBeenCalled();
  });
});

describe('WorkflowNotifyService idempotência', () => {
  it('não cria aviso repetido para a mesma requisição', async () => {
    const prisma = {
      platformAnnouncement: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing' }),
        create: jest.fn(),
      },
    };
    const service = new WorkflowNotifyService({} as never, prisma as never);
    const result = await service.notifyPurchaseUserOnce({
      userId: 'gerente',
      title: 'Nova requisição de compra',
      message: 'Uma nova requisição do Futebol aguarda sua aprovação.\nRequisicao r1',
      createdByUserId: 'requester',
    });
    expect(result).toEqual({ id: 'existing' });
    expect(prisma.platformAnnouncement.create).not.toHaveBeenCalled();
  });
});

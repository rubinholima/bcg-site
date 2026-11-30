import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PurchaseQuoteInviteService } from './purchase-quote-invite.service';
import { WorkflowNotifyService } from './workflow-notify.service';

describe('PurchaseQuoteInviteService routing', () => {
  const prisma = {
    purchaseRequisition: { findUnique: jest.fn() },
    purchaseSetting: { findUnique: jest.fn() },
    supplier: { findUnique: jest.fn() },
    purchaseQuoteInvite: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    tenant: { findUnique: jest.fn() },
  };
  const notify = {
    notifySupplierQuoteInvite: jest.fn().mockResolvedValue({ emailSent: true }),
  } as unknown as WorkflowNotifyService;

  let service: PurchaseQuoteInviteService;

  const quotation = {
    id: 'req-1',
    tenantId: 'club-a',
    departmentName: 'ADMINISTRATIVO',
    status: 'em_cotacao',
    approvals: [],
    quotes: [],
    items: [{ description: 'Bola', quantity: 2, unit: 'un' }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PurchaseQuoteInviteService(prisma as never, notify);
    prisma.purchaseRequisition.findUnique.mockResolvedValue(quotation);
  });

  it('não convida fornecedor inativo e não envia e-mail', async () => {
    prisma.supplier.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 'club-a',
      status: 'inactive',
      name: 'INATIVO',
      email: 'compras@fornecedor.test',
    });
    await expect(service.createInvites('req-1', { supplierIds: ['s1'] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.purchaseQuoteInvite.create).not.toHaveBeenCalled();
    expect(notify.notifySupplierQuoteInvite).not.toHaveBeenCalled();
  });

  it('não convida fornecedor de outro clube', async () => {
    prisma.supplier.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 'club-b',
      status: 'active',
      name: 'OUTRO',
      email: 'compras@fornecedor.test',
    });
    await expect(service.createInvites('req-1', { supplierIds: ['s1'] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(notify.notifySupplierQuoteInvite).not.toHaveBeenCalled();
  });

  it('reaproveita convite pendente sem reenviar e-mail nem trocar o link', async () => {
    prisma.supplier.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 'club-a',
      status: 'active',
      name: 'ATIVO',
      email: 'compras@fornecedor.test',
    });
    prisma.purchaseQuoteInvite.findFirst.mockResolvedValue({
      id: 'inv-1',
      token: 'token-original',
      supplierId: 's1',
      supplierName: 'ATIVO',
      status: 'pending',
    });
    const result = await service.createInvites('req-1', { supplierIds: ['s1'], sendEmail: true });
    expect(result.invites[0]?.token).toBe('token-original');
    expect(prisma.purchaseQuoteInvite.create).not.toHaveBeenCalled();
    expect(prisma.purchaseQuoteInvite.update).not.toHaveBeenCalled();
    expect(notify.notifySupplierQuoteInvite).not.toHaveBeenCalled();
  });

  it('não reenvia convite expirado e preserva o token', async () => {
    prisma.purchaseQuoteInvite.findFirst.mockResolvedValue({
      id: 'inv-1',
      status: 'pending',
      token: 'token-original',
      expiresAt: new Date(Date.now() - 1000),
    });
    await expect(service.resendInviteEmail('req-1', 'inv-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.purchaseQuoteInvite.update).not.toHaveBeenCalled();
    expect(notify.notifySupplierQuoteInvite).not.toHaveBeenCalled();
  });

  it('envia o convite novo uma vez e conserva o token gerado', async () => {
    prisma.supplier.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 'club-a',
      status: 'active',
      name: 'ATIVO',
      email: 'compras@fornecedor.test',
    });
    prisma.purchaseQuoteInvite.findFirst.mockResolvedValue(null);
    prisma.purchaseQuoteInvite.create.mockResolvedValue({
      id: 'inv-1',
      token: 'token-novo',
      supplierId: 's1',
      supplierName: 'ATIVO',
      status: 'pending',
    });
    prisma.purchaseQuoteInvite.findUnique.mockResolvedValue({
      id: 'inv-1',
      token: 'token-novo',
      supplierName: 'ATIVO',
      supplierEmail: 'compras@fornecedor.test',
      expiresAt: null,
      tenant: { name: 'Clube' },
      requisition: { departmentName: 'ADMINISTRATIVO' },
      supplier: { email: 'compras@fornecedor.test' },
    });
    const result = await service.createInvites('req-1', { supplierIds: ['s1'], sendEmail: true });
    expect(result.invites[0]?.token).toBe('token-novo');
    expect(notify.notifySupplierQuoteInvite).toHaveBeenCalledTimes(1);
    expect(prisma.purchaseQuoteInvite.update).not.toHaveBeenCalled();
  });

  it('mantém a aprovação obrigatória do gerente antes do convite de futebol', async () => {
    prisma.purchaseRequisition.findUnique.mockResolvedValue({
      ...quotation,
      departmentName: 'FUTEBOL',
      approvals: [],
    });
    await expect(service.createInvites('req-1', { supplierIds: ['s1'] })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.supplier.findUnique).not.toHaveBeenCalled();
    expect(notify.notifySupplierQuoteInvite).not.toHaveBeenCalled();
  });
});

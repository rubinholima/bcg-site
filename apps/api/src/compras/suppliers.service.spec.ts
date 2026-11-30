import { SuppliersService } from './suppliers.service';
import { ProcurementAuditService } from './procurement-audit.service';

describe('SuppliersService', () => {
  const prisma = {
    supplier: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    tenant: { findUnique: jest.fn() },
    purchaseQuote: { findMany: jest.fn() },
    purchaseOrder: { findMany: jest.fn() },
    supplierDocument: { create: jest.fn(), findFirst: jest.fn(), delete: jest.fn() },
  };
  const audit = {
    log: jest.fn(),
    listForEntity: jest.fn().mockResolvedValue([]),
  } as unknown as ProcurementAuditService;

  let service: SuppliersService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new SuppliersService(prisma as never, audit);
  });

  it('filtra por tenant quando informado', async () => {
    prisma.supplier.findMany.mockResolvedValue([]);
    await service.findAll('tenant-a', undefined, ['tenant-a'], { status: 'active' });
    expect(prisma.supplier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant-a', status: 'active' }),
      }),
    );
  });

  it('inativa em vez de apagar quando há referências', async () => {
    prisma.supplier.findUnique.mockResolvedValue({
      id: 's1',
      tenantId: 't1',
      _count: { quotes: 1, purchaseOrders: 0 },
    });
    prisma.supplier.update.mockResolvedValue({ id: 's1', status: 'inactive' });
    const res = await service.remove('s1');
    expect(prisma.supplier.delete).not.toHaveBeenCalled();
    expect(res).toEqual(expect.objectContaining({ soft: true }));
  });

  it('pagina a busca sem limitar o catálogo à primeira página e sem exigir cotação anterior', async () => {
    prisma.supplier.findMany.mockResolvedValue([{ id: 's2', name: 'NOVO' }]);
    prisma.supplier.count.mockResolvedValue(41);
    const page = await service.findPage('tenant-a', '12.345.678/0001-90', ['tenant-a'], undefined, 2, 20);
    expect(page).toEqual(expect.objectContaining({ total: 41, page: 2, pageSize: 20 }));
    expect(prisma.supplier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 20,
        where: expect.objectContaining({
          tenantId: 'tenant-a',
          OR: expect.arrayContaining([
            expect.objectContaining({ name: expect.any(Object) }),
            expect.objectContaining({ tradeName: expect.any(Object) }),
            expect.objectContaining({ document: expect.any(Object) }),
            expect.objectContaining({ email: expect.any(Object) }),
          ]),
        }),
      }),
    );
    const where = prisma.supplier.findMany.mock.calls[0][0].where;
    expect(where.quotes).toBeUndefined();
  });

  it('não cria fornecedor duplicado pelo documento do mesmo clube', async () => {
    prisma.tenant.findUnique.mockResolvedValue({ id: 'tenant-a' });
    prisma.supplier.findMany.mockResolvedValue([{ document: '12.345.678/0001-90' }]);
    await expect(
      service.create({ tenantId: 'tenant-a', name: 'Outro', document: '12345678000190' }),
    ).rejects.toThrow(/documento/);
    expect(prisma.supplier.create).not.toHaveBeenCalled();
  });
});

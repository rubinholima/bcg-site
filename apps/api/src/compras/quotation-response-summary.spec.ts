import { shouldResetQuotationForm, toggleQuotationDialogMode } from '../../../web/src/lib/quotation-dialog-mode';
import { summarizeQuotationResponses } from '../../../web/src/lib/quotation-response-summary';

describe('cotação — modal e acompanhamento', () => {
  it('maximiza e restaura sem reiniciar o formulário', () => {
    expect(toggleQuotationDialogMode('normal')).toBe('maximized');
    expect(toggleQuotationDialogMode('maximized')).toBe('normal');
    expect(shouldResetQuotationForm(false, true)).toBe(true);
    expect(shouldResetQuotationForm(true, true)).toBe(false);
  });

  it('conta fornecedores únicos e tira quem respondeu da lista pendente', () => {
    const now = new Date('2026-11-30T15:00:00Z');
    const before = summarizeQuotationResponses({
      now,
      invites: [
        {
          supplierId: 's1',
          supplierName: 'Alpha',
          supplierEmail: 'alpha@fornecedor.test',
          status: 'pending',
          createdAt: '2026-11-28T15:00:00Z',
          expiresAt: '2026-12-05T15:00:00Z',
        },
        {
          supplierId: 's2',
          supplierName: 'Beta',
          supplierEmail: null,
          status: 'pending',
          createdAt: '2026-11-28T15:00:00Z',
          expiresAt: '2026-11-29T15:00:00Z',
        },
        {
          supplierId: 's3',
          supplierName: 'Gamma',
          status: 'cancelled',
          createdAt: '2026-11-28T15:00:00Z',
        },
      ],
      quotes: [],
    });
    expect(before.invited).toBe(2);
    expect(before.responded).toBe(0);
    expect(before.awaiting).toBe(2);
    expect(before.cancelled).toBe(1);
    expect(before.expired).toBe(1);
    expect(before.progressLabel).toBe('0/2');
    expect(before.awaitingSuppliers.find((row) => row.supplierName === 'Beta')?.emailConfigured).toBe(false);

    const after = summarizeQuotationResponses({
      now,
      invites: [
        {
          supplierId: 's1',
          supplierName: 'Alpha',
          supplierEmail: 'alpha@fornecedor.test',
          status: 'submitted',
          createdAt: '2026-11-28T15:00:00Z',
          submittedAt: '2026-11-29T12:00:00Z',
        },
        {
          supplierId: 's2',
          supplierName: 'Beta',
          status: 'pending',
          createdAt: '2026-11-28T15:00:00Z',
        },
      ],
      quotes: [
        { supplierId: 's1', supplierName: 'Alpha', totalAmount: 10, createdAt: '2026-11-29T12:00:00Z' },
        { supplierId: 's1', supplierName: 'Alpha', totalAmount: 12, createdAt: '2026-11-29T13:00:00Z' },
      ],
    });
    expect(after.responded).toBe(1);
    expect(after.awaiting).toBe(1);
    expect(after.awaitingSuppliers.map((row) => row.supplierName)).toEqual(['Beta']);
    expect(after.respondedSuppliers[0]?.proposals).toBe(2);
    expect(after.progressLabel).toBe('1/2');
    expect(JSON.stringify(after)).not.toMatch(/omie|saldo|folha|banco/i);
  });
});

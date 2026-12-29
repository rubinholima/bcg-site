export const COMPRAS_REPORT_SCOPES = [
  { value: 'geral', label: 'Geral — movimentos, requisições e compras' },
  { value: 'entradas', label: 'Entradas de estoque' },
  { value: 'saidas', label: 'Saídas de estoque' },
  { value: 'entradas_categoria', label: 'Entradas por categoria de produto' },
  { value: 'saidas_categoria', label: 'Saídas por categoria de produto' },
  { value: 'saidas_departamento', label: 'Saídas por departamento' },
  { value: 'cozinha', label: 'Saídas / itens — cozinha' },
  { value: 'requisicoes', label: 'Requisições de compra' },
  { value: 'compras', label: 'Pedidos de compra' },
] as const;

export type ComprasReportScope = (typeof COMPRAS_REPORT_SCOPES)[number]['value'];

export type ComprasEstoqueReport = {
  tenant: { id: string; name: string; slug: string };
  scope: ComprasReportScope;
  period: { from: string | null; to: string | null };
  filters: { departmentName: string | null; inventoryKind: string | null };
  summary: {
    movementCount: number;
    entriesCount: number;
    exitsCount: number;
    requisitionCount: number;
    orderCount: number;
    totalEntryQty: number;
    totalExitQty: number;
  };
  movements: Array<{
    id: string;
    date: string;
    direction: string;
    type: string;
    typeLabel: string;
    productName: string;
    sku: string | null;
    unit: string | null;
    inventoryKind: string | null;
    inventoryKindLabel: string;
    quantity: number;
    unitPrice: number | null;
    totalValue: number | null;
    departmentName: string | null;
    referenceLabel: string | null;
    notes: string | null;
  }>;
  requisitions: Array<{
    id: string;
    date: string;
    departmentName: string | null;
    requestedByName: string | null;
    status: string;
    statusLabel: string;
    requestType: string | null;
    totalEstimated: number | null;
    approvedTotal: number | null;
    itemsSummary: string;
    justification: string | null;
  }>;
  orders: Array<{
    id: string;
    date: string;
    orderNumber: string | null;
    status: string;
    statusLabel: string;
    supplierName: string;
    totalAmount: number | null;
    itemsSummary: string;
    requisitionDepartment: string | null;
  }>;
};

export function scopeLabel(scope: string): string {
  return COMPRAS_REPORT_SCOPES.find((s) => s.value === scope)?.label ?? scope;
}

export const PURCHASE_REPORT_PERIOD_MODES = [
  { value: "year", label: "Ano" },
  { value: "quarter", label: "Trimestre" },
  { value: "month", label: "Mês" },
  { value: "custom", label: "Período personalizado" },
] as const;

export type PurchaseReportPeriodMode = (typeof PURCHASE_REPORT_PERIOD_MODES)[number]["value"];

export const PROVISIONAL_PURCHASE_TOTAL = "Total provisório — conciliação pendente";
export const PURCHASE_ORIGINS: Record<string,string> = {
  direct: "Compra direta", order: "Pedido de compra", requisition: "Requisição sem pedido",
  historical: "Entrada histórica", stock: "Compra em estoque",
};

export type ConsolidatedPurchaseReport = {
  tenant: { id: string; name: string; slug: string };
  filters: {
    periodMode: PurchaseReportPeriodMode;
    year: number | null;
    quarter: number | null;
    month: number | null;
    from: string;
    to: string;
    periodLabel: string;
    departmentName: string | null;
    productId: string | null;
    productName: string | null;
    supplierId?: string;
    supplierName?: string;
    origin?: string;
    inventoryKind: string | null;
    categoryLabel: string | null;
  };
  reconciliationNotices: string[];
  hasPeriodRecords: boolean;
  unassignedEntries: number;
  manualEntries: ConsolidatedPurchaseReport["currencies"];
  pendingDirect: ConsolidatedPurchaseReport["currencies"];
  currencies: Array<{
    currency: string;
    grandTotal: number | null;
    provisional: boolean;
    departments: Array<{
      departmentName: string;
      subtotal: number | null;
      provisional: boolean;
      products: Array<{
        productId: string | null;
        productName: string;
        unit: string;
        categoryLabel: string | null;
        quantity: number | null;
        provisional: boolean;
        averageUnitPrice: number | null;
        totalAmount: number | null;
      }>;
    }>;
  }>;
};

export function consolidatedSections(report: ConsolidatedPurchaseReport) {
  return [
    ...report.currencies.map((block) => ({ label: block.provisional ? "Compras com ressalvas" : "Compras confirmadas", block })),
    ...report.pendingDirect.map((block) => ({ label: "Compras diretas pendentes de conciliação", block })),
    ...report.manualEntries.map((block) => ({ label: "Entradas históricas pendentes de classificação", block })),
  ];
}

export function consolidatedEmptyMessage(report: ConsolidatedPurchaseReport): string {
  if (report.reconciliationNotices.length) return "Há registros pendentes de conciliação. Confira os avisos.";
  if (report.unassignedEntries) {
    return `Nenhum resultado neste departamento. Entradas manuais disponíveis em “Sem departamento” (${report.unassignedEntries}).`;
  }
  return report.hasPeriodRecords
    ? "Nenhuma compra ou entrada corresponde aos filtros selecionados."
    : "Nenhuma compra ou entrada elegível no período.";
}

export function defaultReportPeriod(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 30);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { from: fmt(from), to: fmt(to) };
}

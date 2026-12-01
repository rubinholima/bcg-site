"use client";

import { FinanceReportsPanel } from "../finance-reports-panel";
import { FinanceReportCatalog } from "../finance-report-catalog";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";

export default function FinanceiroRelatoriosPage() {
  const { tenantId } = useFinanceiroTenant();
  if (!tenantId) return null;
  return (
    <div className="space-y-4">
      <FinanceReportCatalog tenantId={tenantId} />
      <FinanceReportsPanel tenantId={tenantId} />
    </div>
  );
}

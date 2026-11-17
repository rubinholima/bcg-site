"use client";

import { usePathname } from "next/navigation";
import { FinanceiroTenantShell } from "./financeiro-tenant-shell";

/** Inbox de aprovação de compras — sem submenu nem seletor do módulo Financeiro. */
const APROVACOES_COMPRAS_PATH = "/dashboard/adm/financeiro/aprovacoes";

export function FinanceiroLayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === APROVACOES_COMPRAS_PATH) {
    return <>{children}</>;
  }
  return <FinanceiroTenantShell>{children}</FinanceiroTenantShell>;
}
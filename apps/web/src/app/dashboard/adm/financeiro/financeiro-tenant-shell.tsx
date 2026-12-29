"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { Tenant } from "@/types/tenant";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

const STORAGE_TENANT_KEY = "adm_financeiro_tenant_id";

type Ctx = { tenantId: string; tenant: Tenant | null; tenants: Tenant[] };

const FinanceiroTenantContext = createContext<Ctx>({ tenantId: "", tenant: null, tenants: [] });

export function useFinanceiroTenant() {
  return useContext(FinanceiroTenantContext);
}

const PURCHASE_QUEUE = "/dashboard/adm/financeiro/central/compras";
const NAV = [
  { href: "/dashboard/adm/financeiro", label: "Visão Geral" },
  { href: "/dashboard/adm/financeiro/fluxo-caixa", label: "Fluxo de caixa" },
  { href: "/dashboard/adm/financeiro/consolidado", label: "Visão consolidada" },
  { href: "/dashboard/adm/financeiro/extratos", label: "Extratos bancários" },
  { href: "/dashboard/adm/financeiro/conciliacao-bancaria", label: "Conciliação bancária" },
  { href: "/dashboard/adm/financeiro/rh", label: "Obrigações de RH" },
  { href: "/dashboard/adm/financeiro/pagar", label: "Contas a Pagar" },
  { href: "/dashboard/adm/financeiro/receber", label: "Contas a Receber" },
  { href: "/dashboard/adm/financeiro/contas", label: "Contas Financeiras" },
  { href: "/dashboard/adm/financeiro/contas/fila", label: "Fila por conta" },
  { href: "/dashboard/adm/financeiro/central", label: "Central de trabalho" },
  { href: PURCHASE_QUEUE, label: "Compras aguardando conciliação" },
  { href: "/dashboard/adm/financeiro/centros-custo", label: "Centros de custo" },
  { href: "/dashboard/adm/financeiro/centros-custo/relatorio", label: "Relatório de centros" },
  { href: "/dashboard/adm/financeiro/recorrencias", label: "Recorrências" },
  { href: "/dashboard/adm/financeiro/transferencias", label: "Transferências" },
  { href: "/dashboard/adm/financeiro/cartoes", label: "Cartões" },
  { href: "/dashboard/adm/financeiro/delegacoes", label: "Delegações" },
  { href: "/dashboard/adm/financeiro/categorias", label: "Categorias" },
  { href: "/dashboard/adm/financeiro/fornecedores", label: "Fornecedores" },
  { href: "/dashboard/adm/financeiro/relatorios", label: "Relatórios" },
  { href: "/dashboard/adm/financeiro/importacoes", label: "Importações" },
  { href: "/dashboard/adm/financeiro/omie", label: "Integrações / Omie" },
  { href: "/dashboard/adm/financeiro/omie/reconciliacao", label: "Reconciliação Omie" },
];

export function FinanceiroTenantShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryTenantId = searchParams.get("tenantId") ?? "";
  const { canAccessModule, loading: authLoading } = useAuth();
  const finance = canAccessModule("adm_financeiro");
  const reconcile = canAccessModule("finance_inventory_reconcile");
  const allowed = pathname === PURCHASE_QUEUE ? reconcile : finance;
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantsLoading, setTenantsLoading] = useState(true);
  const [tenantId, setTenantId] = useState("");

  const loadTenants = useCallback(async () => {
    setTenantsLoading(true);
    try {
      const { data } = await api.get<Tenant[]>("/tenants");
      const list = Array.isArray(data) ? data : [];
      setTenants(list);
      if (list.length === 0) {
        setTenantId("");
        return;
      }
      const stored =
        typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_TENANT_KEY) : null;
      const fromQuery =
        queryTenantId && list.some((t) => t.id === queryTenantId) ? queryTenantId : null;
      const fallback = stored && list.some((t) => t.id === stored) ? stored : list[0].id;
      setTenantId((prev) => {
        if (fromQuery) return fromQuery;
        return prev && list.some((t) => t.id === prev) ? prev : fallback;
      });
    } catch {
      setTenants([]);
      setTenantId("");
    } finally {
      setTenantsLoading(false);
    }
  }, [queryTenantId]);

  useEffect(() => {
    if (!allowed || authLoading) return;
    void loadTenants();
  }, [allowed, authLoading, loadTenants]);

  useEffect(() => {
    if (tenantId && typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_TENANT_KEY, tenantId);
    }
  }, [tenantId]);

  useEffect(() => {
    if (!authLoading && !allowed) {
      router.replace("/403");
    }
  }, [authLoading, allowed, router]);

  const tenant = useMemo(() => tenants.find((t) => t.id === tenantId) ?? null, [tenants, tenantId]);

  if (authLoading || !allowed) {
    return (
      <h1 className="py-12 text-center text-muted-foreground">Carregando...</h1>
    );
  }

  return (
    <FinanceiroTenantContext.Provider value={{ tenantId, tenant, tenants }}>
      <div className="space-y-4">
        <nav className="flex gap-1 overflow-x-auto pb-1">
          {NAV.filter((item) => item.href === PURCHASE_QUEUE ? reconcile : finance).map((item) => {
            const active =
              (item.href === "/dashboard/adm/financeiro" || item.href === "/dashboard/adm/financeiro/central")
                ? pathname === item.href
                : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "shrink-0 rounded-md px-3 py-2 text-sm font-medium",
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex flex-col gap-3 rounded-lg border border-border/60 bg-card/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Building2 className="h-4 w-4 shrink-0" />
            {tenant ? (
              <span className="text-foreground">
                {tenant.tradeName || tenant.name}
                {tenant.taxId ? (
                  <span className="ml-2 text-muted-foreground">CNPJ {tenant.taxId}</span>
                ) : null}
              </span>
            ) : (
              <span>Empresa</span>
            )}
          </div>
          {tenantsLoading ? (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando…
            </span>
          ) : tenants.length > 0 ? (
            <Select value={tenantId} onValueChange={setTenantId}>
              <SelectTrigger className="w-full sm:w-64 text-foreground">
                <SelectValue placeholder="Empresa" />
              </SelectTrigger>
              <SelectContent>
                {tenants.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>

        {tenantId ? children : (
          <p className="text-sm text-muted-foreground">Selecione uma empresa para continuar.</p>
        )}
      </div>
    </FinanceiroTenantContext.Provider>
  );
}

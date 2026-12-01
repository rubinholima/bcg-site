"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useFinanceiroTenant } from "./financeiro-tenant-shell";

type Indicator = { key: string; label: string; currency: string | null; amount: number | null; count: number };
type Dashboard = {
  message?: string | null;
  indicators: Indicator[];
  charts: {
    incomeExpense: Array<{ currency: string; income: number; expense: number }>;
    payableAging: Array<{ bucket: string; amount: number }>;
    receivableAging: Array<{ bucket: string; amount: number }>;
    expensesByCategory: Array<{ category: string; amount: number }>;
    companyComparison: Array<{ company: string; amount: number }>;
    reconciliationCoverage: Array<{ reconciled: number; unreconciled: number }>;
  };
  freshness?: { lastBankImportAt?: string | null; verifiedBalanceAvailable?: boolean; missingOpeningBalances?: number; accountsConfigured?: number; omie?: Array<{ lastSuccessfulSyncAt?: string | null }> };
};

function money(value: number | null, currency: string | null) {
  if (value == null) return "Selecione a moeda";
  return value.toLocaleString("pt-BR", { style: "currency", currency: currency && currency.length === 3 ? currency : "BRL" });
}

export function FinanceOverviewKpis({ tenantId }: { tenantId: string }) {
  const { tenants } = useFinanceiroTenant();
  const [selected, setSelected] = useState<string[]>([tenantId]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [currency, setCurrency] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState("");
  const [origin, setOrigin] = useState("");
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; parentId?: string | null }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [centers, setCenters] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void Promise.all([
      api.get<Array<{ id: string; name: string }>>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`),
      api.get<{ departments: Array<{ id: string; name: string }>; costCenters: Array<{ id: string; name: string; code: string }>; categories: Array<{ id: string; name: string; parentId?: string | null }> }>(`/financeiro/gestao/filtros?tenantId=${tenantId}`),
    ]).then(([accountRes, filterRes]) => {
      setAccounts(accountRes.data);
      setCategories(filterRes.data.categories);
      setDepartments(filterRes.data.departments);
      setCenters(filterRes.data.costCenters);
    }).catch(() => undefined);
  }, [tenantId]);

  useEffect(() => {
    const params = new URLSearchParams({ tenantIds: selected.join(",") });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (currency) params.set("currency", currency);
    if (accountId) params.set("financeAccountId", accountId);
    if (subcategoryId) params.set("subcategoryId", subcategoryId);
    else if (categoryId) params.set("financeCategoryId", categoryId);
    if (departmentId) params.set("departmentId", departmentId);
    if (costCenterId) params.set("costCenterId", costCenterId);
    if (status) params.set("status", status);
    if (origin) params.set("origin", origin);
    void api.get<Dashboard>(`/financeiro/gestao/painel/operacional?${params}`).then(({ data: body }) => {
      setData(body);
      setError("");
    }).catch(() => setError("Não foi possível carregar o painel."));
  }, [selected, dateFrom, dateTo, currency, accountId, categoryId, subcategoryId, departmentId, costCenterId, status, origin]);

  const query = new URLSearchParams({ tenantIds: selected.join(",") });
  if (currency) query.set("currency", currency);
  if (dateFrom) query.set("dateFrom", dateFrom);
  if (dateTo) query.set("dateTo", dateTo);

  return (
    <div className="mb-4 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Label>Empresas</Label>
          <div className="flex flex-wrap gap-2">
            {tenants.map((tenant) => (
              <label key={tenant.id} className="flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={selected.includes(tenant.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, tenant.id] : current.filter((id) => id !== tenant.id))} />
                {tenant.legalName || tenant.name}
              </label>
            ))}
          </div>
        </div>
        <div>
          <Label>De</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </div>
        <div>
          <Label>Até</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
        <div>
          <Label>Moeda</Label>
          <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="">Todas, separadas</option>
            <option value="BRL">BRL</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Conta</Label>
          <NativeSelect value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Todas</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Categoria</Label>
          <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Todas</option>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Subcategoria</Label>
          <NativeSelect value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)}>
            <option value="">Todas</option>
            {categories.filter((category) => category.parentId).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Departamento</Label>
          <NativeSelect value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Todos</option>
            {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Centro de custo</Label>
          <NativeSelect value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)}>
            <option value="">Todos</option>
            {centers.map((center) => <option key={center.id} value={center.id}>{center.code} · {center.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Situação</Label>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Exceto canceladas</option>
            <option value="pendente">Pendente</option>
            <option value="parcial">Parcial</option>
            <option value="pago">Pago</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Origem</Label>
          <NativeSelect value={origin} onChange={(e) => setOrigin(e.target.value)}>
            <option value="">Todas</option>
            <option value="manual_cup360">CUP360</option>
            <option value="cup360_module">Módulo</option>
            <option value="omie">Omie</option>
          </NativeSelect>
        </div>
      </div>
      {data?.message ? <p className="text-sm text-muted-foreground">{data.message}</p> : null}
      {error ? <p className="text-sm text-red-300">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        Última sincronização Omie: {data?.freshness?.omie?.[0]?.lastSuccessfulSyncAt ?? "indisponível"} · Último extrato: {data?.freshness?.lastBankImportAt ?? "indisponível"} · Aberturas ausentes: {data?.freshness?.missingOpeningBalances ?? 0} · Saldo verificado: {data?.freshness?.verifiedBalanceAvailable ? "disponível" : "indisponível"}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(data?.indicators ?? []).map((item) => (
          <Link key={`${item.key}-${item.currency ?? "all"}`} href={`/dashboard/adm/financeiro/detalhe?indicator=${item.key}&${query.toString()}`}>
            <KpiCard label={`${item.label}${item.currency ? ` · ${item.currency}` : ""}`} value={item.amount == null ? String(item.count) : money(item.amount, item.currency)} hint={`${item.count} registro(s)`} />
          </Link>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <ChartCard title="Receitas x despesas em aberto" data={data?.charts.incomeExpense ?? []} x="currency" bars={["income", "expense"]} />
        <ChartCard title="Aging a pagar" data={data?.charts.payableAging ?? []} x="bucket" bars={["amount"]} />
        <ChartCard title="Aging a receber" data={data?.charts.receivableAging ?? []} x="bucket" bars={["amount"]} />
        <ChartCard title="Despesas por categoria" data={data?.charts.expensesByCategory ?? []} x="category" bars={["amount"]} />
        <ChartCard title="Comparação por empresa" data={data?.charts.companyComparison ?? []} x="company" bars={["amount"]} />
        <ChartCard title="Cobertura da conciliação" data={data?.charts.reconciliationCoverage ?? []} x="reconciled" bars={["reconciled", "unreconciled"]} />
      </div>
      <Button asChild size="sm" variant="outline"><Link href="/dashboard/adm/financeiro/relatorios">Relatórios</Link></Button>
    </div>
  );
}

function ChartCard({ title, data, x, bars }: { title: string; data: Array<Record<string, string | number>>; x: string; bars: string[] }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent className="h-48">
        {data.length === 0 ? <p className="text-sm text-muted-foreground">Sem dados neste filtro.</p> : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <XAxis dataKey={x} hide />
              <YAxis />
              <Tooltip />
              {bars.map((bar) => <Bar key={bar} dataKey={bar} fill={bar === "expense" || bar === "unreconciled" ? "#f59e0b" : "#7c3aed"} />)}
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}

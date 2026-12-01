"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Point = { id?: string; date: string; currency: string; direction: "in" | "out"; amount: number; kind: string; label?: string };
type Bucket = { period: string; currency: string; actualIn: number; actualOut: number; projectedIn: number; projectedOut: number };
type Series = { currency: string; openingAvailable: boolean; openingBalance: number | null; verifiedClosing: number | null; actualNet: number; projectedNet: number; projectedClosing: number | null };

export default function FluxoCaixaPage() {
  const { tenantId } = useFinanceiroTenant();
  const [grain, setGrain] = useState("day");
  const [currency, setCurrency] = useState("");
  const [accountId, setAccountId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [includeForecast, setIncludeForecast] = useState(false);
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [centers, setCenters] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [origin, setOrigin] = useState("");
  const [series, setSeries] = useState<Series[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [simulated, setSimulated] = useState<Bucket[] | null>(null);
  const [shifts, setShifts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!tenantId) return;
    void Promise.all([
      api.get<Array<{ id: string; name: string }>>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`),
      api.get<{ departments: Array<{ id: string; name: string }>; costCenters: Array<{ id: string; code: string; name: string }>; categories: Array<{ id: string; name: string }> }>(`/financeiro/gestao/filtros?tenantId=${tenantId}`),
    ]).then(([accountRes, filterRes]) => {
      setAccounts(accountRes.data);
      setDepartments(filterRes.data.departments);
      setCenters(filterRes.data.costCenters);
      setCategories(filterRes.data.categories);
    });
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId, grain });
    if (currency) params.set("currency", currency);
    if (accountId) params.set("financeAccountId", accountId);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (departmentId) params.set("departmentId", departmentId);
    if (costCenterId) params.set("costCenterId", costCenterId);
    if (categoryId) params.set("financeCategoryId", categoryId);
    if (origin) params.set("origin", origin);
    if (includeForecast) params.set("includeForecast", "1");
    void api.get<{ series: Series[]; points: Point[]; buckets: Bucket[] }>(`/financeiro/gestao/fluxo-caixa/visao?${params}`).then(({ data }) => {
      setSeries(data.series ?? []);
      setPoints(data.points ?? []);
      setBuckets(data.buckets ?? []);
    });
  }, [tenantId, grain, currency, accountId, dateFrom, dateTo, includeForecast, departmentId, costCenterId, categoryId, origin]);

  async function simulate() {
    const { data } = await api.post<{ simulatedBuckets: Bucket[]; persisted: boolean }>("/financeiro/gestao/fluxo-caixa/simular", {
      tenantId, grain, currency, financeAccountId: accountId, dateFrom, dateTo, includeForecast, shifts,
    });
    if (data.persisted) return;
    setSimulated(data.simulatedBuckets);
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;
  const obligations = points.filter((point) => point.kind !== "actual" && point.id);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <Label>Visão</Label>
          <NativeSelect value={grain} onChange={(e) => setGrain(e.target.value)}>
            <option value="day">Dia</option>
            <option value="week">Semana</option>
            <option value="month">Mês</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Moeda</Label>
          <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="">Separadas</option>
            <option value="BRL">BRL</option>
            <option value="USD">USD</option>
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
          <Label>De</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </div>
        <div>
          <Label>Até</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
        <div>
          <Label>Departamento</Label>
          <NativeSelect value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Todos</option>
            {departments.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Centro de custo</Label>
          <NativeSelect value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)}>
            <option value="">Todos</option>
            {centers.map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Categoria</Label>
          <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Todas</option>
            {categories.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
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
        <label className="flex items-end gap-2 text-sm text-foreground">
          <input type="checkbox" checked={includeForecast} onChange={(e) => setIncludeForecast(e.target.checked)} />
          Previsão não gerada
        </label>
      </div>
      {series.map((row) => (
        <Card key={row.currency}>
          <CardHeader><CardTitle className="text-base">{row.currency}</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>Abertura: {row.openingAvailable ? row.openingBalance : "indisponível"}</p>
            <p>Entradas realizadas e saídas realizadas no líquido: {row.actualNet}</p>
            <p>Previsto: {row.projectedNet}</p>
            <p>Fechamento projetado: {row.projectedClosing ?? "incompleto, sem abertura"}</p>
            <p>Fechamento verificado: {row.verifiedClosing ?? "indisponível"}</p>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader><CardTitle className="text-base">Projeção {grain === "day" ? "diária" : grain === "week" ? "semanal" : "mensal"}</CardTitle></CardHeader>
        <CardContent className="h-56">
          {buckets.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum movimento no filtro.</p> : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={buckets}>
                <XAxis dataKey="period" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="actualIn" fill="#16a34a" />
                <Bar dataKey="actualOut" fill="#dc2626" />
                <Bar dataKey="projectedIn" fill="#7c3aed" />
                <Bar dataKey="projectedOut" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
      <div className="space-y-2">
        {points.map((point) => (
          <p key={`${point.kind}-${point.id}-${point.date}`} className="text-sm text-foreground">
            {point.date} · {point.currency} · {point.kind} · {point.direction === "in" ? "entrada" : "saída"} · {point.amount}
            {point.kind === "actual" ? null : point.id ? <Link className="ml-2 text-primary" href={`/dashboard/adm/financeiro/lancamentos/${point.id}`}>{point.label}</Link> : null}
          </p>
        ))}
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Simulação sem gravar</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {obligations.map((point) => (
            <div key={point.id} className="grid gap-2 sm:grid-cols-[1fr_180px] items-center">
              <span className="text-sm text-foreground">{point.label} · original {point.date}</span>
              <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={shifts[point.id!] ?? point.date} onChange={(e) => setShifts((current) => ({ ...current, [point.id!]: e.target.value }))} />
            </div>
          ))}
          <div className="flex gap-2">
            <Button type="button" onClick={() => void simulate()} disabled={!obligations.length}>Comparar simulação</Button>
            <Button type="button" variant="outline" onClick={() => { setShifts({}); setSimulated(null); }}>Limpar simulação</Button>
          </div>
          {simulated ? <p className="text-sm text-muted-foreground">Simulado, não gravado: {simulated.map((row) => `${row.period} saída prevista ${row.projectedOut}`).join(" · ")}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

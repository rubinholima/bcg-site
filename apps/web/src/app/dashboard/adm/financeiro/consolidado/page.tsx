"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Detail = { id: string; description: string; amount: number; currency: string; href: string };

export default function VisaoConsolidadaPage() {
  const { tenantId, tenants } = useFinanceiroTenant();
  const [selected, setSelected] = useState<string[]>([]);
  const [currency, setCurrency] = useState("");
  const [data, setData] = useState<{ companies: Record<string, Record<string, number>>; limitation: string } | null>(null);
  const [detail, setDetail] = useState<Detail[]>([]);

  useEffect(() => {
    if (tenantId) setSelected((current) => current.length ? current : [tenantId]);
  }, [tenantId]);

  useEffect(() => {
    if (!selected.length) return;
    const params = new URLSearchParams({ tenantIds: selected.join(",") });
    if (currency) params.set("currency", currency);
    void api.get<NonNullable<typeof data>>(`/financeiro/gestao/consolidado?${params}`).then(({ data: body }) => setData(body));
  }, [selected, currency]);

  async function openCompany(id: string) {
    const params = new URLSearchParams({ tenantIds: selected.join(","), focusTenantId: id });
    if (currency) params.set("currency", currency);
    const { data: body } = await api.get<{ records: Detail[] }>(`/financeiro/gestao/consolidado/detalhe?${params}`);
    setDetail(body.records);
  }

  const chart = Object.entries(data?.companies ?? {}).flatMap(([id, values]) =>
    Object.entries(values).filter(([key]) => !currency || key === currency).map(([code, amount]) => ({
      empresa: `${tenants.find((tenant) => tenant.id === id)?.name ?? "Empresa"} · ${code}`,
      amount,
      id,
    })),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        {tenants.map((tenant) => (
          <label key={tenant.id} className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={selected.includes(tenant.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, tenant.id] : current.filter((id) => id !== tenant.id))} />
            {tenant.legalName || tenant.name}
          </label>
        ))}
      </div>
      <div>
        <Label>Moeda do gráfico</Label>
        <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
          <option value="">Cada moeda separada</option>
          <option value="BRL">BRL</option>
          <option value="USD">USD</option>
          <option value="EUR">EUR</option>
        </NativeSelect>
      </div>
      {data?.limitation ? <p className="text-sm text-muted-foreground">{data.limitation}</p> : null}
      <Card>
        <CardHeader><CardTitle className="text-base">Comparação autorizada</CardTitle></CardHeader>
        <CardContent className="h-56">
          {chart.length === 0 ? <p className="text-sm text-muted-foreground">Sem obrigações em aberto no escopo.</p> : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}>
                <XAxis dataKey="empresa" hide />
                <YAxis />
                <Tooltip />
                <Bar dataKey="amount" fill="#7c3aed" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        {selected.map((id) => (
          <button key={id} type="button" className="text-sm text-primary" onClick={() => void openCompany(id)}>
            Abrir {tenants.find((tenant) => tenant.id === id)?.name ?? "empresa"}
          </button>
        ))}
      </div>
      {detail.map((row) => (
        <Link key={row.id} href={row.href} className="block text-sm text-foreground">{row.currency} · {row.amount} · {row.description}</Link>
      ))}
    </div>
  );
}

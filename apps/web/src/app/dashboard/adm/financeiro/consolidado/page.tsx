"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function VisaoConsolidadaPage() {
  const { tenantId, tenants } = useFinanceiroTenant();
  const [selected, setSelected] = useState<string[]>([]);
  const [data, setData] = useState<{ companies: Record<string, Record<string, number>>; limitation: string; eliminatedIds: string[] } | null>(null);

  useEffect(() => {
    if (tenantId) setSelected((current) => current.length ? current : [tenantId]);
  }, [tenantId]);

  useEffect(() => {
    if (!selected.length) return;
    const params = new URLSearchParams({ tenantIds: selected.join(",") });
    void api.get<NonNullable<typeof data>>(`/financeiro/gestao/consolidado?${params}`).then(({ data: body }) => setData(body));
  }, [selected]);

  const chart = Object.entries(data?.companies ?? {}).map(([id, values]) => ({
    empresa: tenants.find((tenant) => tenant.id === id)?.name ?? id,
    ...values,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {tenants.map((tenant) => (
          <label key={tenant.id} className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={selected.includes(tenant.id)}
              onChange={(event) => setSelected((current) => event.target.checked ? [...current, tenant.id] : current.filter((id) => id !== tenant.id))}
            />
            {tenant.name}
          </label>
        ))}
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Comparação autorizada</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}>
                <XAxis dataKey="empresa" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="BRL" fill="#7c3aed" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted-foreground">{data?.limitation}</p>
          <p className="text-xs text-muted-foreground">Vínculos eliminados: {data?.eliminatedIds.length ?? 0}. Visão operacional.</p>
        </CardContent>
      </Card>
    </div>
  );
}

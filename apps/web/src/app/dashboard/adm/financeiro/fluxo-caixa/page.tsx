"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

type Series = {
  currency: string;
  openingBalance: number | null;
  openingAvailable: boolean;
  verifiedClosing: number | null;
  actualNet: number;
  projectedNet: number;
  projectedClosing: number | null;
  points: Array<{ date: string; kind: string; direction: string; amount: number; overdue: boolean }>;
};

export default function FluxoCaixaPage() {
  const { tenantId } = useFinanceiroTenant();
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [includeForecast, setIncludeForecast] = useState(false);
  const [series, setSeries] = useState<Series[]>([]);
  const [simulated, setSimulated] = useState<string>("");

  useEffect(() => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (includeForecast) params.set("includeForecast", "1");
    void api.get<{ series: Series[] }>(`/financeiro/gestao/fluxo-caixa?${params}`).then(({ data }) => setSeries(data.series ?? []));
  }, [tenantId, dateFrom, dateTo, includeForecast]);

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label>De</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </div>
        <div>
          <Label>Até</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
        <label className="flex items-end gap-2 text-sm text-foreground">
          <input type="checkbox" checked={includeForecast} onChange={(e) => setIncludeForecast(e.target.checked)} />
          Incluir previsão ainda não gerada
        </label>
      </div>
      {series.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum movimento no período.</p> : null}
      {series.map((row) => (
        <Card key={row.currency}>
          <CardHeader><CardTitle className="text-base">{row.currency}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Abertura: {row.openingAvailable ? row.openingBalance : "indisponível"}</p>
            <p>Fechamento verificado: {row.verifiedClosing ?? "indisponível"}</p>
            <p>Realizado: {row.actualNet} · Previsto: {row.projectedNet}</p>
            <p>Fechamento projetado: {row.projectedClosing ?? "incompleto"}</p>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={row.points}>
                  <XAxis dataKey="date" hide />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="amount" fill="#7c3aed" />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {row.points.filter((point) => point.overdue).length ? <p>Há obrigações vencidas na data original.</p> : null}
          </CardContent>
        </Card>
      ))}
      <Button type="button" variant="outline" onClick={() => {
        const first = series[0]?.points[0];
        if (!first) return;
        void api.post<{ rows: Array<{ date: string }> }>("/financeiro/gestao/fluxo-caixa/cenario", {
          rows: [{ id: "preview", date: first.date }],
          shifts: { preview: first.date },
          includeForecast,
        }).then(({ data }) => setSimulated(data.rows.map((item) => item.date).join(", ")));
      }}>Simular sem gravar</Button>
      {simulated ? <p className="text-xs text-muted-foreground">Simulação: {simulated}</p> : null}
    </div>
  );
}

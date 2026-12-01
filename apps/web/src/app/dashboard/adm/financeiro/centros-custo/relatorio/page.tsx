"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../../financeiro-tenant-shell";

type Row = { id: string; parentId: string | null; name: string; code: string; department: string | null; direct: number; rollup: number };
type Line = { id: string; amount: number; mode: string; lancamentoId: string; description: string; currency: string; href: string };

export default function RelatorioCentrosPage() {
  const { tenantId } = useFinanceiroTenant();
  const [currency, setCurrency] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [companyTotal, setCompanyTotal] = useState<number | null>(null);
  const [unallocated, setUnallocated] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId });
    if (currency) params.set("currency", currency);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    void api.get<{ rows: Row[]; companyTotal: number; unallocatedCount: number }>(`/financeiro/gestao/centros-custo/arvore?${params}`).then(({ data }) => {
      setRows(data.rows);
      setCompanyTotal(data.companyTotal);
      setUnallocated(data.unallocatedCount);
    });
  }, [tenantId, currency, dateFrom, dateTo]);

  async function drill(id: string) {
    setOpen(id);
    const params = new URLSearchParams({ tenantId, costCenterId: id });
    const { data } = await api.get<Line[]>(`/financeiro/gestao/centros-custo/linhas?${params}`);
    setLines(data);
  }

  function exportFile(format: "csv" | "xlsx" | "html") {
    const params = new URLSearchParams({ tenantId, format, report: "cost_centers" });
    window.open(`/api/financeiro/gestao/relatorios/arquivo?${params}`, "_blank");
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label>Moeda</Label>
          <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="">Separadas no lançamento</option>
            <option value="BRL">BRL</option>
            <option value="USD">USD</option>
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
      </div>
      <p className="text-sm text-foreground">Total da empresa, sem somar pai e filho duas vezes: {companyTotal ?? "—"} · Sem rateio: {unallocated}</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => exportFile("csv")}>CSV</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => exportFile("xlsx")}>XLSX</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => exportFile("html")}>Imprimir</Button>
      </div>
      {rows.map((row) => (
        <Card key={row.id}>
          <CardHeader className="pb-2"><CardTitle className="text-sm">{row.parentId ? "↳ " : ""}{row.code} · {row.name}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>Direto {row.direct} · Rollup {row.rollup}{row.department ? ` · ${row.department}` : ""}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void drill(row.id)}>Ver rateios</Button>
            {open === row.id ? lines.map((line) => (
              <Link key={line.id} href={line.href} className="block text-primary">{line.currency} · {line.amount} · {line.mode} · {line.description}</Link>
            )) : null}
          </CardContent>
        </Card>
      ))}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum centro de custo neste filtro.</p> : null}
    </div>
  );
}

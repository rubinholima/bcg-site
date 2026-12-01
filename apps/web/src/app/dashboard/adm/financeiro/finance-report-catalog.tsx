"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";

type Report = { key: string; group: string; title: string };
type Preview = { title: string; count: number; totals: Array<{ currency: string; amount: number }>; records: Array<{ id: string; date: string; description: string; amount: number | null; currency: string; status?: string }> };

export function FinanceReportCatalog({ tenantId }: { tenantId: string }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [report, setReport] = useState("payables");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [currency, setCurrency] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void api.get<{ reports: Report[]; binaryPdf: boolean }>("/financeiro/gestao/relatorios").then(({ data }) => setReports(data.reports));
  }, []);

  const params = new URLSearchParams({ tenantId, report });
  if (dateFrom) params.set("dateFrom", dateFrom);
  if (dateTo) params.set("dateTo", dateTo);
  if (currency) params.set("currency", currency);

  async function load() {
    try {
      const { data } = await api.get<Preview>(`/financeiro/gestao/relatorios/dados?${params}`);
      setPreview(data);
      setError("");
    } catch (reason) {
      setPreview(null);
      setError(reason instanceof Error ? reason.message : "Falha ao pré-visualizar.");
    }
  }

  function download(format: "csv" | "xlsx" | "html") {
    window.open(`/api/financeiro/gestao/relatorios/arquivo?${params.toString()}&format=${format}`, "_blank");
  }

  const groups = [...new Set(reports.map((item) => item.group))];

  return (
    <Card className="mb-4">
      <CardHeader><CardTitle className="text-base">Catálogo operacional</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Relatório</Label>
            <NativeSelect value={report} onChange={(e) => setReport(e.target.value)}>
              {groups.map((group) => (
                <optgroup key={group} label={group}>
                  {reports.filter((item) => item.group === group).map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
                </optgroup>
              ))}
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
            <Label>Moeda</Label>
            <NativeSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="">Separadas</option>
              <option value="BRL">BRL</option>
              <option value="USD">USD</option>
            </NativeSelect>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void load()}>Pré-visualizar</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => download("csv")}>CSV</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => download("xlsx")}>XLSX</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => download("html")}>Imprimir (PDF do navegador)</Button>
        </div>
        <p className="text-xs text-muted-foreground">O botão de impressão baixa HTML do motor já usado no CUP360. O PDF é o do navegador, não um arquivo PDF binário.</p>
        {error ? <p className="text-sm text-red-300">{error}</p> : null}
        {preview ? (
          <div className="space-y-2 text-sm">
            <p>{preview.title} · {preview.count} registro(s)</p>
            <p>{preview.totals.map((total) => `${total.currency} ${total.amount}`).join(" · ") || "Sem total monetário."}</p>
            {preview.records.map((row) => <p key={row.id}>{row.date} · {row.currency} · {row.amount ?? "—"} · {row.description}</p>)}
            {preview.records.length === 0 ? <p className="text-muted-foreground">Nenhum registro neste filtro.</p> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

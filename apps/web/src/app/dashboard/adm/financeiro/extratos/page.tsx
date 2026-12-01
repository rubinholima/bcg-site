"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

type Preview = {
  format: string;
  valid: unknown[];
  invalid: Array<{ row: number; reason: string }>;
  credits: number | string;
  debits: number | string;
  balanceStatus: string;
  existingDuplicates: string[];
  possibleDuplicates: string[];
  createsCanonicalEntries?: boolean;
};

const FIELDS = [
  ["dateColumn", "Data do movimento"],
  ["postingDateColumn", "Data de lançamento"],
  ["descriptionColumn", "Histórico"],
  ["amountColumn", "Valor com sinal"],
  ["debitColumn", "Débito"],
  ["creditColumn", "Crédito"],
  ["externalIdColumn", "Identificador"],
  ["fitIdColumn", "FITID"],
  ["balanceColumn", "Saldo da linha"],
  ["currencyColumn", "Moeda"],
] as const;

export default function ExtratosPage() {
  const { tenantId } = useFinanceiroTenant();
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; currency?: string }>>([]);
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [dateOrder, setDateOrder] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [opening, setOpening] = useState("");
  const [closing, setClosing] = useState("");
  const [openingSource, setOpeningSource] = useState("manual");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Array<{ id: string; name: string; currency?: string }>>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`).then(({ data }) => setAccounts(data));
  }, [tenantId]);

  function formData() {
    const body = new FormData();
    body.set("tenantId", tenantId);
    body.set("financeAccountId", accountId);
    if (dateOrder) body.set("dateOrder", dateOrder);
    if (opening) body.set("openingBalance", opening);
    if (closing) body.set("closingBalance", closing);
    for (const [key, value] of Object.entries(mapping)) if (value) body.set(key, value);
    if (file) body.set("file", file);
    return body;
  }

  async function detect(next: File) {
    setFile(next);
    setPreview(null);
    const body = new FormData();
    body.set("file", next);
    try {
      const { data } = await api.postForm<{ headers: string[] }>("/financeiro/gestao/extratos/colunas", body);
      setHeaders(data.headers);
      setMapping({});
    } catch (error) {
      setFeedback({ title: "Extrato", message: extractFinanceError(error) });
    }
  }

  async function run(path: string) {
    try {
      const { data } = await api.postForm<Preview>(path, formData());
      if (path.endsWith("prever")) setPreview(data);
      else setFeedback({ title: "Extrato importado", message: "Os movimentos ficaram no extrato. Nenhum lançamento canônico foi criado." });
    } catch (error) {
      setFeedback({ title: "Extrato", message: extractFinanceError(error) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Extrato bancário</CardTitle></CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>Conta</Label>
          <NativeSelect value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Selecione…</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.currency ? ` · ${account.currency}` : ""}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Arquivo OFX, CSV ou XLSX</Label>
          <Input type="file" accept=".ofx,.csv,.xlsx" onChange={(e) => { const next = e.target.files?.[0]; if (next) void detect(next); }} />
        </div>
        <div>
          <Label>Ordem da data</Label>
          <NativeSelect value={dateOrder} onChange={(e) => setDateOrder(e.target.value)}>
            <option value="">Rejeitar ambígua</option>
            <option value="dmy">Dia/mês/ano</option>
            <option value="mdy">Mês/dia/ano</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Início do período</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        </div>
        <div>
          <Label>Fim do período</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        </div>
        <div>
          <Label>Saldo inicial {openingSource === "manual" ? "(declarado)" : "(do arquivo)"}</Label>
          <Input className="text-foreground" value={opening} onChange={(e) => { setOpening(e.target.value); setOpeningSource("manual"); }} />
        </div>
        <div>
          <Label>Saldo final declarado</Label>
          <Input className="text-foreground" value={closing} onChange={(e) => setClosing(e.target.value)} />
        </div>
        {FIELDS.map(([key, label]) => (
          <div key={key}>
            <Label>{label}</Label>
            <NativeSelect value={mapping[key] ?? ""} onChange={(e) => setMapping((current) => ({ ...current, [key]: e.target.value }))}>
              <option value="">Não usar</option>
              {headers.map((header) => <option key={header} value={header}>{header}</option>)}
            </NativeSelect>
          </div>
        ))}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="button" variant="outline" disabled={!file || !accountId} onClick={() => void run("/financeiro/gestao/extratos/prever")}>Pré-visualizar</Button>
          <Button type="button" disabled={!preview || !accountId} onClick={() => void run("/financeiro/gestao/extratos/confirmar")}>Confirmar importação</Button>
        </div>
        {preview ? (
          <div className="space-y-1 text-sm sm:col-span-2">
            <p>Formato {preview.format} · válidas {preview.valid.length} · inválidas {preview.invalid.length}</p>
            <p>Créditos {String(preview.credits)} · débitos {String(preview.debits)} · saldo {preview.balanceStatus}</p>
            <p>Período informado {periodStart || "—"} a {periodEnd || "—"}</p>
            <p>Duplicatas confirmadas {preview.existingDuplicates.length} · possíveis {preview.possibleDuplicates.length}</p>
            {preview.invalid.map((row) => <p key={`${row.row}-${row.reason}`}>Linha {row.row}: {row.reason}</p>)}
            {preview.possibleDuplicates.map((key) => <p key={key}>Possível duplicata {key}. Nada foi apagado.</p>)}
          </div>
        ) : null}
        <FeedbackModal open={Boolean(feedback)} onOpenChange={(open) => !open && setFeedback(null)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} />
      </CardContent>
    </Card>
  );
}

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
  invalid: Array<{ reason: string }>;
  credits: number;
  debits: number;
  balanceStatus: string;
  existingDuplicates: string[];
  possibleDuplicates: string[];
  createsCanonicalEntries: boolean;
};

export default function ExtratosPage() {
  const { tenantId } = useFinanceiroTenant();
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dateOrder, setDateOrder] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Array<{ id: string; name: string }>>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`).then(({ data }) => setAccounts(data));
  }, [tenantId]);

  function formData() {
    const body = new FormData();
    body.set("tenantId", tenantId);
    body.set("financeAccountId", accountId);
    if (dateOrder) body.set("dateOrder", dateOrder);
    body.set("dateColumn", "data");
    body.set("descriptionColumn", "historico");
    body.set("amountColumn", "valor");
    if (file) body.set("file", file);
    return body;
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
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Ordem da data</Label>
          <NativeSelect value={dateOrder} onChange={(e) => setDateOrder(e.target.value)}>
            <option value="">Rejeitar ambígua</option>
            <option value="dmy">Dia/mês/ano</option>
            <option value="mdy">Mês/dia/ano</option>
          </NativeSelect>
        </div>
        <div className="sm:col-span-2">
          <Label>Arquivo OFX, CSV ou XLSX</Label>
          <Input type="file" className="text-foreground" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={!file || !accountId} onClick={() => void run("/financeiro/gestao/extratos/prever")}>Pré-visualizar</Button>
          <Button type="button" disabled={!file || !accountId || !preview} onClick={() => void run("/financeiro/gestao/extratos/confirmar")}>Confirmar importação</Button>
        </div>
        {preview ? (
          <div className="sm:col-span-2 text-sm text-muted-foreground">
            <p>{preview.format} · válidas {preview.valid.length} · inválidas {preview.invalid.length}</p>
            <p>Créditos {preview.credits} · Débitos {preview.debits} · saldo {preview.balanceStatus}</p>
            <p>Duplicados {preview.existingDuplicates.length} · possíveis {preview.possibleDuplicates.length}</p>
          </div>
        ) : null}
        <FeedbackModal open={Boolean(feedback)} onOpenChange={(open) => !open && setFeedback(null)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} />
      </CardContent>
    </Card>
  );
}

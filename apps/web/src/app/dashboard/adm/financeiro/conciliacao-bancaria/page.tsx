"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

type Workspace = {
  movements: Array<{ id: string; date: string; description: string; direction: string; amount: number }>;
  settlements: Array<{ id: string; description: string; amount: number }>;
  suggestions: Array<{ movementId: string; settlementId: string; level: string; amount: number }>;
};

export default function ConciliacaoBancariaPage() {
  const { tenantId } = useFinanceiroTenant();
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [accountId, setAccountId] = useState("");
  const [data, setData] = useState<Workspace | null>(null);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Array<{ id: string; name: string }>>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`).then(({ data: rows }) => setAccounts(rows));
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId || !accountId) return;
    void api.get<Workspace>(`/financeiro/gestao/conciliacao?tenantId=${tenantId}&financeAccountId=${accountId}`).then(({ data: body }) => setData(body));
  }, [tenantId, accountId]);

  async function confirm(suggestion: Workspace["suggestions"][number]) {
    try {
      await api.post("/financeiro/gestao/conciliacao", {
        tenantId,
        movementId: suggestion.movementId,
        allocations: [{ settlementId: suggestion.settlementId, amount: suggestion.amount }],
        reason: "Conferência manual",
      });
      setFeedback({ title: "Conciliação", message: "Vínculo confirmado. Nenhuma baixa nova foi criada." });
    } catch (error) {
      setFeedback({ title: "Conciliação", message: extractFinanceError(error) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <div className="space-y-4">
      <div>
        <Label>Conta</Label>
        <NativeSelect value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">Selecione…</option>
          {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </NativeSelect>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Movimentos</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(data?.movements ?? []).map((row) => <p key={row.id}>{row.date} · {row.direction} · {row.amount} · {row.description}</p>)}
            {(data?.movements.length ?? 0) === 0 ? <p className="text-muted-foreground">Nenhum movimento.</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Baixas monetárias</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(data?.settlements ?? []).map((row) => <p key={row.id}>{row.amount} · {row.description}</p>)}
            {(data?.settlements.length ?? 0) === 0 ? <p className="text-muted-foreground">Nenhuma baixa.</p> : null}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Sugestões</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {(data?.suggestions ?? []).map((row) => (
            <div key={`${row.movementId}-${row.settlementId}`} className="flex items-center justify-between gap-2 text-sm">
              <span>{row.level} · {row.amount}</span>
              <Button type="button" size="sm" onClick={() => void confirm(row)}>Confirmar</Button>
            </div>
          ))}
          {(data?.suggestions.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">Nenhuma sugestão.</p> : null}
        </CardContent>
      </Card>
      <FeedbackModal open={Boolean(feedback)} onOpenChange={(open) => !open && setFeedback(null)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} />
    </div>
  );
}

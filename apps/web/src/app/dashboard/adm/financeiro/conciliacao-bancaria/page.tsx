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

type Movement = { id: string; date: string; description: string; direction: string; amount: number; remaining?: number; reviewStatus?: string; reconciliations?: Array<{ id: string; amount: number }> };
type Settlement = { id: string; lancamentoId?: string; description: string; amount: number; remaining?: number };
type Suggestion = { movementId: string; settlementId: string; level: string; amount: number };
type Workspace = { movements: Movement[]; settlements: Settlement[]; suggestions: Suggestion[] };

export default function ConciliacaoBancariaPage() {
  const { tenantId } = useFinanceiroTenant();
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [accountId, setAccountId] = useState("");
  const [data, setData] = useState<Workspace | null>(null);
  const [movementId, setMovementId] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [reverseId, setReverseId] = useState("");
  const [kind, setKind] = useState<"expense" | "receipt" | "fee">("expense");
  const [rejected, setRejected] = useState<Array<{ movementId?: string; settlementId?: string; reason?: string }>>([]);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    void api.get<Array<{ id: string; name: string }>>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`).then(({ data: rows }) => setAccounts(rows));
    void api.get<typeof rejected>(`/financeiro/gestao/conciliacao/rejeicoes?tenantId=${tenantId}`).then(({ data: rows }) => setRejected(rows)).catch(() => undefined);
  }, [tenantId]);

  function load(nextAccount = accountId) {
    if (!tenantId || !nextAccount) return;
    void api.get<Workspace>(`/financeiro/gestao/conciliacao?tenantId=${tenantId}&financeAccountId=${nextAccount}`).then(({ data: body }) => setData(body));
  }

  useEffect(() => { load(); }, [tenantId, accountId]);

  function blocked(suggestion: Suggestion) {
    return rejected.some((row) => row.movementId === suggestion.movementId && row.settlementId === suggestion.settlementId);
  }

  async function confirm() {
    const allocations = Object.entries(picked).filter(([, amount]) => Number(amount) > 0).map(([settlementId, amount]) => ({ settlementId, amount: Number(amount) }));
    try {
      await api.post("/financeiro/gestao/conciliacao", { tenantId, movementId, allocations, reason: reason || "Conferência manual" });
      setFeedback({ title: "Conciliação", message: "Vínculo confirmado. Nenhuma baixa nova foi criada." });
      setPicked({});
      load();
    } catch (error) {
      setFeedback({ title: "Conciliação", message: extractFinanceError(error) });
    }
  }

  async function reject(suggestion: Suggestion) {
    try {
      await api.post("/financeiro/gestao/conciliacao/rejeitar", { tenantId, movementId: suggestion.movementId, settlementId: suggestion.settlementId, reason: reason || "Candidato rejeitado" });
      setRejected((current) => [...current, suggestion]);
      setFeedback({ title: "Candidato rejeitado", message: "A rejeição ficou no histórico e não confirma a conciliação." });
    } catch (error) {
      setFeedback({ title: "Conciliação", message: extractFinanceError(error) });
    }
  }

  async function reverse() {
    try {
      await api.post(`/financeiro/gestao/conciliacao/${reverseId}/estornar`, { tenantId, reason: reason || "Estorno da conciliação" });
      setFeedback({ title: "Estorno", message: "A conciliação foi estornada. A baixa financeira permanece." });
      load();
    } catch (error) {
      setFeedback({ title: "Estorno", message: extractFinanceError(error) });
    }
  }

  async function prepare() {
    try {
      const { data: body } = await api.post<{ lancamentoId: string; settlementCreated: boolean }>(`/financeiro/gestao/conciliacao/movimentos/${movementId}/preparar`, { tenantId, kind });
      setFeedback({ title: "Lançamento pendente", message: body.settlementCreated ? "Inesperado." : `Obrigação ${body.lancamentoId} criada como pendente, sem baixa.` });
    } catch (error) {
      setFeedback({ title: "Movimento", message: extractFinanceError(error) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>Conta</Label>
          <NativeSelect value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Selecione…</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Motivo</Label>
          <Input className="text-foreground" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Movimentos</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(data?.movements ?? []).map((row) => (
              <label key={row.id} className="flex items-start gap-2 text-foreground">
                <input type="radio" name="movement" checked={movementId === row.id} onChange={() => setMovementId(row.id)} />
                <span>{row.date} · {row.direction} · {row.amount} · restante {row.remaining ?? row.amount} · {row.description}</span>
              </label>
            ))}
            {(data?.movements.length ?? 0) === 0 ? <p className="text-muted-foreground">Nenhum movimento.</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Baixas monetárias</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(data?.settlements ?? []).map((row) => (
              <div key={row.id} className="grid grid-cols-[1fr_120px] gap-2">
                <span>{row.amount} · restante {row.remaining ?? row.amount} · {row.description}</span>
                <Input className="text-foreground" placeholder="Valor" value={picked[row.id] ?? ""} onChange={(e) => setPicked((current) => ({ ...current, [row.id]: e.target.value }))} />
              </div>
            ))}
            {(data?.settlements.length ?? 0) === 0 ? <p className="text-muted-foreground">Nenhuma baixa.</p> : null}
          </CardContent>
        </Card>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!movementId} onClick={() => void confirm()}>Confirmar alocação</Button>
        <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as "expense" | "receipt" | "fee")}>
          <option value="expense">Despesa direta</option>
          <option value="receipt">Receita direta</option>
          <option value="fee">Tarifa</option>
        </NativeSelect>
        <Button type="button" variant="outline" disabled={!movementId} onClick={() => void prepare()}>Preparar pendência</Button>
        <NativeSelect value={reverseId} onChange={(e) => setReverseId(e.target.value)}>
          <option value="">Conciliação para estornar</option>
          {(data?.movements ?? []).flatMap((row) => (row.reconciliations ?? []).map((item) => (
            <option key={item.id} value={item.id}>{row.date} · {row.description} · {item.amount}</option>
          )))}
        </NativeSelect>
        <Button type="button" variant="outline" disabled={!reverseId || !reason.trim()} onClick={() => void reverse()}>Estornar conciliação</Button>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Sugestões</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {(data?.suggestions ?? []).filter((row) => !blocked(row)).map((row) => (
            <div key={`${row.movementId}-${row.settlementId}`} className="flex items-center justify-between gap-2 text-sm">
              <span>{row.level} · {row.amount}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void reject(row)}>Rejeitar</Button>
            </div>
          ))}
          {(data?.suggestions.length ?? 0) === 0 ? <p className="text-sm text-muted-foreground">Nenhuma sugestão.</p> : null}
        </CardContent>
      </Card>
      <FeedbackModal open={Boolean(feedback)} onOpenChange={(open) => !open && setFeedback(null)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} />
    </div>
  );
}

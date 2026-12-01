"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

export default function RhFinanceiroPage() {
  const { tenantId } = useFinanceiroTenant();
  const [sourceId, setSourceId] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [beneficiary, setBeneficiary] = useState("");
  const [handoffId, setHandoffId] = useState("");
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  async function submit() {
    try {
      const value = Number(amount.replace(",", "."));
      const { data } = await api.post<{ handoffStatus: string }>("/financeiro/gestao/rh-handoffs", {
        tenantId,
        sourceId,
        sourceStatus: "aprovado_rh",
        approvedAmount: value,
        amount: value,
        dueDate,
        beneficiaryLabel: beneficiary,
      });
      setFeedback({ title: "Handoff", message: `Situação: ${data.handoffStatus}. Nenhuma baixa foi feita.` });
    } catch (error) {
      setFeedback({ title: "Handoff", message: extractFinanceError(error) });
    }
  }

  async function review(decision: "accept" | "return") {
    try {
      const { data } = await api.post<{ status: string; lancamentoId?: string }>(`/financeiro/gestao/rh-handoffs/${handoffId}/revisar`, {
        tenantId,
        decision,
        reason: decision === "return" ? "Correção solicitada" : undefined,
      });
      setFeedback({ title: "Revisão", message: data.lancamentoId ? `Obrigação ${data.lancamentoId} criada como pendente.` : data.status });
    } catch (error) {
      setFeedback({ title: "Revisão", message: extractFinanceError(error) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Obrigação aprovada de RH</CardTitle></CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>Origem aprovada</Label>
          <Input className="text-foreground" value={sourceId} onChange={(e) => setSourceId(e.target.value)} />
        </div>
        <div>
          <Label>Beneficiário</Label>
          <Input className="text-foreground" value={beneficiary} onChange={(e) => setBeneficiary(e.target.value)} />
        </div>
        <div>
          <Label>Valor aprovado</Label>
          <Input className="text-foreground" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <Label>Vencimento</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
        <Button type="button" disabled={!sourceId || !amount || !dueDate || !beneficiary} onClick={() => void submit()}>Enviar ao financeiro</Button>
        <div>
          <Label>Handoff para revisar</Label>
          <Input className="text-foreground" value={handoffId} onChange={(e) => setHandoffId(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={!handoffId} onClick={() => void review("return")}>Devolver</Button>
          <Button type="button" disabled={!handoffId} onClick={() => void review("accept")}>Criar obrigação</Button>
        </div>
        <FeedbackModal open={Boolean(feedback)} onOpenChange={(open) => !open && setFeedback(null)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} />
      </CardContent>
    </Card>
  );
}

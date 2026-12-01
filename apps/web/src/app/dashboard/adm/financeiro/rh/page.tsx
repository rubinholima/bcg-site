"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

type Source = {
  id: string;
  company: string;
  competence: string;
  status: string;
  eligible: boolean;
  approvedAmount: number;
  currency: string;
  dueDate: string | null;
  employees: number;
  handoffStatus: string | null;
  handoffId: string | null;
  lancamentoId: string | null;
  sourceChanged: boolean;
};
type Handoff = { id: string; beneficiary: string; amount: number; currency: string; competence: string | null; dueDate: string; status: string; returnReason: string | null; href: string | null };

export default function RhFinanceiroPage() {
  const { tenantId } = useFinanceiroTenant();
  const [sources, setSources] = useState<Source[]>([]);
  const [queue, setQueue] = useState<Handoff[]>([]);
  const [status, setStatus] = useState("");
  const [centers, setCenters] = useState<Array<{ id: string; name: string }>>([]);
  const [costCenterId, setCostCenterId] = useState("");
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  function load() {
    if (!tenantId) return;
    void api.get<Source[]>(`/financeiro/gestao/rh-fontes?tenantId=${tenantId}`).then(({ data }) => setSources(data)).catch(() => setSources([]));
    const params = new URLSearchParams({ tenantId });
    if (status) params.set("status", status);
    void api.get<Handoff[]>(`/financeiro/gestao/rh-handoffs?${params}`).then(({ data }) => setQueue(data)).catch(() => setQueue([]));
  }

  useEffect(() => { load(); }, [tenantId, status]);
  useEffect(() => {
    if (!tenantId) return;
    void api.get<Array<{ id: string; name: string }>>(`/financeiro/centros-custo?tenantId=${tenantId}`).then(({ data }) => setCenters(data)).catch(() => undefined);
  }, [tenantId]);

  async function submit(id: string) {
    try {
      const { data } = await api.post<{ status: string; amount: number }>("/financeiro/gestao/rh-fontes/enviar", { tenantId, payrollClosingId: id });
      setFeedback({ title: "Folha enviada", message: `Valor aprovado ${data.amount}. Situação ${data.status}. Nenhuma baixa foi feita.` });
      load();
    } catch (error) {
      setFeedback({ title: "RH", message: extractFinanceError(error) });
    }
  }

  async function review(id: string, decision: "accept" | "return") {
    try {
      const { data } = await api.post<{ status: string; lancamentoId?: string }>(`/financeiro/gestao/rh-handoffs/${id}/revisar`, {
        tenantId,
        decision,
        reason: decision === "return" ? "Correção solicitada pelo financeiro" : undefined,
        costCenterId: costCenterId || undefined,
      });
      setFeedback({ title: "Revisão", message: data.lancamentoId ? "Obrigação pendente criada. O pagamento não foi executado." : data.status });
      load();
    } catch (error) {
      setFeedback({ title: "Revisão", message: extractFinanceError(error) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Folhas aprovadas</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {sources.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma folha aprovada nesta empresa.</p> : null}
          {sources.map((row) => (
            <div key={row.id} className="rounded-md border border-border p-3 text-sm">
              <p>{row.company} · {row.competence} · {row.employees} vínculo(s)</p>
              <p>Aprovado {row.currency} {row.approvedAmount} · vencimento {row.dueDate ?? "ausente"} · {row.status}</p>
              <p>Handoff {row.handoffStatus ?? "não enviado"}{row.sourceChanged ? " · origem alterada depois da obrigação" : ""}</p>
              {row.lancamentoId ? <Link className="text-primary" href={`/dashboard/adm/financeiro/lancamentos/${row.lancamentoId}`}>Abrir obrigação</Link> : null}
              <div className="mt-2">
                <Button type="button" size="sm" disabled={!row.eligible} onClick={() => void submit(row.id)}>Enviar ao financeiro</Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Fila do financeiro</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label>Situação</Label>
            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todas</option>
              <option value="pending_review">Aguardando revisão</option>
              <option value="returned">Devolvido</option>
              <option value="accepted">Aceito</option>
            </NativeSelect>
          </div>
          <div>
            <Label>Centro de custo na aceitação</Label>
            <NativeSelect value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)}>
              <option value="">Sem rateio agora</option>
              {centers.map((center) => <option key={center.id} value={center.id}>{center.name}</option>)}
            </NativeSelect>
          </div>
          {queue.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum handoff nesta situação.</p> : null}
          {queue.map((row) => (
            <div key={row.id} className="rounded-md border border-border p-3 text-sm">
              <p>{row.beneficiary}</p>
              <p>{row.currency} {row.amount} · competência {row.competence ?? "—"} · vencimento {row.dueDate} · {row.status}</p>
              {row.returnReason ? <p>Devolução: {row.returnReason}</p> : null}
              {row.href ? <Link className="text-primary" href={row.href}>Abrir obrigação</Link> : null}
              {row.status !== "accepted" ? (
                <div className="mt-2 flex gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void review(row.id, "return")}>Devolver</Button>
                  <Button type="button" size="sm" onClick={() => void review(row.id, "accept")}>Aceitar</Button>
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>
      <FeedbackModal open={Boolean(feedback)} onOpenChange={(open) => !open && setFeedback(null)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} />
    </div>
  );
}

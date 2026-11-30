"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { formatDateDayMonYear } from "@/lib/format-date";
import {
  type PurchaseRequisitionWorkflowRow,
  isFootballPurchaseDepartment,
} from "@/lib/purchase-workflow-types";

type Mode = "manager" | "executor";

function itemSummary(items: unknown) {
  if (!Array.isArray(items)) return "—";
  return items
    .map((item) => {
      const row = item as { description?: string; quantity?: number; productUrl?: string };
      const link = row.productUrl ? ` (${row.productUrl})` : "";
      return `${row.description ?? "Item"} · ${row.quantity ?? "—"} ${link}`.trim();
    })
    .join("; ");
}

export function PurchaseOperationalInbox({ mode }: { mode: Mode }) {
  const [rows, setRows] = useState<PurchaseRequisitionWorkflowRow[]>([]);
  const [issue, setIssue] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reasonOpen, setReasonOpen] = useState<null | { id: string; kind: string }>(null);
  const [reason, setReason] = useState("");
  const [actualAmount, setActualAmount] = useState("");
  const [feedback, setFeedback] = useState({ open: false, title: "", message: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === "manager") {
        const { data } = await api.get<PurchaseRequisitionWorkflowRow[]>(
          "/compras/workflow/approvals/pending?role=gerente",
        );
        const list = Array.isArray(data) ? data : [];
        setRows(list.filter((row) => isFootballPurchaseDepartment(row.departmentName)));
        setIssue(null);
      } else {
        const { data } = await api.get<{
          count: number;
          items: PurchaseRequisitionWorkflowRow[];
          configurationIssue?: string | null;
        }>("/compras/workflow/execution-inbox");
        setRows(Array.isArray(data?.items) ? data.items : []);
        setIssue(data?.configurationIssue ?? null);
      }
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (path: string, body?: object) => {
    setBusy(true);
    try {
      await api.post(path, body ?? {});
      setReasonOpen(null);
      setReason("");
      setActualAmount("");
      await load();
    } catch (error) {
      setFeedback({
        open: true,
        title: "Não foi possível concluir",
        message: error instanceof Error ? error.message : "Erro na operação",
      });
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === "manager"
      ? "Requisições de compras aguardando aprovação"
      : "Compras aguardando efetivação";

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center justify-between gap-3 text-base">
          <span className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4" />
            {title}
          </span>
          <span className="text-sm font-medium tabular-nums text-muted-foreground">
            {loading ? "…" : rows.length}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {issue ? <p className="text-sm text-amber-600 dark:text-amber-400">{issue}</p> : null}
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando…
          </div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma pendência.</p>
        ) : (
          rows.map((row) => {
            const managerApproval = row.approvals?.find(
              (item) => item.role === "gerente" && item.decision === "approved",
            );
            return (
              <div key={row.id} className="space-y-2 rounded-md border border-border p-3 text-sm">
                <p className="font-medium text-foreground">
                  {row.requestedByName} · {row.departmentName ?? "—"} · {row.tenant?.name ?? "—"}
                </p>
                <p>{itemSummary(row.items)}</p>
                <p className="text-muted-foreground">{row.justification ?? "Sem justificativa"}</p>
                <p className="text-muted-foreground">
                  Prioridade: não informada · Pedido: {formatDateDayMonYear(row.requestedAt)} ·
                  Necessário: {row.quoteDeadline ? formatDateDayMonYear(row.quoteDeadline) : "não informado"}
                </p>
                {mode === "executor" ? (
                  <p className="text-muted-foreground">
                    Gerente: {managerApproval?.approverName ?? "—"} · Fornecedor:{" "}
                    {row.selectedQuote?.supplierName ?? "—"} · Estimado:{" "}
                    {(row.approvedTotal ?? row.selectedQuote?.totalAmount ?? row.totalEstimated)?.toLocaleString(
                      "pt-BR",
                      { style: "currency", currency: "BRL" },
                    ) ?? "—"}
                    {row.selectedQuote?.notes ? ` · ${row.selectedQuote.notes}` : ""}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {mode === "manager" ? (
                    <>
                      <Button type="button" disabled={busy} onClick={() => void run(`/compras/workflow/requisitions/${row.id}/approve`, { role: "gerente" })}>
                        Aprovar
                      </Button>
                      <Button type="button" variant="destructive" disabled={busy} onClick={() => { setReason(""); setReasonOpen({ id: row.id, kind: "reject" }); }}>
                        Rejeitar
                      </Button>
                      <Button type="button" variant="outline" disabled={busy} onClick={() => { setReason(""); setReasonOpen({ id: row.id, kind: "info" }); }}>
                        Solicitar informações
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button type="button" disabled={busy} onClick={() => { setActualAmount(""); setReasonOpen({ id: row.id, kind: "confirm" }); }}>
                        Confirmar compra realizada
                      </Button>
                      <Button type="button" variant="outline" disabled={busy} onClick={() => void run(`/compras/workflow/requisitions/${row.id}/execution-decision`, { decision: "keep" })}>
                        Manter pendente
                      </Button>
                      <Button type="button" variant="outline" disabled={busy} onClick={() => { setReason(""); setReasonOpen({ id: row.id, kind: "return" }); }}>
                        Devolver ao Compras
                      </Button>
                      <Button type="button" variant="destructive" disabled={busy} onClick={() => { setReason(""); setReasonOpen({ id: row.id, kind: "execution-reject" }); }}>
                        Rejeitar
                      </Button>
                      <Button type="button" variant="outline" disabled={busy} onClick={() => { setReason(""); setReasonOpen({ id: row.id, kind: "cancel" }); }}>
                        Cancelar
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </CardContent>

      <Dialog open={reasonOpen != null} onOpenChange={(open) => !open && setReasonOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reasonOpen?.kind === "confirm" ? "Confirmar compra realizada" : "Justificativa"}
            </DialogTitle>
          </DialogHeader>
          {reasonOpen?.kind === "confirm" ? (
            <div className="grid gap-2">
              <Label>Valor real</Label>
              <Input
                inputMode="decimal"
                value={actualAmount}
                onChange={(event) => setActualAmount(event.target.value)}
                className="text-foreground"
              />
            </div>
          ) : null}
          {reasonOpen?.kind !== "confirm" ? (
            <textarea
              className="min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          ) : (
            <textarea
              className="min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
              placeholder="Observações"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReasonOpen(null)}>
              Fechar
            </Button>
            <Button
              type="button"
              disabled={busy || (reasonOpen?.kind !== "confirm" && !reason.trim())}
              onClick={() => {
                if (!reasonOpen) return;
                if (reasonOpen.kind === "reject") {
                  void run(`/compras/workflow/requisitions/${reasonOpen.id}/reject`, {
                    role: "gerente",
                    reason: reason.trim(),
                  });
                } else if (reasonOpen.kind === "info") {
                  void run(`/compras/workflow/requisitions/${reasonOpen.id}/request-info`, {
                    explanation: reason.trim(),
                  });
                } else if (reasonOpen.kind === "confirm") {
                  const amount = parseFloat(actualAmount.replace(",", "."));
                  void run(`/compras/workflow/requisitions/${reasonOpen.id}/confirm-purchase`, {
                    actualAmount: amount,
                    notes: reason.trim() || undefined,
                  });
                } else if (reasonOpen.kind === "return") {
                  void run(`/compras/workflow/requisitions/${reasonOpen.id}/return-to-procurement`, {
                    reason: reason.trim(),
                  });
                } else if (reasonOpen.kind === "execution-reject") {
                  void run(`/compras/workflow/requisitions/${reasonOpen.id}/execution-decision`, {
                    decision: "reject",
                    reason: reason.trim(),
                  });
                } else if (reasonOpen.kind === "cancel") {
                  void run(`/compras/workflow/requisitions/${reasonOpen.id}/execution-decision`, {
                    decision: "cancel",
                    reason: reason.trim(),
                  });
                }
              }}
            >
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FeedbackModal
        open={feedback.open}
        onOpenChange={(open) => setFeedback((current) => ({ ...current, open }))}
        title={feedback.title}
        message={feedback.message}
      />
    </Card>
  );
}

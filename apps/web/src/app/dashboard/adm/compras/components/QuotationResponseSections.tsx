"use client";

import { Copy, Mail, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  awaitingDurationLabel,
  summarizeQuotationResponses,
  type QuotationInviteSnapshot,
  type QuotationQuoteSnapshot,
} from "@/lib/quotation-response-summary";

function formatWhen(value?: string | Date | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function QuotationResponseSections({
  invites,
  quotes,
  resendInviteId,
  onCopy,
  onResend,
  onCancel,
  onRenew,
}: {
  invites: Array<QuotationInviteSnapshot & { id: string; token?: string; publicUrl?: string }>;
  quotes: QuotationQuoteSnapshot[];
  resendInviteId?: string | null;
  onCopy?: (inviteId: string) => void;
  onResend?: (inviteId: string) => void;
  onCancel?: (inviteId: string) => void;
  onRenew?: (inviteId: string) => void;
}) {
  const summary = summarizeQuotationResponses({ invites, quotes });
  const inviteByKey = new Map<string, (typeof invites)[number]>();
  for (const invite of invites) {
    const key = invite.supplierId?.trim() ? `id:${invite.supplierId.trim()}` : `name:${(invite.supplierName ?? "").trim().toLowerCase()}`;
    if (invite.status === "cancelled") continue;
    if (!inviteByKey.has(key) || invite.status === "pending") inviteByKey.set(key, invite);
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
        <p className="rounded border border-border px-3 py-2">Fornecedores convidados: {summary.invited}</p>
        <p className="rounded border border-border px-3 py-2">Fornecedores que responderam: {summary.responded}</p>
        <p className="rounded border border-border px-3 py-2">Fornecedores aguardando resposta: {summary.awaiting}</p>
      </div>
      <p className="text-sm">Respostas: {summary.progressLabel}</p>
      {summary.cancelled > 0 ? <p className="text-xs text-muted-foreground">Convites cancelados: {summary.cancelled}</p> : null}
      {summary.expired > 0 ? <p className="text-xs text-muted-foreground">Convites expirados: {summary.expired}</p> : null}

      <div className="space-y-2 rounded border border-border p-3">
        <p className="font-medium">Fornecedores aguardando resposta</p>
        {summary.awaitingSuppliers.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum convite pendente.</p>
        ) : (
          summary.awaitingSuppliers.map((row) => {
            const invite = inviteByKey.get(row.key);
            return (
              <div key={row.key} className="flex flex-col gap-2 border-b border-border py-2 last:border-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{row.supplierName}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.email ?? "Sem e-mail — convite não enviado"}
                    {" · "}
                    {formatWhen(row.invitedAt)}
                    {" · "}
                    {row.status === "expired" ? "Expirado" : "Aguardando resposta"}
                    {row.expiresAt ? ` · prazo ${formatWhen(row.expiresAt)}` : ""}
                    {" · "}
                    {awaitingDurationLabel(row.invitedAt)}
                  </p>
                </div>
                {invite ? (
                  <div className="flex flex-wrap gap-1">
                    {row.status === "pending" ? (
                      <>
                        <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => onCopy?.(invite.id)}>
                          <Copy className="mr-1 h-3.5 w-3.5" />
                          Copiar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-11"
                          disabled={!row.emailConfigured || resendInviteId === invite.id}
                          onClick={() => onResend?.(invite.id)}
                        >
                          <Mail className="mr-1 h-3.5 w-3.5" />
                          Reenviar solicitação
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => onCancel?.(invite.id)}>
                          Cancelar
                        </Button>
                      </>
                    ) : (
                      <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => onRenew?.(invite.id)}>
                        <RefreshCw className="mr-1 h-3.5 w-3.5" />
                        Novo link
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

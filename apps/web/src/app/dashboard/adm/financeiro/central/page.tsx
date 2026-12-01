"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

const LABELS: Record<string, string> = {
  draft: "Rascunhos",
  awaiting_review: "Aguardando revisão",
  awaiting_approval: "Aguardando aprovação",
  incomplete: "Cadastro incompleto",
  payments_due_today: "Pagamentos de hoje",
  payments_upcoming: "Pagamentos a vencer",
  payments_overdue: "Pagamentos vencidos",
  payments_awaiting_execution: "Aguardando execução",
  payments_partial: "Pagamentos parciais",
  payments_missing_proof: "Sem comprovante",
  receipts_due_today: "Recebimentos de hoje",
  receipts_upcoming: "Recebimentos a vencer",
  receipts_overdue: "Recebimentos vencidos",
  receipts_partial: "Recebimentos parciais",
  missing_document: "Sem documento",
  unreconciled: "Não conciliados",
  reconciliation_conflict: "Conflito de conciliação",
  omie_conflict: "Conflitos Omie",
  omie_incomplete: "Omie incompleto",
  recurrence_due: "Recorrências a gerar",
  recurrence_overdue: "Recorrências atrasadas",
};

type Summary = {
  readiness: { state: string; message: string } | null;
  counts: Record<string, number>;
  items: Record<string, Array<{ id: string; descricao: string; dueDate: string; tipo: string }>>;
};

export default function CentralTrabalhoPage() {
  const { tenantId } = useFinanceiroTenant();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!tenantId) return;
    const res = await api.get<Summary>(`/financeiro/central?tenantId=${encodeURIComponent(tenantId)}`);
    setData(res.data);
  }, [tenantId]);

  useEffect(() => {
    void load().catch((e) => setError(extractFinanceError(e)));
  }, [load]);

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;
  if (error) return <p className="text-sm text-red-400">{error}</p>;
  if (!data) return null;
  if (data.readiness && (data.readiness.state === "accounts" || data.readiness.state === "company" || data.readiness.state === "permission")) {
    return <p className="text-sm text-muted-foreground">{data.readiness.message}</p>;
  }

  const keys = Object.keys(LABELS);

  return (
    <div className="space-y-4">
      {data.readiness ? <p className="text-sm text-muted-foreground">{data.readiness.message}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {keys.map((key) => (
          <Card key={key}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{LABELS[key]}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-2xl font-semibold tabular-nums text-foreground">{data.counts[key] ?? 0}</p>
              {(data.items[key] ?? []).slice(0, 5).map((item) => (
                <Link
                  key={`${key}-${item.id}`}
                  href={
                    item.tipo === "recorrencia"
                      ? "/dashboard/adm/financeiro/recorrencias"
                      : `/dashboard/adm/financeiro/lancamentos/${item.id}`
                  }
                  className="block text-xs text-primary hover:underline"
                >
                  {item.descricao} · {item.dueDate}
                </Link>
              ))}
              {(data.counts[key] ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum registro.</p>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

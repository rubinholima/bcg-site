"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { NativeSelectField } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";

type OmieConnectionStatus = {
  configured?: boolean;
  ok?: boolean;
  message?: string;
  lastSuccessfulSyncAt?: string | null;
  lastSyncAttemptAt?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string | null;
};

type SyncBatch = {
  id: string;
  status: string;
  syncType: string;
  recordsRead: number;
  recordsNew: number;
  recordsUpdated: number;
  startedAt: string;
};

export default function FinanceiroOmiePage() {
  const { tenantId, tenant } = useFinanceiroTenant();
  const [status, setStatus] = useState<OmieConnectionStatus | null>(null);
  const [batches, setBatches] = useState<SyncBatch[]>([]);
  const [syncType, setSyncType] = useState("both");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [resume, setResume] = useState(false);
  const [resource, setResource] = useState("account");
  const [coverage, setCoverage] = useState<Array<{ resourceType: string; status: string; nextPage: number | null; pagesProcessed: number; recordsReceived: number; lastError: string | null }>>([]);
  const [previewCounts, setPreviewCounts] = useState<Record<string, number> | null>(null);
  const [incompleteSettlements, setIncompleteSettlements] = useState<number | null>(null);
  const [catalogRows, setCatalogRows] = useState<Array<{ externalId: string; name: string | null; mapped: boolean }>>([]);
  const [targets, setTargets] = useState<Array<{ id: string; name: string }>>([]);
  const [targetId, setTargetId] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const [st, bt, cov, settlements] = await Promise.all([
      api.get<OmieConnectionStatus>(`/financeiro/omie/conexao?tenantId=${encodeURIComponent(tenantId)}`),
      api.get<SyncBatch[]>(`/financeiro/omie/sincronizacao/lotes?tenantId=${encodeURIComponent(tenantId)}`),
      api.get<Array<{ resourceType: string; status: string; nextPage: number | null; pagesProcessed: number; recordsReceived: number; lastError: string | null }>>(`/financeiro/omie/cobertura?tenantId=${encodeURIComponent(tenantId)}`),
      api.get<{ incomplete: number }>(`/financeiro/omie/liquidacoes?tenantId=${encodeURIComponent(tenantId)}`),
    ]);
    setStatus(st.data);
    setBatches(Array.isArray(bt.data) ? bt.data : []);
    setCoverage(Array.isArray(cov.data) ? cov.data : []);
    setIncompleteSettlements(settlements.data?.incomplete ?? 0);
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runSync() {
    setLoading(true);
    try {
      const result = await api.post<{ status?: string }>("/financeiro/omie/sincronizar", {
        tenantId,
        syncType,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        resume,
      });
      await load();
      setFeedback({
        title: result.data?.status === "PARTIAL" ? "Sincronização parcial" : "Sincronização concluída",
        message: result.data?.status === "PARTIAL"
          ? "O lote terminou antes do fim da Omie. Retome para continuar de onde parou."
          : "Leitura Omie → CUP360 finalizada (somente leitura).",
      });
    } catch (e) {
      setFeedback({ title: "Falha na sincronização", message: e instanceof Error ? e.message : "Erro." });
    } finally {
      setLoading(false);
    }
  }

  async function syncResource() {
    setLoading(true);
    try {
      const result = await api.post<{ status: string; nextPage: number | null; received: number; lastError: string | null }>("/financeiro/omie/catalogo/sincronizar", {
        tenantId,
        resource,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        resume,
      });
      await load();
      setFeedback({
        title: result.data.status === "partial" || result.data.status === "failed" ? "Catálogo parcial" : "Catálogo lido",
        message: `${resource}: ${result.data.status}. Recebidos ${result.data.received}. Próxima página ${result.data.nextPage ?? "—"}.${result.data.lastError ? ` ${result.data.lastError}` : ""}`,
      });
    } catch (e) {
      setFeedback({ title: "Falha no catálogo", message: e instanceof Error ? e.message : "Erro." });
    } finally {
      setLoading(false);
    }
  }

  async function loadPreview() {
    const result = await api.get<{ counts: Record<string, number>; total: number }>(`/financeiro/omie/previsao?tenantId=${encodeURIComponent(tenantId)}`);
    setPreviewCounts(result.data.counts ?? {});
  }

  async function loadCatalog() {
    const result = await api.get<{ items: Array<{ externalId: string; name: string | null }>; mappings: Array<{ omieKey: string; confirmed: boolean }> }>(
      `/financeiro/omie/catalogo?tenantId=${encodeURIComponent(tenantId)}&resource=${encodeURIComponent(resource)}`,
    );
    const mapped = new Set((result.data.mappings ?? []).filter((item) => item.confirmed).map((item) => item.omieKey));
    setCatalogRows((result.data.items ?? []).map((item) => ({ externalId: item.externalId, name: item.name, mapped: mapped.has(item.externalId) })));
    if (resource === "account" || resource === "category") {
      const path = resource === "account" ? "contas" : "categorias";
      const canonical = await api.get<Array<{ id: string; name: string }>>(`/financeiro/${path}?tenantId=${encodeURIComponent(tenantId)}`);
      setTargets(Array.isArray(canonical.data) ? canonical.data : []);
    } else {
      setTargets([]);
    }
  }

  async function linkSelected(externalId: string) {
    if (!targetId) {
      setFeedback({ title: "Vínculo", message: "Selecione o cadastro canônico." });
      return;
    }
    const mappingKind = resource === "category" ? "category" : "account";
    await api.post("/financeiro/omie/mapeamento", { tenantId, mappingKind, omieKey: externalId, targetId });
    await loadCatalog();
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Omie — leitura</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">
            Omie permanece o sistema operacional diário. CUP360 espelha títulos para reconciliação — sem escrita no Omie (
            {tenant?.name ?? "empresa"}).
          </p>
          {status ? (
            <div className="rounded-md border border-border/50 p-3 text-foreground space-y-1">
              <p>Configurado: {status.configured ? "Sim" : "Não"}</p>
              <p>Conexão: {status.ok ? "OK" : status.configured ? "Erro" : "—"}</p>
              {status.message ? <p className="text-muted-foreground">{status.message}</p> : null}
              <p className="text-xs text-muted-foreground">
                Última sync OK: {status.lastSuccessfulSyncAt ? new Date(status.lastSuccessfulSyncAt).toLocaleString("pt-BR") : "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                Última tentativa: {status.lastSyncAttemptAt ? new Date(status.lastSyncAttemptAt).toLocaleString("pt-BR") : "—"}
              </p>
            </div>
          ) : null}
          <Link href={`/dashboard/adm/financeiro/omie/reconciliacao?tenantId=${encodeURIComponent(tenantId)}`} className="text-sm text-violet-400 underline">
            Abrir reconciliação Omie
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sincronizar Omie</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <NativeSelectField
            value={syncType}
            onChange={(e) => setSyncType(e.target.value)}
            placeholder="Tipo"
            options={[
              { value: "both", label: "AP + AR" },
              { value: "ap", label: "Contas a pagar" },
              { value: "ar", label: "Contas a receber" },
            ]}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="omie-from">De</Label>
              <Input
                id="omie-from"
                type="date"
                className="text-foreground"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="omie-to">Até</Label>
              <Input
                id="omie-to"
                type="date"
                className="text-foreground"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={resume} onChange={(e) => setResume(e.target.checked)} />
            Retomar do checkpoint
          </label>
          <Button type="button" disabled={loading || !status?.configured} onClick={() => void runSync()}>
            <RefreshCw className="mr-1 h-4 w-4" />
            Sincronizar (somente leitura)
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Catálogos, liquidações e prévia</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">Liquidações sem valor verificado: {incompleteSettlements ?? "—"}</p>
          <NativeSelectField
            value={resource}
            onChange={(e) => setResource(e.target.value)}
            placeholder="Recurso"
            options={[
              { value: "account", label: "Contas financeiras" },
              { value: "category", label: "Categorias" },
              { value: "participant", label: "Fornecedores e clientes" },
              { value: "department", label: "Departamentos" },
              { value: "project", label: "Projetos" },
              { value: "movement", label: "Liquidações" },
            ]}
          />
          <Button type="button" disabled={loading || !status?.configured} onClick={() => void syncResource()}>
            Sincronizar recurso
          </Button>
          <div className="space-y-1 text-xs">
            {coverage.map((item) => (
              <p key={item.resourceType}>
                {item.resourceType}: {item.status} · páginas {item.pagesProcessed} · recebidos {item.recordsReceived} · próxima {item.nextPage ?? "—"}
                {item.lastError ? ` · ${item.lastError}` : ""}
              </p>
            ))}
          </div>
          <Button type="button" variant="outline" onClick={() => void loadPreview()}>
            Prévia da integração canônica
          </Button>
          {previewCounts ? (
            <p className="text-xs text-foreground">
              {Object.entries(previewCounts).map(([key, value]) => `${key}: ${value}`).join(" · ") || "Nenhum espelho."}
            </p>
          ) : null}
          <Button type="button" variant="outline" onClick={() => void loadCatalog()}>
            Ver catálogo e mapeamentos
          </Button>
          {targets.length ? (
            <NativeSelectField
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="Cadastro canônico"
              options={targets.map((item) => ({ value: item.id, label: item.name }))}
            />
          ) : null}
          <div className="space-y-1 text-xs">
            {catalogRows.slice(0, 20).map((item) => (
              <p key={item.externalId} className="flex items-center justify-between gap-2">
                <span>{item.name ?? "Sem nome"} · {item.mapped ? "mapeado" : "pendente"}</span>
                {targets.length ? (
                  <Button type="button" variant="outline" className="h-8" onClick={() => void linkSelected(item.externalId)}>
                    Vincular
                  </Button>
                ) : null}
              </p>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Lotes de sincronização</CardTitle>
        </CardHeader>
        <CardContent className="text-sm space-y-2">
          {batches.slice(0, 10).map((b) => (
            <p key={b.id} className="text-xs border-b border-zinc-800 pb-1">
              {b.status} · {b.syncType} · lidos {b.recordsRead} · novos {b.recordsNew} · atualizados {b.recordsUpdated}
            </p>
          ))}
          {!batches.length ? <p className="text-muted-foreground text-xs">Nenhum lote ainda.</p> : null}
        </CardContent>
      </Card>

      <FeedbackModal
        open={Boolean(feedback)}
        onOpenChange={() => setFeedback(null)}
        title={feedback?.title ?? ""}
        message={feedback?.message ?? ""}
      />
    </div>
  );
}

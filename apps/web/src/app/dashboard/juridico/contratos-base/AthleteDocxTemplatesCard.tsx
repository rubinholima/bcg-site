"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";

type Draft = { code: string; name: string; instrumentKind: string };
type Pending = { instrumentKind: string; clubModel: string; reason: string };
type Row = { id: string; name: string; approvalStatus: string; instrumentKind: string };

export function AthleteDocxTemplatesCard({ tenantId }: { tenantId: string }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [code, setCode] = useState("");
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  async function load() {
    const catalog = await api.get<{ drafts: Draft[]; pending: Pending[] }>("/athlete-legal-templates/catalog");
    setDrafts(catalog.data.drafts ?? []);
    setPending(catalog.data.pending ?? []);
    if (!tenantId) return;
    const list = await api.get<Row[]>(`/tenants/${tenantId}/athlete-legal-templates`);
    setRows(list.data ?? []);
  }

  useEffect(() => {
    void load().catch(() => undefined);
  }, [tenantId]);

  async function importDraft() {
    if (!tenantId || !code) return;
    try {
      await api.post(`/tenants/${tenantId}/athlete-legal-templates/import`, { code });
      setFeedback({ title: "Modelo", message: "Rascunho importado. A aprovação continua com o Jurídico." });
      await load();
    } catch (error) {
      setFeedback({ title: "Modelo", message: error instanceof Error ? error.message : "Não foi possível importar." });
    }
  }

  async function approve(id: string) {
    try {
      await api.post(`/tenants/${tenantId}/athlete-legal-templates/${id}/approve-docx`);
      setFeedback({ title: "Modelo", message: "Modelo aprovado." });
      await load();
    } catch (error) {
      setFeedback({ title: "Modelo", message: error instanceof Error ? error.message : "Não foi possível aprovar." });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Modelos DOCX do atleta</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <NativeSelect value={code} onChange={(e) => setCode(e.target.value)} className="min-h-11 flex-1 text-foreground">
            <option value="">Rascunho de referência</option>
            {drafts.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
          </NativeSelect>
          <Button type="button" className="min-h-11" disabled={!tenantId || !code} onClick={() => void importDraft()}>Importar rascunho</Button>
        </div>
        {rows.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{row.name} · {row.approvalStatus}</span>
            {row.approvalStatus !== "approved" ? (
              <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => void approve(row.id)}>Aprovar</Button>
            ) : null}
          </div>
        ))}
        {pending.map((item) => (
          <p key={`${item.clubModel}-${item.instrumentKind}`} className="text-sm text-muted-foreground">{item.clubModel} · {item.instrumentKind} · pendente</p>
        ))}
      </CardContent>
      <FeedbackModal open={!!feedback} title={feedback?.title ?? ""} message={feedback?.message ?? ""} onOpenChange={() => setFeedback(null)} />
    </Card>
  );
}

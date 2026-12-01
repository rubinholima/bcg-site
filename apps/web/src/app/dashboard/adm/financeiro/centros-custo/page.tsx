"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

type Center = {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  active: boolean;
  transactionCount: number;
  department?: { name: string } | null;
};

export default function CentrosCustoPage() {
  const { tenantId } = useFinanceiroTenant();
  const [rows, setRows] = useState<Center[]>([]);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId });
    if (search.trim()) params.set("search", search.trim());
    if (active) params.set("active", active);
    const { data } = await api.get<Center[]>(`/financeiro/centros-custo?${params.toString()}`);
    setRows(Array.isArray(data) ? data : []);
  }, [tenantId, search, active]);

  useEffect(() => {
    void load().catch((e) => setFeedback({ title: "Erro", message: extractFinanceError(e) }));
  }, [load]);

  async function create() {
    try {
      await api.post("/financeiro/centros-custo", {
        tenantId,
        code,
        name,
        parentId: parentId || undefined,
      });
      setCode("");
      setName("");
      setParentId("");
      await load();
    } catch (e) {
      setFeedback({ title: "Erro", message: extractFinanceError(e) });
    }
  }

  async function toggle(row: Center) {
    try {
      await api.patch(`/financeiro/centros-custo/${row.id}`, { tenantId, active: !row.active });
      await load();
    } catch (e) {
      setFeedback({ title: "Erro", message: extractFinanceError(e) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  const byParent = new Map(rows.map((row) => [row.id, row]));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Centros de custo</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Busca</Label>
            <Input className="text-foreground" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <Label>Situação</Label>
            <NativeSelect value={active} onChange={(e) => setActive(e.target.value)}>
              <option value="">Todas</option>
              <option value="true">Ativos</option>
              <option value="false">Inativos</option>
            </NativeSelect>
          </div>
          <div>
            <Label>Código</Label>
            <Input className="text-foreground" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
          <div>
            <Label>Nome</Label>
            <Input className="text-foreground" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label>Centro pai</Label>
            <NativeSelect value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Nenhum</option>
              {rows.filter((row) => row.active).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.code} — {row.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex items-end">
            <Button type="button" onClick={() => void create()} disabled={!code.trim() || !name.trim()}>
              Criar
            </Button>
          </div>
        </CardContent>
      </Card>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum centro de custo configurado.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.id} className="flex flex-col gap-1 rounded-md border border-border/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {row.parentId ? "↳ " : ""}
                  {row.code} — {row.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {row.department?.name ?? "Sem departamento"} · {byParent.get(row.parentId ?? "")?.code ?? "Raiz"} ·{" "}
                  {row.transactionCount} rateio(s) · {row.active ? "Ativo" : "Inativo"}
                </p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => void toggle(row)}>
                {row.active ? "Desativar" : "Ativar"}
              </Button>
            </div>
          ))}
        </div>
      )}
      <FeedbackModal open={Boolean(feedback)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} onOpenChange={(open) => { if (!open) setFeedback(null); }} />
    </div>
  );
}

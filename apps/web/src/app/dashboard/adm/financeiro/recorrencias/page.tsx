"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";
import { FinanceAllocationEditor, type AllocationRow } from "../finance-allocation-editor";

type Template = {
  id: string;
  descricao: string;
  amount: number;
  frequency: string;
  status: string;
  tipo: string;
  nextOccurrenceDate: string | null;
  preview: string[];
  automaticSchedulerEnabled: boolean;
  occurrences: Array<{ id: string; dueDate: string; status: string; financeiroLancamentoId: string | null }>;
};

const FREQUENCIES = [
  ["weekly", "Semanal"],
  ["biweekly", "Quinzenal"],
  ["monthly", "Mensal"],
  ["bimonthly", "Bimestral"],
  ["quarterly", "Trimestral"],
  ["semiannual", "Semestral"],
  ["annual", "Anual"],
];

export default function RecorrenciasPage() {
  const { tenantId } = useFinanceiroTenant();
  const [rows, setRows] = useState<Template[]>([]);
  const [status, setStatus] = useState("");
  const [frequency, setFrequency] = useState("monthly");
  const [listFrequency, setListFrequency] = useState("");
  const [search, setSearch] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [amount, setAmount] = useState("");
  const [startDate, setStartDate] = useState("");
  const [tipo, setTipo] = useState("pagar");
  const [throughDate, setThroughDate] = useState("");
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [centers, setCenters] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [allocations, setAllocations] = useState<AllocationRow[]>([]);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId });
    if (status) params.set("status", status);
    if (listFrequency) params.set("frequency", listFrequency);
    if (search.trim()) params.set("search", search.trim());
    if (supplierId) params.set("supplierId", supplierId);
    if (categoryId) params.set("financeCategoryId", categoryId);
    if (costCenterId) params.set("costCenterId", costCenterId);
    const { data } = await api.get<Template[]>(`/financeiro/recorrencias?${params.toString()}`);
    setRows(Array.isArray(data) ? data : []);
  }, [tenantId, status, listFrequency, search, supplierId, categoryId, costCenterId]);

  useEffect(() => {
    void load().catch((e) => setFeedback({ title: "Erro", message: extractFinanceError(e) }));
  }, [load]);

  useEffect(() => {
    if (!tenantId) return;
    void Promise.all([
      api.get<Array<{ id: string; name: string }>>(`/compras/suppliers?tenantId=${encodeURIComponent(tenantId)}`),
      api.get<Array<{ id: string; name: string }>>(`/financeiro/categorias?tenantId=${tenantId}&activeOnly=true`),
      api.get<Array<{ id: string; code: string; name: string }>>(`/financeiro/centros-custo?tenantId=${tenantId}&active=true`),
    ])
      .then(([sup, cat, cc]) => {
        setSuppliers(Array.isArray(sup.data) ? sup.data : []);
        setCategories(Array.isArray(cat.data) ? cat.data : []);
        setCenters(Array.isArray(cc.data) ? cc.data : []);
      })
      .catch(() => undefined);
  }, [tenantId]);

  async function create() {
    try {
      await api.post("/financeiro/recorrencias", {
        tenantId,
        tipo,
        descricao,
        amount: Number(amount.replace(",", ".")),
        frequency,
        startDate,
        supplierId: tipo === "pagar" && supplierId ? supplierId : undefined,
        financeCategoryId: categoryId || undefined,
        costCenterId: costCenterId || allocations.find((row) => row.costCenterId)?.costCenterId,
        allocationJson: allocations.filter((row) => row.costCenterId || row.financeCategoryId || row.amount || row.percent),
      });
      setDescricao("");
      setAmount("");
      await load();
    } catch (e) {
      setFeedback({ title: "Erro", message: extractFinanceError(e) });
    }
  }

  async function setState(id: string, next: "active" | "paused" | "ended") {
    try {
      await api.patch(`/financeiro/recorrencias/${id}`, { tenantId, status: next });
      await load();
    } catch (e) {
      setFeedback({ title: "Erro", message: extractFinanceError(e) });
    }
  }

  async function generate(id: string) {
    if (!throughDate) {
      setFeedback({ title: "Data", message: "Informe até qual data gerar." });
      return;
    }
    try {
      const { data } = await api.post<{ createdCount: number }>(`/financeiro/recorrencias/${id}/gerar`, {
        tenantId,
        throughDate,
      });
      setFeedback({
        title: "Geração manual",
        message: `${data.createdCount} obrigação(ões) gerada(s). Nenhuma baixa foi feita. A geração automática continua desligada.`,
      });
      await load();
    } catch (e) {
      setFeedback({ title: "Erro", message: extractFinanceError(e) });
    }
  }

  if (!tenantId) return <p className="text-sm text-muted-foreground">Nenhuma empresa autorizada.</p>;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recorrências</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <p className="sm:col-span-2 lg:col-span-3 text-xs text-muted-foreground">
            O modelo não é despesa até a ocorrência ser gerada. A geração automática está desligada.
          </p>
          <div>
            <Label>Descrição</Label>
            <Input className="text-foreground" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          </div>
          <div>
            <Label>Valor</Label>
            <Input className="text-foreground" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label>Início</Label>
            <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <Label>Tipo</Label>
            <NativeSelect value={tipo} onChange={(e) => setTipo(e.target.value)}>
              <option value="pagar">Despesa / a pagar</option>
              <option value="receber">Receita / a receber</option>
            </NativeSelect>
          </div>
          <div>
            <Label>Frequência do modelo</Label>
            <NativeSelect value={frequency} onChange={(e) => setFrequency(e.target.value)}>
              {FREQUENCIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label>Fornecedor</Label>
            <NativeSelect value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Todos / nenhum</option>
              {suppliers.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label>Categoria</Label>
            <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Todas / nenhuma</option>
              {categories.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label>Centro de custo</Label>
            <NativeSelect value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)}>
              <option value="">Todos / nenhum</option>
              {centers.map((row) => (
                <option key={row.id} value={row.id}>{row.code} · {row.name}</option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label>Busca</Label>
            <Input className="text-foreground" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <Label>Frequência da lista</Label>
            <NativeSelect value={listFrequency} onChange={(e) => setListFrequency(e.target.value)}>
              <option value="">Todas</option>
              {FREQUENCIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </NativeSelect>
          </div>
          <div>
            <Label>Situação</Label>
            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todas</option>
              <option value="active">Ativas</option>
              <option value="paused">Pausadas</option>
              <option value="ended">Encerradas</option>
            </NativeSelect>
          </div>
          <div>
            <Label>Gerar até</Label>
            <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={throughDate} onChange={(e) => setThroughDate(e.target.value)} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <FinanceAllocationEditor
              documentTotal={Number(amount.replace(",", ".")) || 0}
              categories={categories.map((row) => ({ ...row, parentId: null }))}
              costCenters={centers}
              onChange={setAllocations}
            />
          </div>
          <div className="flex items-end">
            <Button type="button" onClick={() => void create()} disabled={!descricao.trim() || !amount || !startDate}>
              Criar modelo
            </Button>
          </div>
        </CardContent>
      </Card>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma recorrência.</p> : null}
      {rows.map((row) => (
        <Card key={row.id}>
          <CardHeader>
            <CardTitle className="text-base">{row.descricao}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="text-muted-foreground">
              Modelo · {row.tipo} · {row.frequency} · {row.status} · próxima {row.nextOccurrenceDate?.slice(0, 10) ?? "—"} ·{" "}
              {row.amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
            </p>
            <p className="text-xs text-muted-foreground">Prévia: {row.preview.join(", ") || "—"}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void setState(row.id, "paused")}>Pausar</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void setState(row.id, "active")}>Retomar</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void setState(row.id, "ended")}>Encerrar</Button>
              <Button type="button" size="sm" onClick={() => void generate(row.id)}>Gerar manualmente</Button>
            </div>
            {row.occurrences.map((occ) => (
              <p key={occ.id} className="text-xs text-muted-foreground">
                {occ.dueDate.slice(0, 10)} · {occ.status}
                {occ.financeiroLancamentoId ? (
                  <>
                    {" · "}
                    <Link className="text-primary underline" href={`/dashboard/adm/financeiro/lancamentos/${occ.financeiroLancamentoId}`}>
                      obrigação gerada
                    </Link>
                  </>
                ) : (
                  " · ainda não é despesa"
                )}
              </p>
            ))}
          </CardContent>
        </Card>
      ))}
      <FeedbackModal open={Boolean(feedback)} title={feedback?.title ?? ""} message={feedback?.message ?? ""} onOpenChange={(open) => { if (!open) setFeedback(null); }} />
    </div>
  );
}

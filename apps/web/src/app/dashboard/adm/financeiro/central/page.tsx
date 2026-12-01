"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useFinanceiroTenant } from "../financeiro-tenant-shell";
import { extractFinanceError } from "../finance-api-helpers";

const QUEUE_LINKS: Record<string, string> = {
  bank_review: "/dashboard/adm/financeiro/extratos",
  rh_pending: "/dashboard/adm/financeiro/rh",
  rh_returned: "/dashboard/adm/financeiro/rh",
  unallocated: "/dashboard/adm/financeiro/centros-custo/relatorio",
  missing_opening_balance: "/dashboard/adm/financeiro/contas",
  unreconciled: "/dashboard/adm/financeiro/conciliacao-bancaria",
  reconciliation_conflict: "/dashboard/adm/financeiro/conciliacao-bancaria",
  missing_document: "/dashboard/adm/financeiro/relatorios",
};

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
  bank_review: "Extratos em revisão",
  rh_pending: "RH aguardando revisão",
  rh_returned: "RH devolvido",
  unallocated: "Sem rateio",
  missing_opening_balance: "Saldo de abertura ausente",
};

type Summary = {
  readiness: { state: string; message: string } | null;
  counts: Record<string, number>;
  items: Record<string, Array<{ id: string; descricao: string; dueDate: string; tipo: string }>>;
  page: number;
  pageSize: number;
  truncated: boolean;
};

type Account = { id: string; name: string };
type Category = { id: string; name: string };
type CostCenter = { id: string; code: string; name: string; department?: { id: string; name: string } | null };

export default function CentralTrabalhoPage() {
  const { tenantId } = useFinanceiroTenant();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [financeAccountId, setFinanceAccountId] = useState("");
  const [financeCategoryId, setFinanceCategoryId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [sort, setSort] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [responsibleUserId, setResponsibleUserId] = useState("");
  const [responsibleQuery, setResponsibleQuery] = useState("");
  const [responsibleOptions, setResponsibleOptions] = useState<Array<{ id: string; label: string }>>([]);
  const [responsibility, setResponsibility] = useState("creator");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [centers, setCenters] = useState<CostCenter[]>([]);

  useEffect(() => {
    if (!tenantId) return;
    void Promise.all([
      api.get<Account[]>(`/financeiro/contas?tenantId=${tenantId}&activeOnly=true`),
      api.get<Category[]>(`/financeiro/categorias?tenantId=${tenantId}&activeOnly=true`),
      api.get<CostCenter[]>(`/financeiro/centros-custo?tenantId=${tenantId}&active=true`),
    ])
      .then(([acc, cat, cc]) => {
        setAccounts(Array.isArray(acc.data) ? acc.data : []);
        setCategories(Array.isArray(cat.data) ? cat.data : []);
        setCenters(Array.isArray(cc.data) ? cc.data : []);
      })
      .catch(() => undefined);
  }, [tenantId]);

  const departments = useMemo(() => {
    const map = new Map<string, string>();
    for (const center of centers) {
      if (center.department?.id) map.set(center.department.id, center.department.name);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [centers]);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId, sort, page: String(page), pageSize: "8" });
    if (search.trim()) params.set("search", search.trim());
    if (status) params.set("status", status);
    if (dueFrom) params.set("dueFrom", dueFrom);
    if (dueTo) params.set("dueTo", dueTo);
    if (financeAccountId) params.set("financeAccountId", financeAccountId);
    if (financeCategoryId) params.set("financeCategoryId", financeCategoryId);
    if (costCenterId) params.set("costCenterId", costCenterId);
    if (departmentId) params.set("departmentId", departmentId);
    if (responsibleUserId.trim()) {
      params.set("responsibleUserId", responsibleUserId.trim());
      params.set("responsibility", responsibility);
    }
    const res = await api.get<Summary>(`/financeiro/central?${params.toString()}`);
    setData(res.data);
  }, [tenantId, search, status, dueFrom, dueTo, financeAccountId, financeCategoryId, costCenterId, departmentId, sort, page, responsibleUserId, responsibility]);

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
  const pageSize = data.pageSize || 8;
  const maxCount = Math.max(0, ...keys.map((key) => data.counts[key] ?? 0));
  const pageCount = Math.max(1, Math.ceil(maxCount / pageSize));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label>Busca</Label>
          <Input className="text-foreground" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} />
        </div>
        <div>
          <Label>Status</Label>
          <NativeSelect value={status} onChange={(e) => { setPage(1); setStatus(e.target.value); }}>
            <option value="">Abertos e pagos</option>
            <option value="pendente">Pendente</option>
            <option value="parcial">Parcial</option>
            <option value="pago">Pago</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Conta</Label>
          <NativeSelect value={financeAccountId} onChange={(e) => { setPage(1); setFinanceAccountId(e.target.value); }}>
            <option value="">Todas</option>
            {accounts.map((row) => (
              <option key={row.id} value={row.id}>{row.name}</option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label>Categoria</Label>
          <NativeSelect value={financeCategoryId} onChange={(e) => { setPage(1); setFinanceCategoryId(e.target.value); }}>
            <option value="">Todas</option>
            {categories.map((row) => (
              <option key={row.id} value={row.id}>{row.name}</option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label>Departamento</Label>
          <NativeSelect value={departmentId} onChange={(e) => { setPage(1); setDepartmentId(e.target.value); }}>
            <option value="">Todos</option>
            {departments.map((row) => (
              <option key={row.id} value={row.id}>{row.name}</option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label>Centro de custo</Label>
          <NativeSelect value={costCenterId} onChange={(e) => { setPage(1); setCostCenterId(e.target.value); }}>
            <option value="">Todos</option>
            {centers.map((row) => (
              <option key={row.id} value={row.id}>{row.code} · {row.name}</option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <Label>Vencimento de</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dueFrom} onChange={(e) => { setPage(1); setDueFrom(e.target.value); }} />
        </div>
        <div>
          <Label>Vencimento até</Label>
          <Input type="date" className="text-foreground [&::-webkit-datetime-edit]:text-foreground" value={dueTo} onChange={(e) => { setPage(1); setDueTo(e.target.value); }} />
        </div>
        <div>
          <Label>Responsável</Label>
          <Input className="text-foreground" value={responsibleQuery} placeholder="Buscar por nome" onChange={(e) => {
            const value = e.target.value;
            setResponsibleQuery(value);
            if (!tenantId) return;
            void api.get<Array<{ id: string; label: string }>>(`/financeiro/gestao/responsaveis?tenantId=${tenantId}&q=${encodeURIComponent(value)}`).then(({ data: rows }) => setResponsibleOptions(rows));
          }} />
          <NativeSelect value={responsibleUserId} onChange={(e) => { setPage(1); setResponsibleUserId(e.target.value); }}>
            <option value="">Todos</option>
            {responsibleOptions.map((user) => <option key={user.id} value={user.id}>{user.label}</option>)}
          </NativeSelect>
        </div>
        <div>
          <Label>Papel</Label>
          <NativeSelect value={responsibility} onChange={(e) => setResponsibility(e.target.value)}>
            <option value="creator">Quem lançou</option>
            <option value="approver">Quem aprovou</option>
            <option value="executor">Quem baixou</option>
          </NativeSelect>
        </div>
        <div>
          <Label>Ordem</Label>
          <NativeSelect value={sort} onChange={(e) => setSort(e.target.value === "desc" ? "desc" : "asc")}>
            <option value="asc">Vencimento crescente</option>
            <option value="desc">Vencimento decrescente</option>
          </NativeSelect>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
          Anterior
        </Button>
        <span className="text-xs text-muted-foreground">Página {page} de {pageCount}</span>
        <Button type="button" size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)}>
          Próxima
        </Button>
      </div>
      {data.truncated ? (
        <p className="text-sm text-amber-300">A contagem usou os 2.000 lançamentos mais próximos do filtro. Refine a busca para ver o restante.</p>
      ) : null}
      {data.readiness ? <p className="text-sm text-muted-foreground">{data.readiness.message}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {keys.map((key) => (
          <Card key={key}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{LABELS[key]}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-2xl font-semibold tabular-nums text-foreground">{data.counts[key] ?? 0}</p>
              {(data.items[key] ?? []).map((item) => (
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
              {QUEUE_LINKS[key] ? <Link href={QUEUE_LINKS[key]} className="block text-xs text-primary hover:underline">Abrir fila</Link> : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

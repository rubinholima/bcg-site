"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";

export const origins = {
  direct: "Compra direta", order: "Recebimento de pedido de compra", opening: "Saldo inicial",
  donation: "Doação", return: "Devolução", adjustment: "Ajuste de inventário", transfer: "Transferência",
};
export type Origin = keyof typeof origins;
export const statuses: Record<string, string> = {
  verified: "Compra confirmada", pending: "Pendente de conciliação", unclassified: "Sem classificação",
  classified: "Classificada", linked: "Recebimento vinculado",
};
export type Choice = { id: string; name: string };
export type Options = {
  products: (Choice & { unit: string; sku?: string })[];
  suppliers: (Choice & { status: string })[];
  departments: (Choice & { active: boolean })[];
  manage: boolean; finance: boolean; canVerify: boolean; blocked: number;
  openOrders: {
    id: string; number: string; requisition?: string; date: string; supplier: string;
    department?: string; departmentId?: string; currency: string; documents: string[]; hasQuoteDocument: boolean;
    items: { key: string; productId: string; product: string; unit: string; quantity: number;
      received: number; remaining: number; price?: number }[];
  }[];
};
export type Props = { base: string; options: Options; saved: (message: string) => void };
export const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end";
export function day(value: string) { return value.slice(0,10).split("-").reverse().join("/"); }
export function money(value?: number | string | null, currency = "BRL") {
  if (value == null || value === "") return "—";
  return currency + " " + Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function Picker({ title, rows, value, change, search, required, empty = "Selecione…", disabled }: {
  title: string; rows: Choice[]; value: string; change: (id: string) => void; search?: boolean;
  required?: boolean; empty?: string; disabled?: boolean;
}) {
  const [term, setTerm] = useState("");
  const list = rows.filter((r) => r.id === value || r.name.toLocaleLowerCase("pt-BR").includes(term.trim().toLocaleLowerCase("pt-BR")));
  return <div className="min-w-0 space-y-1">
    <div className="text-sm font-medium">{title}{required ? " *" : ""}</div>
    {search && <Input aria-label={"Buscar " + title} placeholder="Buscar…" value={term} disabled={disabled}
      onChange={(e) => setTerm(e.target.value)} />}
    <NativeSelect aria-label={title} required={required} disabled={disabled} value={value}
      onChange={(e) => { change(e.target.value); setTerm(""); }}>
      <option value="">{empty}</option>
      {list.map((r) => <option value={r.id} key={r.id}>{r.name}</option>)}
    </NativeSelect>
  </div>;
}

export function Evidence({ base, change }: { base: string; change: (id: string) => void }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <label className="block space-y-1 text-sm">Comprovante (PDF, PNG ou JPEG, até 5 MB)
    <Input type="file" accept="application/pdf,image/png,image/jpeg" disabled={busy} onChange={async (e) => {
      const file = e.target.files?.[0];
      change(""); setMessage("");
      if (!file) return;
      const body = new FormData();
      body.set("file", file);
      setBusy(true);
      try {
        const { data } = await api.postForm<{ id: string }>(base + "/evidence", body);
        if (!data.id) throw new Error();
        change(data.id);
      } catch { setMessage("Falha ao anexar. Selecione o arquivo novamente ou limpe o campo."); }
      finally { setBusy(false); }
    }} />
    {(busy || message) && <span role="alert" className="text-amber-300">{busy ? "Enviando…" : message}
      <input className="sr-only" required value="" onChange={() => {}} aria-label="Anexo pendente" /></span>}
  </label>;
}

export function Obligation({ base, supplierId, value, change, required }: {
  base: string; supplierId: string; value: string; change: (id: string) => void; required?: boolean;
}) {
  const [rows, setRows] = useState<Choice[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]); setError(false);
    if (supplierId) api.get<(Choice & { descricao: string; documentNumber?: string; currency: string; valor: string; dueDate: string })[]>(
      base + "/obligations?supplierId=" + encodeURIComponent(supplierId), { signal: controller.signal },
    ).then(({ data }) => setRows(data.map((r) => ({ id: r.id,
      name: [r.documentNumber, r.descricao, day(r.dueDate), money(r.valor, r.currency)].filter(Boolean).join(" · "),
    })))).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [base, supplierId]);
  return <Picker title="Obrigação aprovada" rows={rows} search required={required} value={value} change={change}
    empty={error ? "Falha ao carregar" : rows.length ? "Selecione…" : "Nenhuma disponível"} />;
}

"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { day, money, Picker, statuses, type Choice } from "../../../estoque/inventory-fields";
import { useFinanceiroTenant } from "../../financeiro-tenant-shell";

type Entry = {
  id: string; version: string; status: string; historical: boolean; purchasedOn: string; receivedOn: string;
  supplier: string; department: string; invoiceNumber?: string; invoiceSeries?: string; currency: string;
  total: string | null; operator: string; own: boolean; hasEvidence: boolean; issue?: string;
  items: { product: string; quantity: number; unit: string; department: string; unitPrice: string | null }[];
};
type Expense = { id: string; descricao: string; documentNumber?: string; dueDate: string; valor: string; currency: string };

export default function PurchaseQueuePage() {
  const { tenantId } = useFinanceiroTenant();
  return <Queue key={tenantId} base={"/compras/inventory-entries/" + encodeURIComponent(tenantId)} />;
}

function Queue({ base }: { base: string }) {
  const [rows, setRows] = useState<Entry[]>([]);
  const [selected, setSelected] = useState("");
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const entry = rows.find((r) => r.id === selected);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]); setSelected(""); setLoading(true); setError("");
    api.get<Entry[]>(base + "/reconciliation", { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setRows(data);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Falha ao consultar a fila.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, base]);

  return <Card>
    <CardHeader><CardTitle>Compras aguardando conciliação</CardTitle></CardHeader>
    <CardContent className="space-y-4 text-sm">
      <p>A conciliação vincula uma obrigação aprovada à compra direta. Não altera saldos nem realiza pagamento.</p>
      <Button variant="outline" disabled={busy || loading} onClick={() => refresh(revision + 1)}>Atualizar fila</Button>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="text-red-400">{error}</p>}
      {loading ? <p role="status">Carregando compras…</p> : !error && !rows.length ? <p>Nenhuma compra pendente nesta empresa.</p> : null}
      {!!rows.length && <Picker search disabled={busy} title={"Compras pendentes (" + rows.length + ")"}
        rows={rows.map((r) => ({ id: r.id, name: [day(r.receivedOn), r.supplier, r.invoiceNumber, r.department,
          money(r.total,r.currency), r.operator, ...r.items.map((i) => i.product)].filter(Boolean).join(" · ") }))}
        value={selected} change={(id) => { setSelected(id); setNotice(""); }} />}
      {entry && <Review key={entry.id} entry={entry} path={base + "/" + entry.id} busy={busy} setBusy={setBusy}
        saved={(message) => { setNotice(message); setRows([]); refresh(revision + 1); }} />}
    </CardContent>
  </Card>;
}

function Review({ entry: e, path, busy, setBusy, saved }: {
  entry: Entry; path: string; busy: boolean; setBusy: (v: boolean) => void; saved: (message: string) => void;
}) {
  const [expenses, setExpenses] = useState<Choice[]>();
  const [financeId, setFinanceId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const eligible = !e.own && !e.issue && e.hasEvidence;
  useEffect(() => {
    if (!eligible) return;
    const c = new AbortController();
    api.get<Expense[]>(path + "/obligations?version=" + encodeURIComponent(e.version), { signal: c.signal })
      .then(({ data }) => setExpenses(data.map((r) => ({ id: r.id, name: [
        r.documentNumber, r.descricao, day(r.dueDate), money(r.valor,r.currency),
      ].filter(Boolean).join(" · ") }))))
      .catch(() => { if (!c.signal.aborted) { setExpenses([]); setError("Falha ao consultar obrigações. Atualize a fila."); } });
    return () => c.abort();
  }, [eligible, e.version, path]);

  async function decide(action: "verify" | "return") {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await api.post(path + "/" + action, { version: e.version, ...(action === "verify" ? { financeId } : { reason }) });
      saved(action === "verify" ? "Compra conciliada com a obrigação aprovada." : "Compra devolvida ao estoque para correção.");
    } catch (err) { setError(err instanceof Error ? err.message : "Não foi possível concluir a operação."); }
    finally { setBusy(false); }
  }

  return <section className="space-y-3 rounded-md border p-4">
    <h2 className="font-semibold">{e.supplier} · {e.department} · {statuses[e.status]}</h2>
    <p>{e.historical ? "Compra direta histórica" : "Compra direta"} · {day(e.purchasedOn)} · Recebida em {day(e.receivedOn)} por {e.operator}</p>
    <p>Nota fiscal · {[e.invoiceNumber, e.invoiceSeries].filter(Boolean).join("/") || "Não informada"}</p>
    <div className="overflow-auto"><table className="w-full text-left">
      <thead><tr>{["Produto", "Departamento", "Quantidade", "Preço unitário"].map((h) => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
      <tbody>{e.items.map((i,index) => <tr key={index} className="border-t [&>td]:p-2">
        <td>{i.product}</td><td>{i.department}</td><td>{i.quantity} {i.unit}</td><td>{money(i.unitPrice,e.currency)}</td>
      </tr>)}</tbody>
    </table></div>
    <p className="font-semibold">Total · {money(e.total,e.currency)}</p>
    {e.hasEvidence ? <a className="block underline" href={"/api" + path + "/document"}>Abrir comprovante</a> :
      <p className="text-amber-400">Esta compra aguarda documentação para conciliação.</p>}
    {e.issue && <p className="text-amber-400">{e.issue}</p>}
    {e.own ? <p>Você registrou esta entrada. A conciliação deve ser realizada por outro usuário autorizado.</p> :
      <fieldset disabled={busy} className="space-y-3">
        {eligible && <><Picker search title="Obrigação aprovada" value={financeId} change={setFinanceId} rows={expenses ?? []}
          empty={!expenses ? "Consultando…" : expenses.length ? "Selecione…" : "Nenhuma obrigação elegível"} />
          <Button disabled={!financeId || !!reason.trim()} onClick={() => decide("verify")}>Confirmar conciliação</Button></>}
        <label className="block">Justificativa para devolver ao estoque
          <Input maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <Button variant="outline" disabled={!reason.trim()} onClick={() => decide("return")}>Devolver para correção</Button>
      </fieldset>}
    {error && <p role="alert" className="text-red-400">{error}</p>}
  </section>;
}

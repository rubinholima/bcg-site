"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { day, Evidence, grid, money, origins, Picker, statuses, type Origin, type Props } from "./inventory-fields";

type Movement = {
  id: string; entryId?: string; version: string; date: string; origin: string; status: string; historical: boolean;
  product: string; unit: string; quantity: number; currency: string; unitPrice?: string; total?: string;
  department?: string; departmentId?: string; supplier?: string; supplierId?: string; notes?: string;
  invoice?: string; series?: string; operator?: string; order?: string; evidenceId?: string; feedback?: string;
  source?: string; reason?: string; canCorrect: boolean;
};
const actions: Record<string,string> = {
  purchase_returned: "Devolvida para correção", purchase_corrected: "Documentação corrigida",
  inventory_entry: "Entrada ou transferência", classified: "Classificação", classification_corrected: "Correção", purchase_verified: "Compra conciliada",
};
const label = (o: string) => origins[o as Origin] || ({ purchase: "Compra", withdrawal: "Saída", requisition: "Consumo", unclassified: "Sem classificação" } as Record<string,string>)[o] || o;
const initial = { from: "", to: "", productId: "", departmentId: "", supplierId: "", status: "" };

export function InventoryHistory({ base, options, saved, historical }: Props & { historical: boolean }) {
  const [filters, setFilters] = useState({ ...initial, status: historical ? "unclassified" : "" });
  const [rows, setRows] = useState<Movement[]>([]);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState("");
  const [supplier, setSupplier] = useState("");
  const [department, setDepartment] = useState("");
  const [reason, setReason] = useState("");
  const [invoice, setInvoice] = useState("");
  const [series, setSeries] = useState("");
  const [evidence, setEvidence] = useState("");
  const [previewId, setPreviewId] = useState("");
  const preview = !!previewId;
  const [batch] = useState(() => crypto.randomUUID());
  const [correction, setCorrection] = useState<Movement>();
  const [documentRows, setDocumentRows] = useState<Movement[]>([]);
  const [trail, setTrail] = useState<{ product: string; events: { createdAt: string; actorName: string; action: string;
    metadata?: { before?: { origin?: string }; after?: { origin?: string; reason?: string } } }[] }>();
  useEffect(() => {
    const c = new AbortController();
    setError(""); setRows([]); setPage(0); setSelected([]); setCorrection(undefined); setTrail(undefined); setPreviewId("");
    if (filters.from && filters.to && filters.from > filters.to) {
      setError("Período inválido."); setLoading(false); return;
    }
    setLoading(true);
    const q = new URLSearchParams({ ...filters, historical: historical ? "1" : "0" });
    api.get<Movement[]>(base + "/history?" + q, { signal: c.signal }).then(({ data }) => {
      if (!Array.isArray(data)) throw new Error();
      if (!c.signal.aborted) setRows(data);
    }).catch(() => { if (!c.signal.aborted) setError("Falha ao consultar movimentações."); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [base, historical, filters]);

  function select(next: Movement[]) {
    const one = next.length === 1 ? next[0] : null;
    setSelected(next); setCorrection(undefined); setError(""); setEvidence(""); setPreviewId(""); setReason("");
    setOrigin(one && one.origin in origins ? one.origin : ""); setSupplier(one?.supplierId || "");
    setDepartment(one?.departmentId || ""); setInvoice(one?.invoice || ""); setSeries(one?.series || "");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (correction) {
        await api.post(base + "/" + correction.entryId + "/correct", { version: correction.version, reason,
          invoiceNumber: invoice, invoiceSeries: series, evidenceId: evidence || undefined });
        saved("Documentação reenviada para conciliação. O saldo foi preservado.");
      } else {
        const { data } = await api.post<{ count: number; confirmed: boolean; previewId: string }>(base + "/classify", {
          requestKey: batch, previewId: previewId || undefined, selection: selected.map(({ id, version }) => ({ id, version })),
          origin, reason, supplierId: supplier || undefined, departmentId: department || undefined,
          invoiceNumber: invoice || undefined, invoiceSeries: series || undefined, evidenceId: evidence || undefined, confirmed: preview,
        });
        if (data.count !== selected.length) throw new Error("Seleção divergente.");
        if (!preview) setPreviewId(data.previewId);
        else saved("Movimentos classificados (" + data.count + "). O saldo foi preservado.");
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Não foi possível salvar."); }
    finally { setBusy(false); }
  }

  const perPage = 25;
  return <div className="space-y-4 text-sm">
    {options.canVerify && <a className="underline" href={"/dashboard/adm/financeiro/central/compras?tenantId=" + base.split("/").pop()}>Compras aguardando conciliação</a>}
    <fieldset disabled={busy || preview || !!correction} className={grid}>
      <label>De<Input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label>
      <label>Até<Input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label>
      <Picker title="Produto" search rows={options.products.map((p) => ({ id:p.id, name:p.name + " · " + p.unit }))} empty="Todos"
        value={filters.productId} change={(productId) => setFilters({ ...filters, productId })} />
      <Picker title="Departamento" rows={[...options.departments, { id:"none",name:"Sem departamento" }]} empty="Todos"
        value={filters.departmentId} change={(departmentId) => setFilters({ ...filters, departmentId })} />
      <Picker title="Fornecedor" rows={options.suppliers} search empty="Todos" value={filters.supplierId} change={(supplierId) => setFilters({ ...filters, supplierId })} />
      <Picker title="Classificação" rows={Object.entries(statuses).map(([id,name]) => ({id,name}))} empty="Todas"
        value={filters.status} change={(status) => setFilters({ ...filters, status })} />
      <Button type="button" variant="outline" onClick={() => setFilters(initial)}>Limpar filtros</Button>
    </fieldset>
    {error && <p role="alert" className="text-red-400">{error}</p>}
    {loading ? <p role="status">Consultando…</p> : !error && !rows.length ? <p>Nenhum movimento nos filtros selecionados.</p> : null}
    {!!rows.length && <>
      <div className="flex flex-wrap items-center gap-3">
        <span>{rows.length} movimentos · {selected.length} selecionados</span>
        <Button variant="outline" disabled={!page} onClick={() => setPage(page-1)}>Anterior</Button>
        <span>{page+1} / {Math.ceil(rows.length / perPage)}</span>
        <Button variant="outline" disabled={(page+1)*perPage >= rows.length} onClick={() => setPage(page+1)}>Próxima</Button>
      </div>
      <div className="max-h-80 overflow-auto rounded-md border">
        <table className="w-full min-w-[1150px] text-left text-xs">
          <thead className="sticky top-0 bg-card"><tr>{["Data", "Produto", "Origem e situação", "Quantidade", "Unitário / total", "Fornecedor / departamento", "Nota / pedido", "Operador / observação", "Documentação", "Ações"].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{rows.slice(page*perPage,(page+1)*perPage).map((r) => {
            const checked = selected.some((m) => m.id === r.id);
            return <tr key={r.id} className="border-t align-top [&>td]:p-2">
              <td><label className="flex gap-2">{historical && options.manage && <input type="checkbox" aria-label={"Selecionar " + r.product} checked={checked}
                disabled={busy || preview || !!correction || (!checked && selected.length >= 100) || (r.status === "verified" && !options.canVerify)}
                onChange={() => select(checked ? selected.filter((m) => m.id !== r.id) : [...selected, r])} />}{day(r.date)}</label></td>
              <td>{r.product}</td><td>{label(r.origin)}<div className={r.status === "verified" ? "text-emerald-400" : ["pending","unclassified"].includes(r.status) ? "text-amber-400" : "text-muted-foreground"}>{statuses[r.status]}</div></td>
              <td>{r.quantity} {r.unit}</td><td>{money(r.unitPrice,r.currency)}<br/>{money(r.total,r.currency)}</td>
              <td>{r.supplier || "—"}<br/>{r.department || "Sem departamento"}</td>
              <td>{[r.invoice,r.series].filter(Boolean).join("/") || "—"}<br/>{r.order}</td>
              <td className="max-w-48 break-words">{r.operator || "—"}<br/>{[r.feedback,r.source,r.reason,r.notes].filter(Boolean).join(" · ")}</td>
              <td>{r.evidenceId ? <a className="underline" href={"/api" + base + "/evidence/" + r.evidenceId}>Baixar anexo</a> : "Sem anexo"}</td>
              <td><Button size="sm" variant="outline" onClick={async () => {
                try {
                  const {data} = await api.get<NonNullable<typeof trail>["events"]>(base + "/history/" + r.id);
                  setTrail({ product: r.product, events:data });
                } catch { setError("Falha ao consultar a auditoria."); }
              }}>Auditoria</Button>
              {r.canCorrect && <Button size="sm" disabled={preview || busy}
                onClick={async () => {
                  select([]); setBusy(true);
                  try {
                    const { data } = await api.get<Movement[]>(base + "/history?entryId=" + encodeURIComponent(r.entryId!));
                    if (!data.length || data.some((m) => m.version !== r.version)) throw new Error();
                    setDocumentRows(data); setCorrection(r); setInvoice(r.invoice || ""); setSeries(r.series || "");
                  } catch { setError("Documento alterado ou indisponível. Atualize o histórico."); }
                  finally { setBusy(false); }
                }}>Corrigir documentação</Button>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </>}
    {trail && <div className="space-y-1"><strong>Auditoria · {trail.product}</strong>
      {!trail.events.length && <p>Sem eventos registrados.</p>}
      {trail.events.map((t,i) => <p key={i}>{new Date(t.createdAt).toLocaleString("pt-BR")} · {t.actorName} · {actions[t.action] || t.action}
        {t.metadata?.after?.origin && " · " + [t.metadata.before?.origin, t.metadata.after.origin].filter(Boolean).map((v) => label(v!)).join(" → ")}
        {t.metadata?.after?.reason && " · " + t.metadata.after.reason}</p>)}</div>}
    {(correction || !!selected.length) && <form key={correction?.id || selected.map((r) => r.id).join()} onSubmit={submit} className="space-y-3 rounded-lg border p-3">
      {correction ? <>
        <strong>Corrigir documentação · {correction.supplier} · {day(correction.date)}</strong>
        {documentRows.map((r) => <p key={r.id}>{r.product} · {r.department} · {r.quantity} {r.unit} · {money(r.total, r.currency)}</p>)}
        <p>Total · {documentRows.every((m) => m.total != null)
          ? money(documentRows.reduce((sum,m) => sum + Number(m.total), 0), correction.currency) : "Indisponível"}</p>
        <p className="text-amber-400">Motivo da devolução · {correction.feedback}</p>
        <fieldset className={grid} disabled={busy}>
          <label>Nota<Input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
          <label>Série<Input value={series} onChange={(e) => setSeries(e.target.value)} /></label>
          <label>Justificativa *<Input required value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <Evidence base={base} change={setEvidence} />
          {correction.evidenceId && <span>O comprovante atual será mantido se nenhum outro for enviado.</span>}
        </fieldset>
      </> : <>
        <strong>{preview ? "Prévia da classificação" : "Classificar ou corrigir"} · {selected.length} movimentos</strong>
        <fieldset disabled={busy || preview} className={grid}>
          <Picker title="Origem" required value={origin} change={setOrigin}
            rows={Object.entries(origins).filter(([id]) => id !== "order").map(([id,name]) => ({id,name}))} />
          <Picker title="Departamento" required={origin === "direct"} rows={options.departments.filter((d) => d.active)} value={department} change={setDepartment} />
          <Picker title="Fornecedor" search required={origin === "direct"} rows={options.suppliers} value={supplier} change={setSupplier} />
          {selected.length === 1 && <><label>Nota<Input value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
            <label>Série<Input value={series} onChange={(e) => setSeries(e.target.value)} /></label></>}
          <label>Justificativa *<Input required value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <Evidence base={base} change={setEvidence} />
        </fieldset>
        {preview && <div className="max-h-48 overflow-auto">{selected.map((r) => <p key={r.id}>
          {day(r.date)} · {r.product} · {r.quantity} {r.unit} · {label(r.origin)} · {r.supplier || "Sem fornecedor"} · {r.department || "Sem departamento"}
          {" → "}{label(origin)} · {options.suppliers.find((s) => s.id === supplier)?.name || "Sem fornecedor"} · {options.departments.find((d) => d.id === department)?.name || "Sem departamento"}
        </p>)}
          <p className="text-amber-300">A seleção substitui as classificações anteriores. Compras exigem nova conciliação.</p></div>}
      </>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} type="submit">{correction ? "Reenviar para conciliação" : preview ? "Confirmar classificação" : "Visualizar alterações"}</Button>
        <Button disabled={busy} type="button" variant="outline" onClick={() => preview ? setPreviewId("") : select([])}>Cancelar</Button>
      </div>
    </form>}
  </div>;
}

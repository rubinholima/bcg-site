"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { dateKeyInBrazil } from "@/lib/brazil-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { day, Evidence, grid, money, origins, Picker, type Choice, type Origin, type Props } from "./inventory-fields";

function newLine(productId = "") {
  return { key: crypto.randomUUID(), productId, quantity: "1", unitPrice: "", departmentId: "" };
}
function cents(line: ReturnType<typeof newLine>) {
  const price = line.unitPrice.replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(price) || !/^\d+$/.test(line.quantity)) return BigInt(0);
  const [whole, fraction = ""] = price.split(".");
  return BigInt(whole + fraction.padEnd(2, "0")) * BigInt(line.quantity);
}
function amount(value: bigint, currency: string) {
  return currency + " " + (value / BigInt(100)).toLocaleString("pt-BR") + "," + String(value % BigInt(100)).padStart(2, "0");
}

export function InventoryEntryForm({ base, options, saved, productId }: Props & { productId?: string }) {
  const [key] = useState(() => crypto.randomUUID());
  const [origin, setOrigin] = useState<Origin | "">("");
  const [lines, setLines] = useState(() => [newLine(productId)]);
  const [supplier, setSupplier] = useState("");
  const [department, setDepartment] = useState("");
  const [fromDepartment, setFromDepartment] = useState("");
  const [currency, setCurrency] = useState("BRL");
  const [orderDepartment, setOrderDepartment] = useState("");
  const [evidence, setEvidence] = useState("");
  const [orderId, setOrderId] = useState("");
  const [quantities, setQuantities] = useState<Record<string,string>>({});
  const [withdrawals, setWithdrawals] = useState<Choice[]>([]);
  const [movement, setMovement] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const today = dateKeyInBrazil(new Date());
  const direct = origin === "direct";
  const transfer = origin === "transfer";
  const byOrder = origin === "order";
  const order = options.openOrders.find((o) => o.id === orderId);
  const deps = options.departments.filter((d) => d.active);
  const football = new Set(deps.filter((d) => d.football).map((d) => d.id));
  const affected = lines.flatMap((l,i) => football.has(l.departmentId || department) ? [i + 1] : []);
  const blocked = direct && (football.has(department) || affected.length > 0);
  const firstProduct = lines[0]?.productId;
  useEffect(() => {
    setMovement(""); setWithdrawals([]);
    if (origin !== "return" || !firstProduct) return;
    const c = new AbortController();
    api.get<{ id: string; date: string; quantity: number; origin: string; department?: string }[]>(
      base + "/history?productId=" + encodeURIComponent(firstProduct), { signal: c.signal },
    ).then(({ data }) => setWithdrawals(data.filter((r) => r.quantity < 0 && r.origin !== "transfer").map((r) => ({
      id: r.id, name: [day(r.date), r.department, -r.quantity].join(" · "),
    })))).catch(() => { if (!c.signal.aborted) setError("Erro ao carregar as saídas."); });
    return () => c.abort();
  }, [base, firstProduct, origin]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || blocked) return;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) || "").trim() || undefined;
    const items = byOrder && order ? order.items.filter((i) => Number(quantities[i.key]) > 0).map((i) => ({
      productId: i.productId, itemId: i.key, received: i.received, quantity: Number(quantities[i.key]),
    })) : lines.map((l) => ({
      productId: l.productId, quantity: Number(l.quantity), departmentId: direct && l.departmentId || undefined,
      unitPrice: !transfer && l.unitPrice ? l.unitPrice.replace(",", ".") : undefined,
    }));
    if (!items.length || (byOrder && !order)) { setError("Selecione o pedido e informe a entrega."); return; }
    setSaving(true); setError("");
    try {
      const { data } = await api.post<{ status: string }>(base, {
        requestKey: key, origin, receivedOn: field("receivedOn"), purchasedOn: field("purchasedOn"),
        supplierId: direct ? supplier : undefined, departmentId: (byOrder ? orderDepartment : department) || undefined,
        fromDepartmentId: transfer ? fromDepartment : undefined, orderId: byOrder ? order?.id : undefined,
        movementId: movement || undefined, currency: direct ? currency : undefined,
        source: field("source"), reason: field("reason"), invoiceNumber: field("invoiceNumber"),
        invoiceSeries: field("invoiceSeries"), evidenceId: evidence || undefined, notes: field("notes"), items,
      });
      saved(data.status === "pending" ? "Entrada registrada. Compra pendente de conciliação." :
        data.status === "partial" ? "Recebimento parcial registrado." : "Entrada registrada.");
    } catch (err) { setError(err instanceof Error ? err.message : "Erro ao registrar a entrada."); }
    finally { setSaving(false); }
  }

  return <form onSubmit={submit}>
    <fieldset disabled={saving} className="min-w-0 space-y-4 text-sm">
      <Picker title="Origem da entrada" required value={origin}
        rows={Object.entries(origins).map(([id,name]) => ({ id, name }))}
        change={(id) => {
          if ((byOrder && id === "direct") || (direct && id === "order")) {
            setOrigin(id); setError(""); return;
          }
          setOrigin(id as Origin); setLines([newLine(productId)]); setOrderId(""); setDepartment("");
          setEvidence(""); setOrderDepartment(""); setSupplier(""); setError(""); setCurrency("BRL");
        }} />
      {blocked && <div role="alert" className="space-y-2 rounded-md border border-amber-500 p-3">
        <p>{options.footballMessage}</p>
        {football.has(department) && <p>O departamento padrão é do Futebol.</p>}
        {!!affected.length && <p>Itens destinados ao Futebol · {affected.join(", ")}</p>}
        <Button type="button" variant="outline" onClick={() => { setOrigin("order"); setError(""); }}>{origins.order}</Button>
      </div>}
      {origin && <div key={direct || byOrder ? "purchase" : origin} className="space-y-4">
        {direct && <p className="text-amber-300">Registra o recebimento físico. A compra fica pendente de conciliação, sem gerar conta a pagar.</p>}
        {byOrder && <>
          <Picker title="Pedido aberto" search required value={orderId} change={(id) => {
            setOrderId(id); setQuantities({});
            setOrderDepartment(options.openOrders.find((o) => o.id === id)?.departmentId || "");
          }} rows={options.openOrders.map((o) => ({ id: o.id, name: [o.number, o.requisition, o.supplier, o.department,
            day(o.date), ...o.items.map((i) => i.product)].filter(Boolean).join(" · ") }))} />
          {options.blocked > 0 && <p className="text-amber-300">Pedidos com itens a conciliar em Compras ({options.blocked}).</p>}
          {order && <>
            <p>{order.supplier} · {order.department || "Sem departamento"} · {order.currency} · {day(order.date)}</p>
            {order.hasQuoteDocument && <p>Comprovante da cotação disponível em Compras.</p>}
            {order.documents.map((id, i) => <a className="block underline" href={"/api" + base + "/evidence/" + id} key={id}>Documento {i+1}</a>)}
            <div className="overflow-x-auto"><table className="w-full text-left">
              <thead><tr>{["Produto", "Pedido", "Recebido", "Saldo", ...(options.manage ? ["Unitário"] : []), "Receber agora"].map((h) => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
              <tbody>{order.items.map((i) => <tr className="border-t" key={i.key}>
                <td className="p-2">{i.product} ({i.unit})</td><td>{i.quantity}</td><td>{i.received}</td><td>{i.remaining}</td>
                {options.manage && <td>{money(i.price,order.currency)}</td>}
                <td><Input className="min-w-24" type="number" aria-label={"Receber " + i.product} min={0} max={i.remaining} disabled={!i.remaining}
                  value={quantities[i.key] || ""} onChange={(e) => setQuantities({ ...quantities, [i.key]: e.target.value })} /></td>
              </tr>)}</tbody></table></div>
            <Button type="button" variant="outline" onClick={() => setQuantities(Object.fromEntries(order.items.map((i) => [i.key,String(i.remaining)])))}>Preencher saldo restante</Button>
          </>}
        </>}
        <div className={grid}>
          {direct && <>
            <Picker title="Fornecedor" required search rows={options.suppliers.filter((s) => s.status === "active")} value={supplier}
              change={setSupplier} />
            <Picker title="Moeda" required value={currency} change={setCurrency} rows={["BRL","USD","EUR"].map((id) => ({ id, name:id }))} />
            <label>Data da compra *<Input type="date" name="purchasedOn" required max={today} defaultValue={today} /></label>
          </>}
          <label>{direct || byOrder ? "Recebimento" : "Data de referência"} *<Input name="receivedOn" type="date" required max={today} defaultValue={today} /></label>
          {transfer && <Picker title="Departamento de origem" required rows={deps} value={fromDepartment} change={setFromDepartment} />}
          {(!byOrder || !order?.department) && <Picker title={transfer ? "Departamento de destino" : direct ? "Departamento padrão" : "Departamento"}
            required={direct || transfer || byOrder} rows={deps.filter((d) => !byOrder || !d.football)} value={byOrder ? orderDepartment : department} disabled={byOrder && !!order?.departmentId} change={byOrder ? setOrderDepartment : setDepartment} />}
          {(origin === "return" || origin === "donation") && <label>{origin === "return" ? "Origem *" : "Doador"}
            <Input name="source" required={origin === "return"} /></label>}
          {(origin === "return" || origin === "adjustment") && <label>Motivo *<Input name="reason" required /></label>}
          {origin === "return" && <Picker title="Saída de referência" rows={withdrawals} value={movement} change={setMovement} />}
        </div>
        {!byOrder && lines.map((line, i) => {
          const product = options.products.find((p) => p.id === line.productId);
          const update = (changes: Partial<typeof line>) => setLines(lines.map((l) => l.key === line.key ? { ...l, ...changes } : l));
          return <div key={line.key} className={"rounded-lg border p-3 " + grid}>
            <Picker title={"Produto " + (i+1)} required search value={line.productId} change={(id) => update({ productId: id })}
              rows={options.products.map((p) => ({ id: p.id, name: [p.name, p.sku, p.unit].filter(Boolean).join(" · ") }))} />
            <label>Quantidade ({product?.unit || "—"}) *<Input type="number" min={1} required value={line.quantity} onChange={(e) => update({ quantity: e.target.value })} /></label>
            {!transfer && <label>Preço unitário ({currency}){direct || origin === "opening" ? " *" : ""}
              <Input required={direct || origin === "opening"} pattern="[0-9]{1,10}([.,][0-9]{1,2})?" inputMode="decimal"
                value={line.unitPrice} onChange={(e) => update({ unitPrice: e.target.value })} /></label>}
            {direct && <>
              <Picker title="Departamento do item" rows={deps} value={line.departmentId} change={(id) => update({ departmentId: id })} empty="Usar padrão" />
              {affected.includes(i+1) && <p className="text-amber-400">Item {i+1} exige pedido aprovado pelo Futebol.</p>}
              <p className="py-3 font-medium">Total do item · {amount(cents(line),currency)}</p>
              {lines.length > 1 && <Button type="button" variant="outline" onClick={() => setLines(lines.filter((l) => l.key !== line.key))}>Remover item</Button>}
            </>}
          </div>;
        })}
        {direct && <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="outline" disabled={lines.length >= 100} onClick={() => setLines([...lines, newLine()])}>Adicionar produto</Button>
          <strong>Total · {amount(lines.reduce((sum, l) => sum + cents(l), BigInt(0)), currency)}</strong>
        </div>}
        <div className={grid}>
          {(direct || byOrder) && <><label>Número da nota<Input name="invoiceNumber" /></label><label>Série<Input name="invoiceSeries" /></label></>}
          <Evidence base={base} change={setEvidence} />
          <label>Observações<Input name="notes" /></label>
        </div>
        {error && <p role="alert" className="text-red-400">{error}</p>}
        <Button type="submit" disabled={blocked}>{saving ? "Registrando…" : "Registrar entrada"}</Button>
      </div>}
    </fieldset>
  </form>;
}

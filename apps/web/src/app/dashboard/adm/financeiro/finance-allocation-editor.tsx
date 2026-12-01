"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Label } from "@/components/ui/label";

type Cat = { id: string; name: string; parentId: string | null };

export type AllocationRow = {
  financeCategoryId?: string;
  costCenterId?: string;
  departmentId?: string;
  projectLabel?: string;
  footballCategory?: string;
  description?: string;
  amount: number;
  percent?: number;
  allocationMode?: "amount" | "percent";
};

export function FinanceAllocationEditor({
  documentTotal,
  categories,
  costCenters = [],
  onChange,
  simpleCategoryId,
}: {
  documentTotal: number;
  categories: Cat[];
  costCenters?: Array<{ id: string; code: string; name: string }>;
  onChange: (rows: AllocationRow[]) => void;
  /** Quando só uma categoria principal está selecionada, sugere linha única. */
  simpleCategoryId?: string;
}) {
  const [mode, setMode] = useState<"amount" | "percent">("amount");
  const [rows, setRows] = useState<AllocationRow[]>([{ amount: documentTotal, allocationMode: "amount" }]);

  useEffect(() => {
    if (simpleCategoryId && rows.length === 1 && !rows[0].financeCategoryId) {
      const copy = [{ financeCategoryId: simpleCategoryId, amount: documentTotal }];
      setRows(copy);
      onChange(copy);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync só na categoria simples
  }, [simpleCategoryId, documentTotal]);

  useEffect(() => {
    if (rows.length === 1) {
      const only = rows[0];
      if (Math.abs((only.amount ?? 0) - documentTotal) > 0.009) {
        const copy = [{ ...only, amount: documentTotal }];
        setRows(copy);
        onChange(copy);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentTotal]);

  const classified = useMemo(
    () => rows.reduce((s, r) => s + (Number.isFinite(r.amount) ? r.amount : 0), 0),
    [rows],
  );
  const percentTotal = useMemo(
    () => rows.reduce((s, r) => s + (Number.isFinite(r.percent) ? r.percent ?? 0 : 0), 0),
    [rows],
  );
  const diff = mode === "percent" ? Math.round((100 - percentTotal) * 100) / 100 : Math.round((documentTotal - classified) * 100) / 100;

  function update(next: AllocationRow[]) {
    setRows(next);
    onChange(next);
  }

  function addRow() {
    update([...rows, { amount: 0 }]);
  }

  return (
    <div className="space-y-2 rounded-md border border-border/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-foreground">Rateio financeiro</Label>
        <NativeSelect
          value={mode}
          onChange={(e) => {
            const next = e.target.value as "amount" | "percent";
            setMode(next);
            update(rows.map((row) => ({ ...row, allocationMode: next })));
          }}
        >
          <option value="amount">Valor fixo</option>
          <option value="percent">Percentual</option>
        </NativeSelect>
        <Button type="button" size="sm" variant="secondary" onClick={addRow}>
          Adicionar classificação
        </Button>
      </div>
      {rows.map((row, idx) => (
        <div key={idx} className="grid gap-2 sm:grid-cols-4">
          <NativeSelect
            value={row.financeCategoryId ?? ""}
            onChange={(e) => {
              const copy = [...rows];
              copy[idx] = { ...copy[idx], financeCategoryId: e.target.value || undefined };
              update(copy);
            }}
          >
            <option value="">Categoria…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.parentId ? "↳ " : ""}
                {c.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            value={row.costCenterId ?? ""}
            onChange={(e) => {
              const copy = [...rows];
              copy[idx] = { ...copy[idx], costCenterId: e.target.value || undefined, allocationMode: mode };
              update(copy);
            }}
          >
            <option value="">Centro de custo…</option>
            {costCenters.map((center) => (
              <option key={center.id} value={center.id}>
                {center.code} — {center.name}
              </option>
            ))}
          </NativeSelect>
          <Input
            placeholder="Projeto"
            className="text-foreground"
            value={row.projectLabel ?? ""}
            onChange={(e) => {
              const copy = [...rows];
              copy[idx] = { ...copy[idx], projectLabel: e.target.value };
              update(copy);
            }}
          />
          <Input
            placeholder="Categoria de futebol"
            className="text-foreground"
            value={row.footballCategory ?? ""}
            onChange={(e) => {
              const copy = [...rows];
              copy[idx] = { ...copy[idx], footballCategory: e.target.value };
              update(copy);
            }}
          />
          <Input
            placeholder="Descrição"
            className="text-foreground"
            value={row.description ?? ""}
            onChange={(e) => {
              const copy = [...rows];
              copy[idx] = { ...copy[idx], description: e.target.value };
              update(copy);
            }}
          />
          <Input
            placeholder={mode === "percent" ? "Percentual" : "Valor"}
            inputMode="decimal"
            className="text-foreground"
            value={String(mode === "percent" ? row.percent ?? "" : row.amount ?? "")}
            onChange={(e) => {
              const copy = [...rows];
              const value = Number(e.target.value.replace(",", ".")) || 0;
              copy[idx] =
                mode === "percent"
                  ? { ...copy[idx], percent: value, allocationMode: "percent" }
                  : { ...copy[idx], amount: value, allocationMode: "amount" };
              update(copy);
            }}
          />
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Total documento: {documentTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} ·
        Classificado: {classified.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · Diferença:{" "}
        <span className={diff !== 0 ? "text-amber-400" : "text-foreground"}>
          {diff.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
        </span>
      </p>
    </div>
  );
}

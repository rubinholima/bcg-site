"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InventoryEntryForm } from "./InventoryEntryForm";
import { InventoryHistory } from "./InventoryHistory";
import type { Options } from "./inventory-fields";

export const modes = {
  entry: "Nova entrada", history: "Movimentações", classify: "Entradas pendentes de classificação",
};
export type WorkspaceMode = keyof typeof modes;

export function InventoryWorkspace({ tenantId, company, mode, productId, close, saved }: {
  tenantId: string; company: string; mode: WorkspaceMode; productId?: string;
  close: () => void; saved: (message: string) => void;
}) {
  const base = "/compras/inventory-entries/" + encodeURIComponent(tenantId);
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setError(false);
    api.get<Options>(base + "/options", { signal: ctrl.signal }).then(({ data }) => {
      if (!data?.products) throw new Error();
      if (!ctrl.signal.aborted) setOptions(data);
    }).catch(() => { if (!ctrl.signal.aborted) setError(true); });
    return () => ctrl.abort();
  }, [base, retry]);
  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent className="w-[min(72rem,calc(100vw-1.5rem))] max-w-6xl" contentClassName="grid-cols-1">
      <DialogHeader>
        <DialogTitle>{modes[mode]}</DialogTitle>
        <DialogDescription>{company}</DialogDescription>
      </DialogHeader>
      {error ? <div role="alert">Não foi possível consultar o estoque. <Button onClick={() => setRetry(retry+1)}>Tentar novamente</Button></div>
        : !options ? <p role="status">Carregando dados…</p>
        : mode === "entry" ? <InventoryEntryForm base={base} options={options} saved={saved} productId={productId} />
        : <InventoryHistory base={base} options={options} saved={saved} historical={mode === "classify"} />}
    </DialogContent>
  </Dialog>;
}

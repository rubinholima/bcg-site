"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { Tenant } from "@/types/tenant";
import { SupplierFormDialog, type SupplierRow } from "./SupplierFormDialog";

type SupplierPage = {
  items: SupplierRow[];
  total: number;
  page: number;
  pageSize: number;
};

function canInvite(supplier: SupplierRow): boolean {
  return (supplier.status ?? "active") === "active";
}

export function QuotationSupplierPicker({
  tenantId,
  tenants,
  selectedIds,
  onChange,
  multiple = true,
  onPick,
}: {
  tenantId: string;
  tenants: Tenant[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  multiple?: boolean;
  onPick?: (supplier: SupplierRow) => void;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<SupplierRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [known, setKnown] = useState<Record<string, SupplierRow>>({});

  useEffect(() => {
    setQuery("");
    setPage(1);
    setItems([]);
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    const handle = setTimeout(() => {
      void (async () => {
        setLoading(true);
        try {
          const params = new URLSearchParams({
            tenantId,
            page: String(page),
            pageSize: "20",
          });
          if (query.trim()) params.set("search", query.trim());
          const { data } = await api.get<SupplierPage>(`/compras/suppliers?${params.toString()}`);
          if (cancelled) return;
          const next = Array.isArray(data?.items) ? data.items : [];
          setTotal(data?.total ?? next.length);
          setItems((prev) => {
            if (page === 1) return next;
            const seen = new Set(prev.map((row) => row.id));
            return [...prev, ...next.filter((row) => !seen.has(row.id))];
          });
          setKnown((prev) => {
            const merged = { ...prev };
            for (const row of next) merged[row.id] = row;
            return merged;
          });
        } catch {
          if (!cancelled && page === 1) {
            setItems([]);
            setTotal(0);
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [tenantId, query, page, reloadKey]);

  const toggle = (supplier: SupplierRow) => {
    if (!canInvite(supplier)) return;
    onPick?.(supplier);
    if (!multiple) {
      onChange([supplier.id]);
      return;
    }
    onChange(
      selectedIds.includes(supplier.id)
        ? selectedIds.filter((id) => id !== supplier.id)
        : [...selectedIds, supplier.id],
    );
  };

  const selectedRows = selectedIds.map((id) => known[id]).filter(Boolean);

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Nome, fantasia, CNPJ ou e-mail"
          className="min-h-11"
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11 shrink-0"
          disabled={!tenantId}
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="mr-1 h-4 w-4" />
          Novo fornecedor
        </Button>
      </div>
      {selectedRows.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {selectedRows.map((supplier) => (
            <span key={supplier.id} className="rounded-full border border-border px-2 py-1 text-xs">
              {supplier.name}
            </span>
          ))}
        </div>
      ) : null}
      <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border p-2 sm:max-h-80">
        {!tenantId ? (
          <p className="p-2 text-sm text-muted-foreground">Selecione o clube.</p>
        ) : items.length === 0 && !loading ? (
          <p className="p-2 text-sm text-muted-foreground">Nenhum fornecedor encontrado neste clube.</p>
        ) : (
          items.map((supplier) => {
            const active = canInvite(supplier);
            const selected = selectedIds.includes(supplier.id);
            return (
              <label
                key={supplier.id}
                className={`flex min-h-11 items-start gap-2 rounded px-1 py-1 text-sm ${active ? "cursor-pointer" : "opacity-70"}`}
              >
                <input
                  type={multiple ? "checkbox" : "radio"}
                  className="mt-1"
                  name="quotation-supplier"
                  checked={selected}
                  disabled={!active}
                  onChange={() => toggle(supplier)}
                />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{supplier.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[supplier.tradeName, supplier.document].filter(Boolean).join(" · ") || "Sem documento"}
                    {supplier.email ? ` · ${supplier.email}` : " · Sem e-mail"}
                    {supplier.status === "inactive" ? " · Inativo" : ""}
                    {supplier.status === "blocked" ? " · Bloqueado" : ""}
                  </span>
                </span>
              </label>
            );
          })
        )}
        {loading ? <Loader2 className="mx-auto my-2 h-4 w-4 animate-spin" /> : null}
      </div>
      {items.length < total ? (
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => setPage((current) => current + 1)}>
          Carregar mais ({items.length} de {total})
        </Button>
      ) : null}
      <SupplierFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        tenants={tenants.filter((tenant) => tenant.id === tenantId)}
        onSuccess={(created) => {
          setReloadKey((value) => value + 1);
          setPage(1);
          if (created && canInvite(created)) {
            setKnown((prev) => ({ ...prev, [created.id]: created }));
            onPick?.(created);
            onChange(multiple ? [...selectedIds, created.id] : [created.id]);
          }
        }}
      />
    </div>
  );
}

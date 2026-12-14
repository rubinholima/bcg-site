"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { DashboardFilterBar, FilterBarField } from "@/components/dashboard/cup360/DashboardFilterBar";
import { NativeSelectField } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { useCategoriesForTenant } from "@/hooks/useFixtureCategories";

interface Tenant {
  id: string;
  name: string;
  categories?: string[] | null;
}

export const ANALISE_DESEMPENHO_BASE = "/dashboard/futebol/analise-desempenho";

export function AnaliseDesempenhoFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [tenants, setTenants] = useState<Tenant[]>([]);

  const tenantId = searchParams.get("tenantId") ?? "";
  const category = searchParams.get("category") ?? "";

  useEffect(() => {
    api.get<Tenant[]>("/tenants?clubsOnly=1").then(({ data }) => {
      setTenants(Array.isArray(data) ? data : []);
    });
  }, []);

  const selectedTenant = tenants.find((t) => t.id === tenantId);
  const { categories: categoriesForDropdown } = useCategoriesForTenant(selectedTenant?.categories);

  const push = useCallback(
    (updates: { tenantId?: string; category?: string }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (updates.tenantId !== undefined) {
        if (updates.tenantId) params.set("tenantId", updates.tenantId);
        else params.delete("tenantId");
        params.delete("category");
      }
      if (updates.category !== undefined) {
        if (updates.category) params.set("category", updates.category);
        else params.delete("category");
      }
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname, router, searchParams],
  );

  return (
    <DashboardFilterBar>
      <FilterBarField label="Clube">
        <NativeSelectField
          value={tenantId}
          onChange={(e) => push({ tenantId: e.target.value, category: "" })}
          placeholder="Selecione o clube…"
          options={tenants.map((t) => ({ value: t.id, label: t.name }))}
        />
      </FilterBarField>
      <FilterBarField label="Categoria">
        <NativeSelectField
          value={category}
          onChange={(e) => push({ category: e.target.value })}
          placeholder="Todas"
          options={[
            { value: "", label: "Todas" },
            ...categoriesForDropdown.map((c) => ({ value: c.value, label: c.labelPT })),
          ]}
          disabled={!tenantId}
        />
      </FilterBarField>
    </DashboardFilterBar>
  );
}

export function useAnaliseDesempenhoQuery() {
  const searchParams = useSearchParams();
  return {
    tenantId: searchParams.get("tenantId") ?? "",
    category: searchParams.get("category") ?? "",
    qs: searchParams.toString(),
  };
}

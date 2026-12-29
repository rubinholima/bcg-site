"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export interface AdmRelatorioTenant {
  id: string;
  name: string;
}

export function useAdmRelatorioTenants() {
  const [tenants, setTenants] = useState<AdmRelatorioTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .get<AdmRelatorioTenant[]>("/tenants")
      .then(({ data }) => {
        if (!Array.isArray(data)) throw new Error("Resposta de empresas inválida.");
        setTenants(data);
      })
      .catch((cause: Error) => setError(cause))
      .finally(() => setLoading(false));
  }, []);

  return { tenants, loading, error };
}

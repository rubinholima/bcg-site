"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { NativeSelect } from "@/components/ui/native-select";
import { api } from "@/lib/api";
import { MEDIA_TENANT_SCOPED_UPLOAD_KEYS, type MediaPlaceholderSizeKey } from "@/lib/media-placeholders";

/** Para cadastros gerais sem empresa própria. Uma empresa explícita sempre prevalece. */
export function useMediaUploadTenant(sizeKey: MediaPlaceholderSizeKey, target?: string | null) {
  const { tenantIds, isSuperAdmin, loading } = useAuth();
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [choice, setChoice] = useState("");
  const [failed, setFailed] = useState(false);
  const fixed = target?.trim() || (!isSuperAdmin && tenantIds?.length === 1 ? tenantIds[0] : "");
  const needsChoice = MEDIA_TENANT_SCOPED_UPLOAD_KEYS.has(sizeKey) && !fixed;
  useEffect(() => {
    if (!needsChoice || loading) return;
    const controller = new AbortController();
    void api.get<typeof options>("/tenants", { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setOptions(data.filter(t => isSuperAdmin || tenantIds?.includes(t.id)));
          setFailed(false);
        }
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [needsChoice, loading, tenantIds, isSuperAdmin]);
  const tenantId = fixed || (options.some(t => t.id === choice) ? choice : "");
  return {
    tenantId,
    selector: needsChoice ? (
      <label className="block text-sm">Empresa do arquivo
        <NativeSelect value={tenantId} onChange={event => setChoice(event.target.value)}>
          <option value="">{failed ? "Falha ao carregar empresas" : "Selecione a empresa"}</option>
          {options.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </NativeSelect>
      </label>
    ) : null,
  };
}

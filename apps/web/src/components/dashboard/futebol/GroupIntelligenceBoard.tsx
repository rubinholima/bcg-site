"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";

type GroupBoard = {
  indicators: Record<string, number>;
  links: Record<string, string>;
  tenants: Array<{ id: string; name: string }>;
};

const CARDS = [
  ["competitions", "Competições", "competitions"],
  ["internalCompetitions", "Internas", "competitions"],
  ["externalCompetitions", "Externas", "competitions"],
  ["matches", "Jogos", "unassigned"],
  ["assignedMatches", "Com designação", "competitions"],
  ["unassignedMatches", "Sem designação", "unassigned"],
  ["evaluatedMatches", "Avaliados", "competitions"],
  ["internalAthletes", "Atletas internos", "above7"],
  ["externalAthletes", "Atletas externos", "above7"],
  ["above7", "Acima de 7", "above7"],
  ["from5to7", "De 5 a 7", "from5to7"],
  ["below5", "Abaixo de 5", "below5"],
  ["monitored", "Monitorados", "monitored"],
  ["recruitmentInterests", "Interesse de captação", "recruitment"],
  ["representationInterests", "Potencial agenciamento", "representation"],
  ["pendingSecond", "Segunda avaliação pendente", "monitored"],
  ["overdueTasks", "Tarefas atrasadas", "monitored"],
] as const;

export function GroupIntelligenceBoard() {
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [tenantId, setTenantId] = useState("");
  const [data, setData] = useState<GroupBoard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void api.get<Array<{ id: string; name: string }>>("/tenants?clubsOnly=1").then((res) => {
      setTenants(res.data ?? []);
      if (res.data?.[0]) setTenantId(res.data[0].id);
    }).catch(() => setTenants([]));
  }, []);

  useEffect(() => {
    const search = tenantId ? `tenantId=${tenantId}` : "";
    void api.get<GroupBoard>(`/captacao/competitions/group?${search}`).then((res) => {
      setData(res.data);
      setError("");
    }).catch((reason: Error) => setError(reason.message));
  }, [tenantId]);

  return (
    <Cup360PageShell actions={
      <NativeSelect value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
        <option value="">Empresas autorizadas</option>
        {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
      </NativeSelect>
    }>
      {error ? <p className="text-sm text-amber-200">{error}</p> : null}
      <PageSection title="Indicadores">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {CARDS.map(([key, label, link]) => (
            <Link key={key} href={data?.links[link] ?? "/dashboard/futebol/captacao/competicoes"} className="text-left">
              <KpiCard label={label} value={data?.indicators[key] ?? 0} />
            </Link>
          ))}
        </div>
      </PageSection>
    </Cup360PageShell>
  );
}

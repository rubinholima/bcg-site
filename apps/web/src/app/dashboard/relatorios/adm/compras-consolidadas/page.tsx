"use client";

import { Suspense } from "react";
import { RelatorioAdmDeptShell } from "@/components/dashboard/adm/relatorios/RelatorioAdmDeptShell";
import { ComprasConsolidadasRelatorioPanel } from "@/components/dashboard/adm/relatorios/ComprasConsolidadasRelatorioPanel";

export default function AdmRelatorioComprasConsolidadasPage() {
  return (
    <RelatorioAdmDeptShell
      title="Compras consolidadas"
      backHref="/dashboard/relatorios/adm"
      backLabel="Relatórios"
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
        <ComprasConsolidadasRelatorioPanel />
      </Suspense>
    </RelatorioAdmDeptShell>
  );
}

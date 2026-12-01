"use client";

import Link from "next/link";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";

export default function FootballCertificatePreviewPage() {
  return (
    <Cup360PageShell>
      <article className="mx-auto max-w-4xl border border-amber-500/40 bg-zinc-950 p-8 text-zinc-100 print:border-black print:bg-white print:text-black">
        <p className="text-center text-sm font-semibold tracking-wide text-amber-400 print:text-black">
          DEMONSTRAÇÃO — SEM VALIDADE
        </p>
        <h1 className="mt-6 text-center text-3xl font-semibold">CERTIFICATE OF COMPLETION</h1>
        <p className="text-center text-sm">CERTIFICADO DE CONCLUSÃO</p>
        <p className="mt-8 text-center text-lg">English for Football Professionals</p>
        <p className="text-center text-sm text-zinc-300 print:text-black">Inglês aplicado ao futebol</p>
        <p className="mt-6 text-center">Nome do participante</p>
        <p className="mt-4 text-center text-sm">Carga horária configurada: 8 horas de aulas. Nota mínima: 70%.</p>
        <p className="mt-2 text-center text-sm">
          Documento interno de conclusão. Não certifica proficiência CEFR nem formação acadêmica.
        </p>
        <p className="mt-8 text-center text-xs">CUP360 · Boston City Group</p>
        <div className="mt-6 flex justify-center gap-2 print:hidden">
          <Button type="button" onClick={() => window.print()}>Imprimir / PDF</Button>
          <Button asChild variant="outline">
            <Link href="/dashboard/desenvolvimento">Voltar</Link>
          </Button>
        </div>
      </article>
    </Cup360PageShell>
  );
}

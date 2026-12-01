"use client";

import { use, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";

type Certificate = {
  certificateNumber: string;
  learnerName: string;
  courseTitle: string;
  workloadMinutes: number;
  issuedAt: string;
  verificationToken: string;
  revokedAt: string | null;
};

export default function CertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [item, setItem] = useState<Certificate | null>(null);

  useEffect(() => {
    void api.get<Certificate>(`/desenvolvimento/certificates/${id}`).then(({ data }) => setItem(data));
  }, [id]);

  if (!item) return <Cup360PageShell><p className="text-sm text-muted-foreground">Carregando certificado…</p></Cup360PageShell>;
  const verifyPath = `/verificar-certificado/${item.verificationToken}`;

  return (
    <Cup360PageShell>
      <article className="mx-auto max-w-4xl border border-border bg-zinc-950 p-8 text-zinc-100 print:border-black print:bg-white print:text-black">
        <h1 className="text-center text-3xl font-semibold">CERTIFICATE OF COMPLETION</h1>
        <p className="text-center text-sm">CERTIFICADO DE CONCLUSÃO</p>
        <p className="mt-8 text-center text-lg">{item.learnerName}</p>
        <p className="mt-4 text-center">{item.courseTitle}</p>
        <p className="mt-4 text-center text-sm">Carga: {item.workloadMinutes} minutos</p>
        <p className="mt-2 text-center text-sm">{new Date(item.issuedAt).toLocaleDateString("pt-BR")}</p>
        <p className="mt-2 text-center text-sm">{item.certificateNumber}</p>
        <p className="mt-4 text-center text-xs">
          Conclusão interna CUP360. Não é certificação CEFR nem diploma acadêmico.
        </p>
        {item.revokedAt ? <p className="mt-4 text-center text-sm">Certificado revogado.</p> : null}
        <p className="mt-4 text-center text-xs">Verificação: {verifyPath}</p>
        <div className="mt-6 flex justify-center print:hidden">
          <Button type="button" className="min-h-11" onClick={() => window.print()}>Imprimir / salvar PDF</Button>
        </div>
      </article>
    </Cup360PageShell>
  );
}

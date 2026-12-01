"use client";

import { use, useEffect, useState } from "react";

type Verification = {
  valid: boolean;
  revoked: boolean;
  courseTitle?: string;
  certificateNumber?: string;
  issuedAt?: string;
  issuer?: string;
  learnerName?: string;
};

export default function VerifyCertificatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [data, setData] = useState<Verification | null>(null);

  useEffect(() => {
    void fetch(`/api/public/learning-certificates/${token}`)
      .then((response) => response.json())
      .then((body: Verification) => setData(body))
      .catch(() => setData({ valid: false, revoked: false }));
  }, [token]);

  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-zinc-100">
      <h1 className="text-2xl font-semibold">Verificação de certificado</h1>
      {!data ? <p className="mt-4 text-sm">Consultando…</p> : null}
      {data && !data.valid ? (
        <p className="mt-4">{data.revoked ? "Este certificado foi revogado." : "Certificado não encontrado."}</p>
      ) : null}
      {data?.valid ? (
        <div className="mt-4 space-y-1 text-sm">
          <p>{data.courseTitle}</p>
          <p>{data.learnerName}</p>
          <p>{data.certificateNumber}</p>
          <p>{data.issuer}</p>
          <p>{data.issuedAt ? new Date(data.issuedAt).toLocaleDateString("pt-BR") : ""}</p>
        </div>
      ) : null}
    </main>
  );
}

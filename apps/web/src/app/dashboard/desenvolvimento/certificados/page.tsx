"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";

type Certificate = {
  id: string;
  certificateNumber: string;
  courseTitle: string;
  issuedAt: string;
  verificationToken: string;
  revokedAt: string | null;
};

export default function MyCertificatesPage() {
  const router = useRouter();
  const { canAccessModule, loading } = useAuth();
  const [items, setItems] = useState<Certificate[]>([]);

  useEffect(() => {
    if (loading) return;
    if (!canAccessModule("desenvolvimento")) {
      router.replace("/dashboard");
      return;
    }
    void api.get<Certificate[]>("/desenvolvimento/certificates").then(({ data }) => setItems(Array.isArray(data) ? data : []));
  }, [canAccessModule, loading, router]);

  return (
    <Cup360PageShell>
      <h2 className="text-base font-semibold">Meus certificados</h2>
      {items.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhum certificado emitido.</p> : null}
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-border/60 p-4">
            <p className="font-medium">{item.courseTitle}</p>
            <p className="text-sm text-muted-foreground">
              {item.certificateNumber} · {new Date(item.issuedAt).toLocaleDateString("pt-BR")}
              {item.revokedAt ? " · Revogado" : ""}
            </p>
            <Button asChild className="mt-3 min-h-11" variant="outline">
              <Link href={`/dashboard/desenvolvimento/certificados/${item.id}`}>Ver certificado</Link>
            </Button>
          </li>
        ))}
      </ul>
    </Cup360PageShell>
  );
}

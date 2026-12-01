"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";

type CatalogItem = {
  id: string;
  title: string;
  subtitle: string | null;
  description?: string | null;
  category: string | null;
  level?: string | null;
  moduleCount?: number;
  lessonCount?: number;
  estimatedMinutes?: number;
  certificateAvailable?: boolean;
  tenant?: { name: string } | null;
  enrolled: { id: string; status: string; progressPct: number } | null;
};

export default function DesenvolvimentoCatalogoPage() {
  const router = useRouter();
  const { canAccessModule, loading } = useAuth();
  const [items, setItems] = useState<CatalogItem[]>([]);
  const load = () => {
    void api.get<CatalogItem[]>("/desenvolvimento/catalog").then(({ data }) => setItems(Array.isArray(data) ? data : []));
  };
  const enroll = async (courseId: string) => {
    await api.post(`/desenvolvimento/courses/${courseId}/enroll`);
    load();
  };

  useEffect(() => {
    if (loading) return;
    if (!canAccessModule("desenvolvimento")) {
      router.replace("/dashboard");
      return;
    }
    void api.get<CatalogItem[]>("/desenvolvimento/catalog").then(({ data }) => setItems(Array.isArray(data) ? data : []));
  }, [canAccessModule, loading, router]);

  return (
    <Cup360PageShell>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((c) => (
          <article key={c.id} className="rounded-lg border border-border/60 bg-card p-4 flex flex-col gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold leading-snug">{c.title}</h2>
              {c.subtitle ? <p className="mt-1 text-sm text-muted-foreground">{c.subtitle}</p> : null}
              <p className="mt-2 text-xs text-muted-foreground">
                {[c.category, c.level, c.lessonCount != null ? `${c.lessonCount} aulas` : null, c.moduleCount != null ? `${c.moduleCount} módulos` : null, c.estimatedMinutes ? `${c.estimatedMinutes} min` : null, c.certificateAvailable ? "Certificado interno" : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {c.enrolled ? (
              <Button asChild size="sm">
                <Link href={`/dashboard/desenvolvimento/curso/${c.id}`}>
                  {c.enrolled.status === "completed" ? "Revisar" : `Continuar (${c.enrolled.progressPct}%)`}
                </Link>
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={() => void enroll(c.id)}>
                Matricular
              </Button>
            )}
          </article>
        ))}
      </div>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum curso publicado no seu escopo.</p> : null}
    </Cup360PageShell>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, Clock3, GraduationCap } from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { Button } from "@/components/ui/button";
import type { LearningHubResponse } from "@/lib/desenvolvimento-types";
import { formatDateTimeDayMonYear } from "@/lib/format-date";

type OfficialCourse = {
  contentKey: string;
  title: string;
  subtitle: string | null;
  lessonCount: number;
  moduleCount: number;
  estimatedMinutes: number;
  preview: boolean;
  published: boolean;
  courseId: string | null;
  enrollment: { id: string; status: string; progressPct: number } | null;
};

export default function DesenvolvimentoHubPage() {
  const router = useRouter();
  const { canAccessModule, loading: authLoading } = useAuth();
  const [hub, setHub] = useState<LearningHubResponse | null>(null);
  const [official, setOfficial] = useState<OfficialCourse[]>([]);
  const [certificates, setCertificates] = useState<number | null>(null);

  const load = () => {
    void api.get<LearningHubResponse>("/desenvolvimento/hub").then(({ data }) => setHub(data));
    void api.get<OfficialCourse[]>("/desenvolvimento/official-courses").then(({ data }) => setOfficial(Array.isArray(data) ? data : []));
    void api.get<unknown[]>("/desenvolvimento/certificates").then(({ data }) => setCertificates(Array.isArray(data) ? data.length : 0)).catch(() => setCertificates(0));
  };

  useEffect(() => {
    if (authLoading) return;
    if (!canAccessModule("desenvolvimento")) {
      router.replace("/dashboard");
      return;
    }
    load();
  }, [authLoading, canAccessModule, router]);

  const enroll = async (courseId: string) => {
    await api.post(`/desenvolvimento/courses/${courseId}/enroll`);
    load();
  };

  const cont = hub?.continueLearning;

  return (
    <Cup360PageShell>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Matriculados" value={hub?.totals.enrolled ?? "—"} icon={GraduationCap} />
        <KpiCard label="Em andamento" value={hub?.totals.inProgress ?? "—"} icon={BookOpen} tone="info" />
        <KpiCard label="Concluídos" value={hub?.totals.completed ?? "—"} icon={BookOpen} tone="success" />
        <KpiCard label="Certificados" value={certificates ?? "—"} icon={GraduationCap} />
      </div>

      <section className="mt-6 rounded-lg border border-border/60 bg-muted/10 p-4 sm:p-5">
        <h2 className="text-base font-semibold">Continuar aprendendo</h2>
        {cont ? (
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-medium">{cont.course.title}</p>
              <p className="text-sm text-muted-foreground">{cont.progressPct}% · {cont.status}</p>
              {cont.mandatory && cont.dueAt ? (
                <p className="text-xs text-amber-500">Prazo: {formatDateTimeDayMonYear(cont.dueAt)}</p>
              ) : null}
            </div>
            <Button asChild>
              <Link href={`/dashboard/desenvolvimento/curso/${cont.course.id}`}>Continuar</Link>
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum curso em andamento.</p>
        )}
      </section>

      <section className="mt-6 space-y-3">
        <h2 className="text-base font-semibold">Cursos oficiais</h2>
        {official.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum curso oficial disponível para o seu acesso.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {official.map((course) => (
              <article key={course.contentKey} className="rounded-lg border border-border/60 p-4">
                <h3 className="font-semibold">{course.title}</h3>
                {course.subtitle ? <p className="text-sm text-muted-foreground">{course.subtitle}</p> : null}
                <p className="mt-2 text-xs text-muted-foreground">
                  {course.lessonCount} aulas · {course.moduleCount} módulos · {course.estimatedMinutes} min
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  {course.preview ? (
                    <Button asChild variant="outline">
                      <Link href={`/dashboard/desenvolvimento/preview/${course.contentKey}`}>Pré-visualizar</Link>
                    </Button>
                  ) : null}
                  {course.preview && course.contentKey === "cup360-english-football-v1" ? (
                    <Button asChild variant="secondary">
                      <Link href={`/dashboard/desenvolvimento/preview/${course.contentKey}/certificado`}>Certificado de demonstração</Link>
                    </Button>
                  ) : null}
                  {course.enrollment ? (
                    <Button asChild>
                      <Link href={`/dashboard/desenvolvimento/curso/${course.courseId}`}>Continuar</Link>
                    </Button>
                  ) : course.published && course.courseId ? (
                    <Button type="button" onClick={() => void enroll(course.courseId as string)}>Matricular</Button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button asChild variant="outline" className="flex-1">
          <Link href="/dashboard/desenvolvimento/meus-cursos">Meus cursos</Link>
        </Button>
        <Button asChild variant="outline" className="flex-1">
          <Link href="/dashboard/desenvolvimento/catalogo">Catálogo de cursos</Link>
        </Button>
        <Button asChild variant="outline" className="flex-1">
          <Link href="/dashboard/desenvolvimento/certificados">Meus certificados</Link>
        </Button>
        {canAccessModule("desenvolvimento__desenvolvimento_admin") ? (
          <Button asChild variant="secondary" className="flex-1">
            <Link href="/dashboard/desenvolvimento/admin">Administração</Link>
          </Button>
        ) : null}
      </div>
    </Cup360PageShell>
  );
}

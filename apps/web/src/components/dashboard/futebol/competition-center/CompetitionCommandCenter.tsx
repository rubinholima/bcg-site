"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { CrestRegistration, type Club } from "./ClubCrest";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { cn } from "@/lib/utils";
import { CompetitionCalendar, CopinhaSync, type CalendarMatch } from "../CompetitionCalendar";
import { ShirtIdentification } from "./ShirtIdentification";
import { CoveragePanel } from "./CoveragePanel";
import { AssignedMatches } from "../CompetitionMonitor";
import { CompetitionOverviewPanel } from "./CompetitionOverviewPanel";
import { CompetitionStandingsPanel } from "./CompetitionStandingsPanel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Detail = {
  id: string;
  name: string;
  season: string;
  tenantId: string;
  sourceKey: string;
  sourceUrl?: string | null;
  startsOn?: string | null;
  endsOn?: string | null;
  lastSyncStatus?: string | null;
  lastSyncError?: string | null;
  fixtureListAvailable: boolean;
  features?: { officialTableSync?: boolean };
  coordinatorUserId?: string | null;
  clubs: Club[];
  groups: Array<{ id: string; name: string; city: string | null; clubs: Club[] }>;
  fixtures: CalendarMatch[];
  capabilities?: { canEditMatch?: boolean; footballSupervisor?: boolean };
};

type SummaryRow = {
  fixtureId: string;
  home: string;
  away: string;
  coaches: Array<{ id: string; name: string | null; status: string }>;
  bands: Record<string, number>;
};

const TABS = [
  { id: "overview", label: "Visão geral" },
  { id: "jogos", label: "Jogos" },
  { id: "classificacao", label: "Classificação" },
  { id: "camisas", label: "Identificação" },
  { id: "clubes", label: "Clubes" },
  { id: "avaliadores", label: "Avaliadores" },
  { id: "cobertura", label: "Cobertura" },
  { id: "minha", label: "Minha competição" },
] as const;

const LINKS = [
  { id: "inteligencia", label: "Central de Inteligência", href: (_id: string, tenantId: string) => `/dashboard/futebol/captacao/inteligencia?tenantId=${tenantId}` },
  { id: "ranking", label: "Ranking", href: (id: string, tenantId: string) => `/dashboard/futebol/captacao/competicoes/ranking?tenantId=${tenantId}&competition=${id}` },
  { id: "monitorados", label: "Monitorados", href: (_id: string, tenantId: string) => `/dashboard/futebol/captacao/monitorados?tenantId=${tenantId}` },
  { id: "relatorios", label: "Relatórios", href: (_id: string, tenantId: string) => `/dashboard/futebol/captacao/inteligencia?tenantId=${tenantId}&tab=painel` },
  { id: "atletas", label: "Atletas", href: (id: string, tenantId: string) => `/dashboard/futebol/captacao/competicoes/ranking?tenantId=${tenantId}&competition=${id}` },
] as const;

function assignmentLabel(status: string) {
  if (status === "pending") return "Pendente";
  if (status === "in_progress") return "Em avaliação";
  if (status === "completed") return "Concluída";
  if (status === "reopened") return "Reaberta";
  return status;
}

type Props = { competitionId: string; tenantId: string };

export function CompetitionCommandCenter({ competitionId, tenantId }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (params.get("tab") as (typeof TABS)[number]["id"]) || "overview";
  const [detail, setDetail] = useState<Detail | null>(null);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [coaches, setCoaches] = useState<Array<{ id: string; label: string }>>([]);
  const [evaluators, setEvaluators] = useState<typeof coaches>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [reopen, setReopen] = useState<{ fixtureId: string; userId: string; name: string } | null>(null);
  const [coordinator, setCoordinator] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(() => setRevision((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([
      api.get<Detail>(`/captacao/competitions/${competitionId}`),
      api.get<SummaryRow[]>(`/captacao/competitions/${competitionId}/evaluation-summary`),
      api.get<{ coaches: typeof coaches; evaluators: typeof coaches }>(`/captacao/competitions/selectors?tenantId=${tenantId}`),
    ])
      .then(([d, s, c]) => {
        if (cancelled) return;
        setCoordinator(d.data.coordinatorUserId ?? "");
        setDetail(d.data);
        setSummary(s.data ?? []);
        setCoaches(c.data?.coaches ?? []);
        setEvaluators(c.data?.evaluators ?? []);
      })
      .catch((reason) => {
        if (!cancelled) {
          setDetail(null);
          setError(reason?.status === 403 ? "É necessário acesso à Captação neste clube para gerenciar a cobertura." : "Não foi possível carregar esta competição.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [competitionId, tenantId, revision]);

  const setTab = (next: string) => {
    const search = new URLSearchParams(params.toString());
    search.set("tab", next);
    search.set("tenantId", tenantId);
    router.replace(`/dashboard/futebol/captacao/competicoes/${competitionId}?${search.toString()}`);
  };

  const header = useMemo(() => {
    if (!detail) return null;
    return (
      <div className="rounded-xl border border-[#00205B]/40 bg-gradient-to-r from-[#00205B]/25 via-zinc-950/60 to-[#C8102E]/10 p-4 md:p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[#00205B]/40 text-white">
            <Trophy className="h-7 w-7" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-tight md:text-2xl">{detail.name}</h2>
            <p className="text-sm text-muted-foreground">
              Temporada {detail.season} · {detail.startsOn?.slice(0, 10)} — {detail.endsOn?.slice(0, 10)}
            </p>
            <p className="text-xs text-muted-foreground">
              {detail.groups.length} grupos · {detail.clubs.length} clubes · {detail.fixtures.length} jogos
            </p>
            {detail.sourceUrl ? (
              <a className="text-xs text-primary underline" href={detail.sourceUrl} target="_blank" rel="noreferrer">
                Documento oficial
              </a>
            ) : null}
          </div>
        </div>
        <nav className="mt-4 flex gap-1 overflow-x-auto pb-1">
          {TABS.filter(item => item.id !== "camisas" || detail.capabilities?.canEditMatch).map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={tab === item.id ? "default" : "ghost"}
              className={cn("shrink-0 min-h-9", tab === item.id && "bg-violet-600 hover:bg-violet-600/90")}
              onClick={() => setTab(item.id)}
            >
              {item.id === "minha" ? (detail.features?.officialTableSync ? "Minha Copinha" : "Minha " + detail.name) : item.label}
            </Button>
          ))}
          {LINKS.map((item) => (
            <Button key={item.id} type="button" size="sm" variant="outline" className="shrink-0 min-h-9" asChild>
              <Link href={item.href(competitionId, tenantId)}>{item.label}</Link>
            </Button>
          ))}
        </nav>
      </div>
    );
  }, [detail, tab, competitionId, tenantId, params, router]);

  if (loading) {
    return (
      <Cup360PageShell>
        <div className="flex justify-center py-16">
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
        </div>
      </Cup360PageShell>
    );
  }

  if (error || !detail) {
    return (
      <Cup360PageShell>
        <p className="text-sm text-amber-200" role="alert">{error || "Competição não encontrada."}</p>
        <Button type="button" variant="outline" className="mt-3" asChild>
          <Link href={`/dashboard/futebol/captacao/competicoes?tenantId=${tenantId}`}>Voltar ao diretório</Link>
        </Button>
      </Cup360PageShell>
    );
  }

  return (
    <Cup360PageShell
      actions={
        <Button type="button" variant="outline" size="sm" asChild>
          <Link href={`/dashboard/futebol/captacao/competicoes?tenantId=${tenantId}`}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Competições
          </Link>
        </Button>
      }
    >
      {header}

      {tab === "camisas" && detail.capabilities?.canEditMatch && <ShirtIdentification key={detail.id} competitionId={detail.id} />}
      {tab === "overview" ? (
        <PageSection title="Painel executivo">
          {detail.capabilities?.canEditMatch && <div className="mb-4 flex flex-wrap items-center gap-2">
            <NativeSelect className="max-w-sm" aria-label="Coordenador responsável" value={coordinator} onChange={e => setCoordinator(e.target.value)}>
              <option value="">Sem coordenador</option>
              {coaches.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </NativeSelect>
            <Button variant="outline" onClick={() => void api.patch(`/captacao/competitions/${detail.id}/coordinator`, { coordinatorUserId: coordinator || null })
              .then(() => { setNotice("Coordenador atualizado."); refresh(); }).catch(() => setNotice("Falha ao atualizar. Confira o responsável e tente novamente."))}>Salvar coordenador</Button>
            <Button variant="outline" onClick={() => void api.post(`/captacao/competitions/${detail.id}/fixtures/knockout`, { label: "Fase eliminatória" })
              .then(() => { setNotice("Vaga reservada."); refresh(); }).catch(() => setNotice("Falha ao reservar a vaga. Tente novamente."))}>Reservar mata-mata</Button>
            {notice && <p role="status">{notice}</p>}
          </div>}
          <CompetitionOverviewPanel
            competitionId={competitionId}
            tenantId={tenantId}
            fixtures={detail.fixtures}
            summary={summary}
            onFilterTab={setTab}
          />
          {detail.capabilities?.canEditMatch && detail.features?.officialTableSync ? (
            <div className="mt-6">
              <CopinhaSync id={detail.id} onApplied={refresh} />
            </div>
          ) : null}
        </PageSection>
      ) : null}

      {tab === "jogos" ? (
        <PageSection title="Calendário de jogos">
          <CompetitionCalendar
            fixtures={detail.fixtures}
            groups={detail.groups}
            coaches={coaches}
            refresh={refresh}
            canEditMatch={!!detail.capabilities?.canEditMatch}
          />
        </PageSection>
      ) : null}

      {tab === "classificacao" ? (
        <PageSection title="Classificação">
          <CompetitionStandingsPanel fixtures={detail.fixtures} groups={detail.groups} />
        </PageSection>
      ) : null}

      {tab === "clubes" ? (
        <PageSection title="Clubes por grupo">
          <div className="grid gap-3 md:grid-cols-2">
            {[...detail.groups, { id: "none", name: "Sem grupo", city: null, clubs: detail.clubs.filter(c => !c.groupId) }]
              .filter(g => g.clubs.length).map((group) => (
              <div key={group.id} className="rounded-lg border border-border/60 p-3">
                <p className="font-medium">{group.name}{group.city ? ` · ${group.city}` : ""}</p>
                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {group.clubs.map((club) => (
                    <CrestRegistration key={club.id} club={club} competitionId={detail.id} refresh={refresh} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </PageSection>
      ) : null}

      {tab === "avaliadores" ? (
        <PageSection title="Acompanhamento por jogo">
          {summary.length ? summary.map((row) => (
            <div key={row.fixtureId} className="mb-3 space-y-2 rounded-lg border border-border/60 p-3 text-sm">
              <p className="font-medium">{row.home} × {row.away}</p>
              <p>{row.coaches.map((c) => `${c.name ?? "Treinador"} (${assignmentLabel(c.status)})`).join(", ") || "Sem designação"}</p>
              <p>
                Acima de 7: {row.bands.above_7} · 5–7: {row.bands.from_5_to_7} · Abaixo de 5: {row.bands.below_5} · Sem nota: {row.bands.unevaluated}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" asChild>
                  <Link href={`/dashboard/futebol/captacao/competicoes/jogos/${row.fixtureId}`}>Abrir partida</Link>
                </Button>
                {row.coaches.filter((c) => c.status === "completed").map((coach) => (
                  <Button key={coach.id} type="button" size="sm" variant="ghost" onClick={() => setReopen({ fixtureId: row.fixtureId, userId: coach.id, name: coach.name ?? "treinador" })}>
                    Reabrir {coach.name ?? "avaliação"}
                  </Button>
                ))}
              </div>
            </div>
          )) : <p className="text-sm text-muted-foreground">Sem resumo de avaliações nesta competição.</p>}
        </PageSection>
      ) : null}

      {tab === "minha" && <AssignedMatches tenantId={detail.tenantId} competition={detail} />}
      {tab === "cobertura" && (detail.tenantId === tenantId ?
        <CoveragePanel key={detail.id} competition={detail} coaches={evaluators} refresh={refresh} /> :
        <p role="alert">Selecione a empresa da competição para gerenciar a cobertura.</p>)}

      <AlertDialog open={reopen != null} onOpenChange={(open) => !open && setReopen(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reabrir avaliação?</AlertDialogTitle>
            <AlertDialogDescription>As notas de {reopen?.name} permanecem registradas.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (!reopen) return;
              void api.post(`/captacao/competitions/fixtures/${reopen.fixtureId}/status`, { action: "reopen", userId: reopen.userId }).then(refresh);
              setReopen(null);
            }}>Reabrir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Cup360PageShell>
  );
}

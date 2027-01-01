"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Cup360PageShell, PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { DEFAULT_REPORT_PRINT_CONFIG, printReportDocument } from "@/lib/report-print-engine";
import { wrapPrintRootDocument } from "@/lib/report-print-layout";

type Profile = {
  competition: { id: string; name: string; season: string; tenantId: string };
  methodology: string;
  preliminary: boolean;
  threshold: number;
  flaggedMatches: string[];
  identity: { prospectId: string | null; federation: string; sourceIdentity: string; playerName?: string | null; clubs?: Array<string | null> };
  competitions?: Array<{ id: string; name: string; season: string | null; category: string | null; displayAverage: string | null; matches: number }>;
  athlete: {
    athleteId: string;
    name: string;
    clubName: string | null;
    position: string | null;
    positionKnown: boolean;
    age: number | null;
    ageKnown: boolean;
    matches: number;
    evaluations: number;
    evaluators: number;
    displayAverage: string | null;
    stars: number | null;
    highest: number | null;
    lowest: number | null;
    review: boolean;
    matchRatings: Array<{
      fixtureId: string;
      matchLabel: string;
      opponent: string | null;
      dateLabel: string | null;
      homeScore: number | null;
      awayScore: number | null;
      average: number;
      spread: number | null;
      review: boolean;
      scores: Array<{ highlight?: string; assessmentKind?: string; recommendation?: string | null; evaluatorUserId?: string; evaluatorName: string | null; score: number; observation: string | null; technicalNotes: string | null; observations: Array<{ minute: number; text: string }> | null; videoNote: string | null; assignmentStatus: string | null }>;
    }>;
  };
};

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function AthleteScoutingProfile({ athleteId }: { athleteId: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const tenantId = params.get("tenantId") ?? "";
  const competitionId = params.get("competition") ?? "";
  const [data, setData] = useState<Profile | null>(null);
  const [monitor, setMonitor] = useState<{ id: string; stage: string; kinds: string[]; tasks: Array<{ id: string; title: string; status: string }>; nextAction: string | null } | null>(null);
  const [upcoming, setUpcoming] = useState<Array<{ fixtureId: string; competition: string; dateLabel: string | null; timeLabel: string | null; opponent: string; participation: string }>>([]);
  const [threshold, setThreshold] = useState("2");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<{ open: boolean; title: string; message: string }>({ open: false, title: "", message: "" });

  useEffect(() => {
    const mode = params.get("mode") ?? "finalized";
    const filters = params.toString();
    const request = tenantId
      ? api.get<Profile>(`/captacao/competitions/athletes/${athleteId}/dossier?tenantId=${tenantId}&${filters}`)
      : competitionId
        ? api.get<Profile>(`/captacao/competitions/${competitionId}/athletes/${athleteId}?mode=${mode}&divergence=${threshold}`)
        : null;
    if (!request) return;
    void request.then((res) => {
      setData(res.data);
      const owner = res.data.competition.tenantId;
      return api.get<{ rows: Array<{ id: string; stage: string; kinds: string[]; tasks: Array<{ id: string; title: string; status: string }>; nextAction: string | null }> }>(`/captacao/monitoring?tenantId=${owner}&athleteId=${athleteId}`);
    }).then((res) => {
      if (!res) return;
      const row = res.data.rows[0] ?? null;
      setMonitor(row);
      if (row) return api.get<typeof upcoming>(`/captacao/monitoring/${row.id}/upcoming`).then((next) => setUpcoming(next.data ?? []));
      setUpcoming([]);
    }).catch((reason: Error) => setError(reason.message));
  }, [athleteId, competitionId, params, threshold, tenantId]);

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/dashboard/futebol/captacao/competicoes/atletas/${athleteId}?${next.toString()}`);
  }

  function printDossier() {
    if (!data) return;
    const matches = data.athlete.matchRatings.map((match) => `<section><h2>${escapeHtml(match.matchLabel)}</h2><p>${escapeHtml(match.dateLabel ?? "Data não publicada")} · adversário ${escapeHtml(match.opponent ?? "não informado")} · média ${match.average.toFixed(2)}</p>${match.homeScore == null ? "<p>Placar oficial não publicado.</p>" : `<p>Placar oficial ${match.homeScore} x ${match.awayScore ?? 0}</p>`}<ul>${match.scores.map((score) => `<li>${escapeHtml(score.evaluatorName ?? "Treinador")}: ${score.score.toFixed(1)} — ${escapeHtml(score.observation ?? "")}</li>`).join("")}</ul></section>`).join("");
    printReportDocument(wrapPrintRootDocument({
      title: data.athlete.name,
      styles: "h2{font-size:14px;margin:12px 0 4px}",
      headerHtml: `<strong>${escapeHtml(data.competition.name)}</strong>`,
      metaHtml: `<p>${data.preliminary ? "Relatório preliminar" : "Relatório consolidado"} · ${escapeHtml(data.competition.season)}</p><p>${escapeHtml(data.methodology)}</p>`,
      bodyHtml: `<h1>${escapeHtml(data.athlete.name)}</h1><p>${escapeHtml(data.athlete.clubName ?? "Clube não informado")} · ${data.athlete.positionKnown ? escapeHtml(data.athlete.position ?? "") : "Posição não informada"} · ${data.athlete.ageKnown ? `${data.athlete.age} anos` : "Idade não verificada"}</p><p>Média ${data.athlete.displayAverage ?? "—"} em ${data.athlete.matches} jogos, ${data.athlete.evaluations} avaliações e ${data.athlete.evaluators} avaliadores.</p>${matches}`,
      footerHtml: "<span>CUP360 · captação</span>",
      config: DEFAULT_REPORT_PRINT_CONFIG,
    }));
  }

  return (
    <Cup360PageShell actions={<Button type="button" variant="outline" onClick={printDossier}>PDF</Button>}>
      {error ? <p className="text-sm text-amber-200">{error}</p> : null}
      {data ? (
        <>
          <PageSection title={data.athlete.name}>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Input value={params.get("club") ?? ""} onChange={(event) => updateFilter("club", event.target.value)} placeholder="Clube" className="h-11 text-foreground" />
              <Input value={params.get("category") ?? ""} onChange={(event) => updateFilter("category", event.target.value)} placeholder="Categoria" className="h-11 text-foreground" />
              <Input value={params.get("seasons") ?? ""} onChange={(event) => updateFilter("seasons", event.target.value)} placeholder="Temporadas" className="h-11 text-foreground" />
              <NativeSelect value={params.get("evaluatorId") ?? ""} onChange={(event) => updateFilter("evaluatorId", event.target.value)}>
                <option value="">Avaliador</option>
                {[...new Map(data.athlete.matchRatings.flatMap((match) => match.scores.filter((score) => score.evaluatorUserId).map((score) => [score.evaluatorUserId as string, score.evaluatorName ?? "Treinador"])))].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </NativeSelect>
              <Input type="date" value={params.get("from") ?? ""} onChange={(event) => updateFilter("from", event.target.value)} className="h-11 text-foreground" />
              <Input type="date" value={params.get("to") ?? ""} onChange={(event) => updateFilter("to", event.target.value)} className="h-11 text-foreground" />
              <NativeSelect value={params.get("mode") ?? "finalized"} onChange={(event) => updateFilter("mode", event.target.value)}>
                <option value="finalized">Consolidado</option>
                <option value="preliminary">Preliminar</option>
              </NativeSelect>
            </div>
            <p className="text-sm">{data.competition.name} · {data.preliminary ? "Preliminar" : "Consolidado"}{data.athlete.review ? " · em revisão" : ""}</p>
            <p className="text-sm">{data.athlete.clubName ?? "Clube não informado"} · {data.athlete.positionKnown ? data.athlete.position : "Posição não informada"} · {data.athlete.ageKnown ? `${data.athlete.age} anos` : "Idade não verificada"}</p>
            <p className="text-sm">{data.identity.federation}: {data.identity.sourceIdentity}{data.identity.playerName ? ` · atleta interno ${data.identity.playerName}` : ""}</p>
            {data.identity.clubs?.length ? <p className="text-sm">Clubes no recorte: {data.identity.clubs.filter(Boolean).join(", ")}</p> : null}
            {data.competitions?.map((item) => <p key={item.id} className="text-sm">{item.name} · {item.season ?? "temporada não informada"} · {item.category ?? "categoria não informada"} · média {item.displayAverage ?? "—"} · {item.matches} jogos</p>)}
            <p className="text-sm">Média {data.athlete.displayAverage ?? "—"}{data.athlete.stars != null ? ` · ${data.athlete.stars.toFixed(2)}★` : ""} · maior {data.athlete.highest?.toFixed(2) ?? "—"} · menor {data.athlete.lowest?.toFixed(2) ?? "—"} · {data.athlete.evaluators} avaliadores</p>
            <p className="text-sm text-muted-foreground">{data.methodology}</p>
            {monitor ? <p className="text-sm">Monitoramento: {monitor.stage} · {monitor.kinds.join(", ") || "sem interesse classificado"} · {monitor.nextAction ?? "sem próxima ação"}</p> : null}
            {monitor?.tasks.map((task) => <p key={task.id} className="text-sm">Tarefa: {task.title} · {task.status}</p>)}
            {upcoming.map((match) => <p key={match.fixtureId} className="text-sm">{match.competition} · {match.dateLabel ?? "Data não publicada"} {match.timeLabel ?? ""} · {match.opponent} · {match.participation === "confirmado" ? "Relacionado na súmula" : "Clube joga, participação não confirmada"}</p>)}
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void api.post("/captacao/monitoring", { athleteId }).then(() => setFeedback({ open: true, title: "Monitoramento", message: "Atleta incluído no monitoramento. Nenhum contato foi feito." })).catch((reason: Error) => setFeedback({ open: true, title: "Não foi possível monitorar", message: reason.message }))}>Monitorar atleta</Button>
          </PageSection>
          <PageSection title="Evolução">
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.athlete.matchRatings.map((match) => ({ label: match.dateLabel ?? match.matchLabel, value: Number(match.average.toFixed(2)) }))}>
                  <XAxis dataKey="label" hide />
                  <YAxis domain={[0, 10]} width={28} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#fbbf24" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </PageSection>
          <PageSection title="Jogos" action={<Input value={threshold} onChange={(event) => setThreshold(event.target.value)} className="h-11 w-24 text-foreground" aria-label="Diferença mínima" />}>
            {data.athlete.matchRatings.map((match) => (
              <article key={match.fixtureId} className="space-y-1 rounded border border-border p-3 text-sm">
                <p className="font-medium">{match.matchLabel}</p>
                <p>{match.dateLabel ?? "Data não publicada"} · {match.opponent ?? "Adversário não informado"} · média {match.average.toFixed(2)}{match.spread != null ? ` · diferença ${match.spread.toFixed(2)}` : ""}{match.review ? " · em revisão" : ""}{data.flaggedMatches.includes(match.fixtureId) ? " · observação adicional útil" : ""}</p>
                <p>{match.homeScore == null ? "Placar oficial não publicado." : `Placar oficial ${match.homeScore} x ${match.awayScore ?? 0}`}</p>
                <Link className="underline" href={`/dashboard/futebol/captacao/competicoes/jogos/${match.fixtureId}`}>Abrir avaliação do jogo</Link>
                {match.scores.map((score) => (
                  <div key={score.evaluatorUserId ?? score.evaluatorName}>
                    <p>{score.evaluatorName ?? "Treinador"} · {score.score.toFixed(1)} · {score.assessmentKind === "complementary" ? "Avaliação complementar" : "Avaliação oficial"}</p>
                    {score.highlight && <p>Monitoramento · {score.highlight}</p>}
                    {score.recommendation && <p>Recomendação · {score.recommendation}</p>}
                    {score.observation ? <p>{score.observation}</p> : null}
                    {score.technicalNotes ? <p>{score.technicalNotes}</p> : null}
                    {score.observations?.map((note) => <p key={`${note.minute}-${note.text}`}>{note.minute} min: {note.text}</p>)}
                    {score.videoNote ? <p>Vídeo: {score.videoNote}</p> : null}
                  </div>
                ))}
              </article>
            ))}
          </PageSection>
        </>
      ) : null}
      <FeedbackModal open={feedback.open} onOpenChange={(open) => setFeedback((current) => ({ ...current, open }))} title={feedback.title} message={feedback.message} />
    </Cup360PageShell>
  );
}

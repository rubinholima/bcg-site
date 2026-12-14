"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectField } from "@/components/ui/native-select";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { AnaliseDesempenhoShell } from "@/components/dashboard/futebol/analise-desempenho/AnaliseDesempenhoShell";
import {
  ANALISE_DESEMPENHO_BASE,
  useAnaliseDesempenhoQuery,
} from "@/components/dashboard/futebol/analise-desempenho/AnaliseDesempenhoFilters";
import { FeedbackModal } from "@/components/ui/feedback-modal";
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
import { api } from "@/lib/api";
import type { AnalysisSessionKind } from "@/lib/performance-analysis-types";

type MatchOption = { id: string; label: string; matchDate: string };
type TrainingOption = { trainingSessionId: string; sessionDate: string; objectives: string | null };

function lookupDenied(err: unknown): boolean {
  const message = err instanceof Error ? err.message : "";
  return /403|401|acesso negado|não autenticado|forbidden/i.test(message);
}

type PendingAnalysisSession = {
  id: string;
  tenantId: string;
  kind: AnalysisSessionKind;
  postMatch: boolean;
  fmfMatchReportId: string;
  trainingSessionId: string;
  opponentProfileId: string;
};

export default function NovaAnaliseDesempenhoPage() {
  const router = useRouter();
  const { tenantId, category, qs } = useAnaliseDesempenhoQuery();
  const [kind, setKind] = useState<AnalysisSessionKind>("MATCH");
  const [title, setTitle] = useState("");
  const [sessionCategory, setSessionCategory] = useState(category);
  const [fmfMatchReportId, setFmfMatchReportId] = useState("");
  const [trainingSessionId, setTrainingSessionId] = useState("");
  const [games, setGames] = useState<MatchOption[]>([]);
  const [trainings, setTrainings] = useState<TrainingOption[]>([]);
  const [lookupNotice, setLookupNotice] = useState("");
  const pendingSession = useRef<PendingAnalysisSession | null>(null);
  const creatingRef = useRef(false);
  const [contextChoiceOpen, setContextChoiceOpen] = useState(false);
  const [videoTitle, setVideoTitle] = useState("Transmissão");
  const [videoType, setVideoType] = useState("YOUTUBE");
  const [externalUrl, setExternalUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [postMatch, setPostMatch] = useState(false);
  const [opponentProfileId, setOpponentProfileId] = useState("");
  const [opponentProfiles, setOpponentProfiles] = useState<Array<{ id: string; opponentName: string }>>([]);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    setSessionCategory(category);
  }, [category]);

  useEffect(() => {
    if (!tenantId) return;
    const params = new URLSearchParams({ tenantId });
    if (category) params.set("category", category);
    const denied: string[] = [];
    const failed: string[] = [];
    const mark = (label: string, err: unknown) => {
      if (lookupDenied(err)) denied.push(label);
      else failed.push(label);
    };
    void Promise.all([
      api.get<MatchOption[]>(`/performance-analysis/match-reports?${params}`)
        .then(({ data }) => setGames(Array.isArray(data) ? data : []))
        .catch((err) => { setGames([]); mark("partidas", err); }),
      api.get<TrainingOption[]>(`/performance-analysis/training-sessions?${params}`)
        .then(({ data }) => setTrainings(Array.isArray(data) ? data : []))
        .catch((err) => { setTrainings([]); mark("treinos", err); }),
      api.get<Array<{ id: string; opponentName: string }>>(`/performance-analysis/opponent-profiles?${params}`)
        .then(({ data }) => setOpponentProfiles(Array.isArray(data) ? data : []))
        .catch((err) => { setOpponentProfiles([]); mark("adversários", err); }),
      api.get<Array<{ id: string; name: string }>>(`/performance-analysis/staff?${params}`)
        .then(() => undefined)
        .catch((err) => { mark("comissão", err); }),
    ]).then(() => {
      const parts = [
        denied.length ? `Sem permissão para carregar: ${denied.join(", ")}.` : "",
        failed.length ? `Não foi possível carregar: ${failed.join(", ")}.` : "",
      ].filter(Boolean);
      setLookupNotice(parts.join(" "));
    });
  }, [tenantId, category]);

  function currentSessionContext(): Omit<PendingAnalysisSession, "id"> {
    return {
      tenantId: tenantId ?? "",
      kind,
      postMatch,
      fmfMatchReportId: kind === "MATCH" ? fmfMatchReportId : "",
      trainingSessionId: kind === "TRAINING" ? trainingSessionId : "",
      opponentProfileId: kind === "OPPONENT" ? opponentProfileId : "",
    };
  }

  function samePendingContext(pending: PendingAnalysisSession) {
    const current = currentSessionContext();
    return (
      pending.tenantId === current.tenantId &&
      pending.kind === current.kind &&
      pending.postMatch === current.postMatch &&
      pending.fmfMatchReportId === current.fmfMatchReportId &&
      pending.trainingSessionId === current.trainingSessionId &&
      pending.opponentProfileId === current.opponentProfileId
    );
  }

  async function handleCreate(decision?: "resume" | "new") {
    if (!tenantId || !title.trim()) {
      setFeedback({ title: "Campos obrigatórios", message: "Informe o título da análise." });
      return;
    }
    if (creatingRef.current) return;
    const pending = pendingSession.current;
    if (pending && decision !== "resume" && decision !== "new" && !samePendingContext(pending)) {
      setContextChoiceOpen(true);
      return;
    }
    creatingRef.current = true;
    setSaving(true);
    setContextChoiceOpen(false);
    const reuse = Boolean(pending && decision !== "new" && (decision === "resume" || samePendingContext(pending)));
    try {
      if (!reuse && kind === "OPPONENT" && !opponentProfileId) {
        setFeedback({
          title: "Perfil adversário",
          message: "Selecione um perfil de adversário ou crie um em Adversário antes.",
        });
        return;
      }
      let sessionId = reuse ? pending?.id ?? null : null;
      if (!sessionId) {
        const context = currentSessionContext();
        const { data: session } = await api.post<{ id: string }>("/performance-analysis/sessions", {
          tenantId,
          kind: postMatch ? "MATCH" : kind,
          status: postMatch ? "review" : undefined,
          title: title.trim(),
          category: sessionCategory || null,
          fmfMatchReportId: context.fmfMatchReportId || null,
          trainingSessionId: context.trainingSessionId || null,
          opponentProfileId: context.opponentProfileId || null,
        });
        sessionId = session.id;
        pendingSession.current = { id: sessionId, ...context };
      }
      if (videoTitle.trim()) {
        await api.post(`/performance-analysis/sessions/${sessionId}/video-sources`, {
          sourceType: videoType,
          title: videoTitle.trim(),
          cameraLabel: "Principal",
          externalUrl: videoType !== "UPLOAD" ? externalUrl.trim() : undefined,
        });
      }
      pendingSession.current = null;
      if (decision === "resume" && pending) {
        const params = new URLSearchParams(qs || "");
        if (pending.tenantId) params.set("tenantId", pending.tenantId);
        const next = params.toString();
        router.push(`${ANALISE_DESEMPENHO_BASE}/sessoes/${sessionId}${next ? `?${next}` : ""}`);
      } else if (kind === "OPPONENT" && opponentProfileId) {
        router.push(`${ANALISE_DESEMPENHO_BASE}/adversarios/${opponentProfileId}${qs ? `?${qs}` : ""}`);
      } else if (postMatch) {
        router.push(`${ANALISE_DESEMPENHO_BASE}/sessoes?status=review${qs ? `&${qs.replace(/^\?/, "")}` : ""}`);
      } else {
        router.push(`${ANALISE_DESEMPENHO_BASE}/sessoes/${sessionId}${qs ? `?${qs}` : ""}`);
      }
    } catch (err) {
      setFeedback({
        title: pendingSession.current ? "Vídeo não registrado" : "Erro",
        message: pendingSession.current
          ? "A sessão já foi criada. Com a mesma empresa, tipo e vínculo, a nova tentativa registra o vídeo nela."
          : err instanceof Error ? err.message : "Não foi possível criar a sessão.",
      });
    } finally {
      creatingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <AnaliseDesempenhoShell title="Nova análise">
      <PageSection className="mt-4 max-w-2xl space-y-4">
        <div>
          <label className="mb-1 block text-sm text-muted-foreground">Tipo</label>
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as AnalysisSessionKind)}>
            <option value="MATCH">Jogo</option>
            <option value="TRAINING">Treino</option>
            <option value="OPPONENT">Adversário</option>
            <option value="OTHER">Outro</option>
          </NativeSelect>
        </div>

        {kind === "MATCH" ? (
          <NativeSelectField
            value={fmfMatchReportId}
            onChange={(e) => {
              setFmfMatchReportId(e.target.value);
              const g = games.find((x) => x.id === e.target.value);
              if (g && !title.trim()) {
                setTitle(`${g.label} · ${g.matchDate.slice(0, 10)}`);
              }
            }}
            placeholder="Vincular partida (opcional)"
            options={[
              { value: "", label: "Sem vínculo" },
              ...games.map((g) => ({
                value: g.id,
                label: `${g.label} — ${g.matchDate.slice(0, 10)}`,
              })),
            ]}
          />
        ) : null}

        {kind === "OPPONENT" ? (
          <NativeSelectField
            value={opponentProfileId}
            onChange={(e) => setOpponentProfileId(e.target.value)}
            placeholder="Perfil do adversário"
            options={[
              { value: "", label: "Selecione…" },
              ...opponentProfiles.map((p) => ({ value: p.id, label: p.opponentName })),
            ]}
          />
        ) : null}

        {kind === "MATCH" ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={postMatch}
              onChange={(e) => setPostMatch(e.target.checked)}
              className="h-4 w-4"
            />
            Análise pós-jogo (MATCH em revisão)
          </label>
        ) : null}

        {kind === "TRAINING" ? (
          <NativeSelectField
            value={trainingSessionId}
            onChange={(e) => setTrainingSessionId(e.target.value)}
            placeholder="Vincular treino (opcional)"
            options={[
              { value: "", label: "Sem vínculo" },
              ...trainings.map((t) => ({
                value: t.trainingSessionId,
                label: `${t.sessionDate?.slice(0, 10) ?? "Treino"} — ${t.objectives?.slice(0, 40) ?? t.trainingSessionId}`,
              })),
            ]}
          />
        ) : null}

        <Input
          placeholder="Título da sessão"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="text-foreground"
        />

        <Input
          placeholder="Categoria"
          value={sessionCategory}
          onChange={(e) => setSessionCategory(e.target.value)}
          className="text-foreground"
        />

        <div className="rounded-lg border border-border p-4 space-y-3">
          <p className="text-sm font-medium">Primeira fonte de vídeo</p>
          <NativeSelect value={videoType} onChange={(e) => setVideoType(e.target.value)}>
            <option value="YOUTUBE">YouTube</option>
            <option value="EXTERNAL_URL">URL externa</option>
            <option value="UPLOAD">Upload (depois na sessão)</option>
          </NativeSelect>
          <Input
            placeholder="Nome da fonte"
            value={videoTitle}
            onChange={(e) => setVideoTitle(e.target.value)}
            className="text-foreground"
          />
          {videoType !== "UPLOAD" ? (
            <Input
              placeholder="URL do vídeo"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              className="text-foreground"
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Após criar, envie o arquivo na página da sessão.
            </p>
          )}
        </div>

        {lookupNotice ? <p className="text-sm text-amber-200">{lookupNotice}</p> : null}
        <Button type="button" disabled={saving || !tenantId} onClick={() => void handleCreate()}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Criar sessão
        </Button>
      </PageSection>

      <AlertDialog open={contextChoiceOpen} onOpenChange={setContextChoiceOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sessão já criada</AlertDialogTitle>
            <AlertDialogDescription>
              A empresa, o tipo ou o vínculo mudou. A sessão anterior permanece.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => void handleCreate("new")}>Criar nova sessão</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleCreate("resume")}>
              Continuar na sessão anterior
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <FeedbackModal
        open={Boolean(feedback)}
        onOpenChange={() => setFeedback(null)}
        title={feedback?.title ?? ""}
        message={feedback?.message ?? ""}
      />
    </AnaliseDesempenhoShell>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useTryoutProspect } from "./useTryoutProspect";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, Save, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FeedbackModal, type FeedbackVariant } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import Image from "next/image";
import { getPublicImageUrl } from "@/lib/media-url";
import { formatDateDayMonYear } from "@/lib/format-date";
import { getPositionLabel } from "@/lib/football-positions";
import { buildCaptacaoSchedulerWhatsAppUrl } from "@/lib/captacao-scheduler";
import { CaptacaoManagerDecisionPanel } from "./CaptacaoManagerDecisionPanel";
import {
  type Scout,
  type SchedulerNotification,
  type ManagerEmailNotification,
  labelForStage,
  labelForPriority,
  labelForRecommendation,
  labelForEvaluationOutcome,
  formatScoutingRating,
  labelForCtScheduleStatus,
  ctScheduleBadgeClass,
  priorityBadgeClass,
  stageBadgeClass,
  emptyDimensionEvals,
  buildReportDimensions,
} from "@/lib/captacao-types";
import { CaptacaoReportDetailDialog } from "./CaptacaoReportDetailDialog";
import {
  CaptacaoEvaluationFields,
  EMPTY_EVALUATION_FORM,
  type CaptacaoEvaluationFormValues,
} from "./CaptacaoEvaluationFields";
import { CaptacaoProspectCtSchedule } from "./CaptacaoProspectCtSchedule";
import { TryoutProspectWorkflowPanel } from "./TryoutProspectWorkflowPanel";

function InfoBlock({ label, value }: { label: string; value?: string | null }) {
  if (!value?.trim()) return null;
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-sm">{value}</div>
    </div>
  );
}

function formatLodging(needsLodging?: boolean | null, presentationDate?: string | null) {
  if (needsLodging === true) return "Sim — precisa alojar";
  if (needsLodging === false) {
    const date = presentationDate
      ? formatDateDayMonYear(new Date(`${presentationDate}T12:00:00`))
      : null;
    return date ? `Não · apresentação ${date}` : "Não";
  }
  return null;
}

export function CaptacaoProspectProfile() {
  const params = useParams();
  const searchParams = useSearchParams();
  const prospectId = typeof params.id === "string" ? params.id : "";
  const tenantId = searchParams.get("tenantId") ?? "";
  const gerenteDecisaoParam = searchParams.get("gerenteDecisao");
  const gerenteDecisaoInitial =
    gerenteDecisaoParam === "aprovado" || gerenteDecisaoParam === "reprovado"
      ? gerenteDecisaoParam
      : null;

  return (
    <ProspectProfileContent
      key={JSON.stringify([tenantId, prospectId])}
      prospectId={prospectId}
      tenantId={tenantId}
      gerenteDecisaoInitial={gerenteDecisaoInitial}
    />
  );
}

function ProspectProfileContent({ prospectId, tenantId, gerenteDecisaoInitial }: {
  prospectId: string;
  tenantId: string;
  gerenteDecisaoInitial: "aprovado" | "reprovado" | null;
}) {
  const { data: prospect, loading, reload: loadProspect } = useTryoutProspect(prospectId, tenantId);
  const [scouts, setScouts] = useState<Scout[]>([]);
  const [saving, setSaving] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [evalForm, setEvalForm] = useState<CaptacaoEvaluationFormValues>({
    ...EMPTY_EVALUATION_FORM,
  });
  const [dimensionEvals, setDimensionEvals] = useState(emptyDimensionEvals());
  const [feedback, setFeedback] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: FeedbackVariant;
  }>({ open: false, title: "", message: "", variant: "info" });

  useEffect(() => {
    if (!prospect) return;
    setEvalForm((prev) => ({
      ...prev,
      scoutId: prospect.scoutId ?? prev.scoutId,
      needsLodging: prospect.needsLodging === true ? "sim" : prospect.needsLodging === false ? "nao" : "",
      presentationDate: prospect.presentationDate ?? "",
    }));
  }, [prospect]);

  useEffect(() => {
    const tid = prospect?.tenantId ?? tenantId;
    if (!tid) return;
    api
      .get<Scout[]>(`/captacao/scouts?tenantId=${tid}&active=true`)
      .then(({ data }) => setScouts(Array.isArray(data) ? data : []))
      .catch(() => setScouts([]));
  }, [prospect?.tenantId, tenantId]);

  async function handleSaveEvaluation(e: React.FormEvent) {
    e.preventDefault();
    if (!prospect) return;
    if (!evalForm.scoutId) {
      setFeedback({
        open: true,
        title: "Captador obrigatório",
        message: "Selecione o captador responsável pela avaliação.",
        variant: "warning",
      });
      return;
    }
    if (
      evalForm.evaluationOutcome === "aprovado" &&
      evalForm.needsLodging === "nao" &&
      !evalForm.presentationDate
    ) {
      setFeedback({
        open: true,
        title: "Data de apresentação",
        message: "Informe a data de apresentação quando o atleta não precisa de alojamento.",
        variant: "warning",
      });
      return;
    }

    setSaving(true);
    try {
      const dimensions = buildReportDimensions(dimensionEvals);
      const { data } = await api.post<{
        schedulerNotification?: SchedulerNotification | null;
        managerEmail?: ManagerEmailNotification | null;
      }>("/captacao/reports", {
        tenantId: prospect.tenantId,
        prospectId: prospect.id,
        scoutId: evalForm.scoutId,
        observationType: "ao_vivo",
        recommendation: evalForm.recommendation,
        evaluationOutcome: evalForm.evaluationOutcome,
        overallRating: evalForm.overallRating ? Number(evalForm.overallRating) : undefined,
        needsLodging:
          evalForm.needsLodging === "sim"
            ? true
            : evalForm.needsLodging === "nao"
              ? false
              : undefined,
        presentationDate:
          evalForm.needsLodging === "nao" ? evalForm.presentationDate || undefined : undefined,
        ...dimensions,
        strengths: evalForm.strengths || undefined,
        weaknesses: evalForm.weaknesses || undefined,
        scoutNotes: evalForm.scoutNotes || undefined,
      });

      loadProspect();
      setDimensionEvals(emptyDimensionEvals());

      if (evalForm.evaluationOutcome === "aprovado") {
        if (data.managerEmail?.sent) {
          setFeedback({
            open: true,
            title: "Avaliação salva",
            message: "E-mail enviado ao gerente para aprovação.",
            variant: "success",
          });
        } else {
          setFeedback({
            open: true,
            title: "Avaliação salva",
            message:
              data.managerEmail?.error ??
              "Não foi possível enviar o e-mail ao gerente. Verifique CAPTACAO_MANAGER_EMAIL no servidor.",
            variant: "warning",
          });
        }
      } else if (evalForm.evaluationOutcome === "para_teste" && data.schedulerNotification?.whatsappUrl) {
        setFeedback({
          open: true,
          title: "Avaliação salva",
          message: "Encaminhado para teste. Use o botão abaixo para avisar o agendamento no WhatsApp.",
          variant: "success",
        });
      } else {
        setFeedback({
          open: true,
          title: "Avaliação salva",
          message: "Notas registradas no perfil do atleta.",
          variant: "success",
        });
      }
    } catch {
      setFeedback({
        open: true,
        title: "Erro",
        message: "Não foi possível salvar a avaliação.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  const waMessage = prospect
    ? [
        "BCG Captação — agendar avaliação do observado",
        "",
        `Atleta: ${prospect.name}`,
        prospect.position ? `Posição: ${getPositionLabel(prospect.position)}` : null,
        prospect.currentClub ? `Clube: ${prospect.currentClub}` : null,
        prospect.targetCategory ? `Categoria: ${prospect.targetCategory}` : null,
        prospect.evaluationOutcome === "para_teste" ? "Encaminhamento: Para teste / try-out" : null,
        prospect.overallRating != null ? `Nota geral: ${formatScoutingRating(prospect.overallRating)}` : null,
        prospect.agentPhone ? `Contato agente (referência): ${prospect.agentPhone}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const waUrl =
    prospect && (prospect.evaluationOutcome === "para_teste" || prospect.inCtQueue)
      ? buildCaptacaoSchedulerWhatsAppUrl(waMessage)
      : null;

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!prospect) {
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p>Não foi possível carregar a ficha do atleta neste clube.</p>
        <Button type="button" variant="outline" onClick={loadProspect}>Tentar novamente</Button>
      </div>
    );
  }

  const lodgingLabel = formatLodging(prospect.needsLodging, prospect.presentationDate);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" asChild>
          <Link href={`/dashboard/futebol/captacao${tenantId ? `?tenantId=${tenantId}` : ""}`}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Captação
          </Link>
        </Button>
        {waUrl ? (
          <Button type="button" size="sm" className="bg-emerald-600 hover:bg-emerald-600/90" asChild>
            <a href={waUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="mr-2 h-4 w-4" />
              WhatsApp agendamento
            </a>
          </Button>
        ) : null}
      </div>

      <CaptacaoManagerDecisionPanel
        prospect={prospect}
        initialDecision={gerenteDecisaoInitial}
        onReload={loadProspect}
        onUpdated={loadProspect}
      />

      {prospect.tryoutWorkflowStage ||
      prospect.evaluationOutcome === "para_teste" ||
      prospect.stage === "tryout" ? (
        <Card className="border-violet-500/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Try Out — fluxo operacional</CardTitle>
          </CardHeader>
          <CardContent>
            <TryoutProspectWorkflowPanel
              prospectId={prospect.id}
              tenantId={tenantId || prospect.tenantId}
              onUpdated={loadProspect}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="space-y-4">
          {(prospect.facePhotoUrl || prospect.fullBodyPhotoUrl) && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              {prospect.facePhotoUrl ? (
                <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
                  <Image
                    src={getPublicImageUrl(prospect.facePhotoUrl)}
                    alt={`Rosto — ${prospect.name}`}
                    fill
                    className="object-cover"
                    sizes="128px"
                  />
                </div>
              ) : null}
              {prospect.fullBodyPhotoUrl ? (
                <div className="relative h-48 w-full max-w-xs overflow-hidden rounded-lg border border-border bg-muted sm:h-56 sm:flex-1 sm:max-w-sm">
                  <Image
                    src={getPublicImageUrl(prospect.fullBodyPhotoUrl)}
                    alt={`Corpo inteiro — ${prospect.name}`}
                    fill
                    className="object-contain"
                    sizes="(max-width: 640px) 100vw, 320px"
                  />
                </div>
              ) : null}
            </div>
          )}
          <CardTitle className="text-xl">{prospect.name}</CardTitle>
          <div className="flex flex-wrap gap-2 pt-1">
            <span className={`rounded border px-2 py-0.5 text-xs ${stageBadgeClass(prospect.stage)}`}>
              {labelForStage(prospect.stage)}
            </span>
            <span className={`rounded border px-2 py-0.5 text-xs ${priorityBadgeClass(prospect.priority)}`}>
              {labelForPriority(prospect.priority)}
            </span>
            <span className="rounded border border-border/60 px-2 py-0.5 text-xs">
              {labelForEvaluationOutcome(prospect.evaluationOutcome ?? "pendente")}
            </span>
            {prospect.effectiveCtScheduleStatus ? (
              <span
                className={`rounded border px-2 py-0.5 text-xs ${ctScheduleBadgeClass(prospect.effectiveCtScheduleStatus)}`}
              >
                {labelForCtScheduleStatus(prospect.effectiveCtScheduleStatus)}
              </span>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <InfoBlock label="Posição" value={getPositionLabel(prospect.position) || undefined} />
          <InfoBlock label="Clube atual" value={prospect.currentClub ?? undefined} />
          <InfoBlock label="Categoria alvo" value={prospect.targetCategory ?? undefined} />
          <InfoBlock label="Captador" value={prospect.scout?.name} />
          <InfoBlock label="Alojamento" value={lodgingLabel ?? undefined} />
          <InfoBlock
            label="Última observação"
            value={prospect.lastObservedAt ? formatDateDayMonYear(prospect.lastObservedAt) : undefined}
          />
          {prospect.contactLabel && (prospect.contactName || prospect.contactPhone || prospect.contactEmail) ? (
            <>
              <InfoBlock
                label={prospect.contactLabel}
                value={prospect.contactName ?? undefined}
              />
              <InfoBlock label="Telefone" value={prospect.contactPhone ?? undefined} />
              <InfoBlock label="E-mail" value={prospect.contactEmail ?? undefined} />
            </>
          ) : prospect.contactPhone ? (
            <InfoBlock label="Telefone" value={prospect.contactPhone} />
          ) : null}
        </CardContent>
      </Card>

      {prospect.inCtQueue ? (
        <CaptacaoProspectCtSchedule prospect={prospect} onUpdated={async () => loadProspect()} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          ["Geral", prospect.overallRating],
          ["Técnico", prospect.technicalRating],
          ["Tático", prospect.tacticalRating],
          ["Físico", prospect.physicalRating],
          ["Cognitivo", prospect.cognitiveRating],
        ].map(([label, val]) => (
          <Card key={String(label)}>
            <CardContent className="pt-6 text-center">
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className="text-2xl font-semibold tabular-nums">
                {formatScoutingRating(val as number | null)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registrar avaliação</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveEvaluation} className="grid gap-4 sm:grid-cols-2">
            <CaptacaoEvaluationFields
              scouts={scouts}
              values={evalForm}
              dimensionEvals={dimensionEvals}
              onValuesChange={setEvalForm}
              onDimensionEvalsChange={setDimensionEvals}
            />
            <div className="sm:col-span-2">
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                Salvar avaliação
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {(prospect.observationText ?? prospect.descriptiveObservation) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Observação descritiva</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm">
              {prospect.observationText ?? prospect.descriptiveObservation}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Relatórios ({prospect.reports?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {!prospect.reports?.length ? (
            <p className="text-sm text-muted-foreground">Nenhum relatório ainda.</p>
          ) : (
            prospect.reports.map((r) => (
              <button
                key={r.id}
                type="button"
                className="flex w-full items-center justify-between rounded-lg border border-border/60 p-3 text-left text-sm hover:bg-muted/30"
                onClick={() => setSelectedReportId(r.id)}
              >
                <div>
                  <div className="font-medium">{formatDateDayMonYear(r.reportDate)}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.scout?.name} · {labelForRecommendation(r.recommendation)}
                  </div>
                </div>
                <div className="tabular-nums text-amber-300">{formatScoutingRating(r.overallRating)}</div>
              </button>
            ))
          )}
        </CardContent>
      </Card>

      <CaptacaoReportDetailDialog
        reportId={selectedReportId}
        tenantId={tenantId || prospect.tenantId}
        onClose={() => setSelectedReportId(null)}
      />

      <FeedbackModal
        open={feedback.open}
        onOpenChange={(open) => setFeedback((f) => ({ ...f, open }))}
        title={feedback.title}
        message={feedback.message}
        variant={feedback.variant}
      />
    </div>
  );
}

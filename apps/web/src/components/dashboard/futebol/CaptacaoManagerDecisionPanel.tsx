"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FeedbackModal, type FeedbackVariant } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { type ScoutingProspect } from "@/lib/captacao-types";
import { formatDateDayMonYear } from "@/lib/format-date";
import { TryoutManagerEvaluationSections } from "./TryoutManagerEvaluationSections";
import { useTryoutManagerCoachEvaluations } from "./useTryoutManagerCoachEvaluations";

export function canDecideAsGerente(role: string | null | undefined): boolean {
  if (!role) return false;
  const r = role.toLowerCase();
  return r === "gerente" || r === "gestor" || r === "super_admin" || r === "company_admin";
}

const DECISION_LABELS: Record<string, string> = {
  pendente: "Aguardando decisão",
  aprovado: "Continuidade aprovada",
  reprovado: "Reprovado",
  ajuste: "Devolvido para ajuste",
};

type Props = {
  prospect: ScoutingProspect;
  initialDecision?: "aprovado" | "reprovado" | null;
  onUpdated: () => void;
  onReload: () => void;
};

export function CaptacaoManagerDecisionPanel({ prospect, initialDecision, onUpdated, onReload }: Props) {
  const { role } = useAuth();
  const allowed = canDecideAsGerente(role);
  const decision = prospect.managerDecision ?? "pendente";
  const tryoutStage = prospect.tryoutWorkflowStage ?? prospect.tryoutEffectiveStage;
  const needsCoachDossier = tryoutStage === "aguardando_gerencia";
  const directScouting = !tryoutStage && !prospect.tryoutWorkflowActivatedAt && prospect.evaluationOutcome === "aprovado";
  const { state: coachEvalState, blocksDecision } =
    useTryoutManagerCoachEvaluations(prospect, needsCoachDossier);
  const showForm = allowed && (needsCoachDossier || directScouting) &&
    (decision === "pendente" || decision === "ajuste");
  const [submitFailed, setSubmitFailed] = useState(false);
  const decisionLocked = showForm && (blocksDecision || submitFailed);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const [presentationDate, setPresentationDate] = useState(prospect.presentationDate ?? "");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: FeedbackVariant;
  }>({ open: false, title: "", message: "", variant: "info" });

  useEffect(() => {
    if (initialDecision === "aprovado" || initialDecision === "reprovado") {
      setNotes("");
    }
  }, [initialDecision, prospect.id]);

  if (!needsCoachDossier && !directScouting && (decision === "pendente" || prospect.evaluationOutcome !== "aprovado")) {
    return null;
  }

  async function submit(decision: "aprovado" | "reprovado" | "ajuste") {
    if (!showForm || decisionLocked || pending.current) return;
    if (decision === "reprovado" && !notes.trim()) {
      setFeedback({
        open: true,
        title: "Justificativa",
        message: "Registre a justificativa para não integrar o atleta ao grupo.",
        variant: "warning",
      });
      return;
    }
    if (decision === "aprovado" && !presentationDate.trim()) {
      setFeedback({
        open: true,
        title: "Data de apresentação",
        message: "Informe a data de apresentação no clube para aprovar a continuidade.",
        variant: "warning",
      });
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    try {
      const modulePath = needsCoachDossier ? "tryout-workflow" : "captacao";
      const { data } = await api.post<ScoutingProspect>(`/${modulePath}/prospects/${prospect.id}/manager-decision`, {
        expectedUpdatedAt: prospect.updatedAt,
        decision,
        notes: notes.trim() || undefined,
        presentationDate: decision === "aprovado" ? presentationDate.trim() : undefined,
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (data?.id !== prospect.id || data.tenantId !== prospect.tenantId || data.managerDecision !== decision) {
        setSubmitFailed(true);
        return;
      }
      setFeedback({
        open: true,
        title: "Decisão registrada",
        message:
          decision === "aprovado"
            ? "Continuidade aprovada."
            : decision === "reprovado"
              ? "Prospect reprovado."
              : "Devolvido para ajuste.",
        variant: "success",
      });
      onUpdated();
    } catch {
      if (controller.signal.aborted) return;
      setSubmitFailed(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return (
    <>
      <Card className="border-violet-500/30">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-violet-400" />
            Decisão do gerente · {prospect.name}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Status: <span className="text-foreground">{DECISION_LABELS[decision] ?? decision}</span>
            {prospect.managerDecisionAt ? (
              <>
                {" "}
                · {formatDateDayMonYear(prospect.managerDecisionAt)}
                {prospect.managerDecisionBy ? ` · ${prospect.managerDecisionBy}` : ""}
              </>
            ) : null}
          </p>
          {prospect.managerDecisionNotes ? (
            <p className="whitespace-pre-wrap text-sm">{prospect.managerDecisionNotes}</p>
          ) : null}

          {needsCoachDossier ? (
            <TryoutManagerEvaluationSections
              className="space-y-6 border-t border-border/50 pt-4"
              prospect={prospect}
              coachState={coachEvalState}
              onRetryCoachEvaluations={onReload}
            />
          ) : null}

          {submitFailed ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>Não foi possível confirmar a decisão. Atualize a ficha antes de tentar novamente.</p>
              <Button type="button" variant="outline" onClick={onReload}>Atualizar ficha</Button>
            </div>
          ) : null}

          {showForm ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="mgr-presentation">Data de apresentação (obrigatória para aprovar)</Label>
                <Input
                  id="mgr-presentation"
                  type="date"
                  className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                  value={presentationDate}
                  onChange={(e) => setPresentationDate(e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="mgr-notes">
                  {tryoutStage === "aguardando_gerencia"
                    ? "Justificativa (obrigatória para não integrar)"
                    : "Observações"}
                </Label>
                <Textarea
                  id="mgr-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <Button
                  type="button"
                  disabled={saving || decisionLocked}
                  className="min-h-[44px] bg-emerald-600 hover:bg-emerald-600/90"
                  onClick={() => void submit("aprovado")}
                >
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  {tryoutStage === "aguardando_gerencia" ? "Integrar ao grupo" : "Aprovar continuidade"}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={saving || decisionLocked}
                  className="min-h-[44px]"
                  onClick={() => void submit("reprovado")}
                >
                  {tryoutStage === "aguardando_gerencia" ? "Não integrar ao grupo" : "Reprovar"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving || decisionLocked}
                  className="min-h-[44px]"
                  onClick={() => void submit("ajuste")}
                >
                  Devolver
                </Button>
              </div>
              {initialDecision === "aprovado" ? (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Você abriu esta ficha pelo link de aprovação do e-mail — confirme a data e clique em Aprovar
                  continuidade.
                </p>
              ) : initialDecision === "reprovado" ? (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Link do e-mail: confirme clicando em Reprovar.
                </p>
              ) : null}
            </div>
          ) : !allowed && decision === "pendente" ? (
            <p className="text-sm text-muted-foreground">Aguardando o gerente de futebol.</p>
          ) : null}
        </CardContent>
      </Card>

      <FeedbackModal
        open={feedback.open}
        onOpenChange={(open) => setFeedback((f) => ({ ...f, open }))}
        title={feedback.title}
        message={feedback.message}
        variant={feedback.variant}
      />
    </>
  );
}

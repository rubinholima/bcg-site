"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectField } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FeedbackModal, type FeedbackVariant } from "@/components/ui/feedback-modal";
import { Cup360PageShell } from "@/components/dashboard/cup360/Cup360PageShell";
import { DashboardFilterBar, FilterBarField } from "@/components/dashboard/cup360/DashboardFilterBar";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import { api } from "@/lib/api";
import { formatDateDayMonYear } from "@/lib/format-date";
import {
  TRYOUT_REFERRAL_SOURCES,
  TRYOUT_DIRECT_ENTRY_SOURCES,
  TRYOUT_WORKFLOW_STAGES,
  TRYOUT_REG_STATUSES,
  TRYOUT_FEDERATION_STATUSES,
  type TryoutHubItem,
  type TryoutHubResponse,
  type TryoutReporting,
  labelTryoutSource,
  labelTryoutStage,
  normalizeTryoutReferralSource,
  tryoutStageBadgeClass,
} from "@/lib/tryout-workflow-types";
import { TryoutManagerEvaluationReview } from "./TryoutManagerEvaluationReview";
import { TryoutProspectWorkflowPanel } from "./TryoutProspectWorkflowPanel";
import { useTryoutRequest } from "./useTryoutRequest";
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

type Tenant = { id: string; name: string };

function toDateInputValue(iso?: string | null): string {
  if (!iso?.trim()) return new Date().toISOString().slice(0, 10);
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

type Props = {
  tenants: Tenant[];
  initialTenantId: string;
};

export function TryOutHub(props: Props) {
  return <TryOutHubContent key={props.initialTenantId} {...props} />;
}

function TryOutHubContent({ tenants, initialTenantId }: Props) {
  const [tenantId, setTenantId] = useState(initialTenantId);
  const [stageFilter, setStageFilter] = useState("");
  const [active, setActive] = useState<TryoutHubItem | null>(null);
  const [supervisionNotes, setSupervisionNotes] = useState("");
  const [arrivalSource, setArrivalSource] = useState("");
  const [arrivalDate, setArrivalDate] = useState("");
  const [newAthleteOpen, setNewAthleteOpen] = useState(false);
  const [newAthlete, setNewAthlete] = useState({
    arrivalReferralSource: "indicacao_parceira",
    sourceDetails: "",
    name: "",
    birthDate: "",
    nationality: "",
    athletePhone: "",
    athleteEmail: "",
    documentNumber: "",
    guardianName: "",
    guardianPhone: "",
    position: "",
    arrivalAt: "",
    targetCategory: "",
    notes: "",
    confirmDuplicate: false,
  });
  const [regForm, setRegForm] = useState({
    tryoutRegDocumentation: "pendente",
    tryoutRegCbf: "pendente",
    tryoutRegFederation: "na",
    tryoutRegBid: "pendente",
  });
  const [dialog, setDialog] = useState<
    "supervision" | "arrival" | "registration" | "manager" | "legacy" | "workflow" | null
  >(null);
  const [legacyConfirmOpen, setLegacyConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    open: boolean;
    title: string;
    message: string;
    variant: FeedbackVariant;
  }>({ open: false, title: "", message: "", variant: "info" });

  const fetchHub = useCallback(async (signal: AbortSignal) => {
    const tenant = encodeURIComponent(tenantId);
    const q = stageFilter ? `&stage=${encodeURIComponent(stageFilter)}` : "";
    const [{ data: hub }, { data: reporting }] = await Promise.all([
      api.get<TryoutHubResponse>(`/tryout-workflow/hub?tenantId=${tenant}${q}`, { signal }),
      api.get<TryoutReporting>(`/tryout-workflow/reporting?tenantId=${tenant}`, { signal }),
    ]);
    if (
      !Array.isArray(hub?.items) || !hub.byStage || hub.total !== hub.items.length ||
      hub.items.some((item) => !item?.id || item.tenantId !== tenantId || !item.name?.trim()) ||
      !Number.isFinite(reporting?.total)
    ) {
      throw new Error("Resposta inválida do Try Out.");
    }
    return { hub, reporting };
  }, [tenantId, stageFilter]);
  const { data, loading, failed, reload: load } = useTryoutRequest(tenantId ? fetchHub : null);
  const hub = data?.hub;
  const reporting = data?.reporting;

  const kpis = useMemo(() => {
    const by = hub?.byStage ?? {};
    return [
      { label: "Supervisão", value: by.aguardando_supervisao ?? 0 },
      { label: "Fisioterapia", value: by.aguardando_fisio ?? 0 },
      { label: "Campo", value: (by.liberado_campo ?? 0) + (by.em_avaliacao_campo ?? 0) },
      { label: "Treinador", value: by.aguardando_treinador ?? 0 },
      { label: "Gerência", value: by.aguardando_gerencia ?? 0 },
    ];
  }, [hub?.byStage]);

  function openManager(item: TryoutHubItem) {
    setActive(item);
    setDialog("manager");
  }

  async function post(path: string, body?: Record<string, unknown>) {
    setActionBusy(true);
    try {
      await api.post(path, body ?? {});
      setDialog(null);
      setActive(null);
      await load();
    } catch (err) {
      setFeedback({
        open: true,
        title: "Não foi possível concluir",
        message: err instanceof Error ? err.message : "Tente novamente ou atualize a página.",
        variant: "error",
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmLegacyActivation() {
    if (!active || !arrivalDate || actionBusy) return;
    setActionBusy(true);
    try {
      await api.post(`/tryout-workflow/prospects/${active.id}/activate-legacy`, {
        arrivalReferralSource: normalizeTryoutReferralSource(arrivalSource),
        arrivalAt: arrivalDate,
      });
      setLegacyConfirmOpen(false);
      setDialog(null);
      setActive(null);
      await load();
      setFeedback({
        open: true,
        title: "Workflow ativado",
        message: `${active.name} entrou no fluxo Try Out (aguardando supervisão).`,
        variant: "success",
      });
    } catch (err) {
      setLegacyConfirmOpen(false);
      setDialog("legacy");
      setFeedback({
        open: true,
        title: "Não foi possível ativar",
        message: err instanceof Error ? err.message : "Verifique origem, data e permissões.",
        variant: "error",
      });
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <Cup360PageShell>
      <DashboardFilterBar>
        <FilterBarField label="Clube">
          <NativeSelectField
            value={tenantId}
            onChange={(e) => {
              setDialog(null);
              setActive(null);
              setTenantId(e.target.value);
            }}
            placeholder="Selecione…"
            options={tenants.map((t) => ({ value: t.id, label: t.name }))}
          />
        </FilterBarField>
        <FilterBarField label="Etapa">
          <NativeSelectField
            value={stageFilter}
            onChange={(e) => {
              setDialog(null);
              setActive(null);
              setStageFilter(e.target.value);
            }}
            placeholder="Todas"
            options={[
              { value: "", label: "Todas" },
              ...TRYOUT_WORKFLOW_STAGES.map((s) => ({ value: s.value, label: s.label })),
            ]}
          />
        </FilterBarField>
        <FilterBarField label=" ">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="h-10 w-full sm:w-auto"
              onClick={() => setNewAthleteOpen(true)}
            >
              + Novo atleta
            </Button>
            <Button type="button" variant="outline" className="h-10 w-full sm:w-auto" onClick={() => void load()}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Atualizar
            </Button>
          </div>
        </FilterBarField>
      </DashboardFilterBar>

      {hub ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {kpis.map((k) => (
            <KpiCard key={k.label} label={k.label} value={k.value} />
          ))}
        </div>
      ) : null}

      {reporting ? (
        <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border/70 bg-zinc-950/60 p-3">
            <div className="text-xs text-muted-foreground">Em avaliação</div>
            <div className="text-xl font-semibold tabular-nums">{reporting.underEvaluation}</div>
          </div>
          <div className="rounded-lg border border-border/70 bg-zinc-950/60 p-3">
            <div className="text-xs text-muted-foreground">Aprovados</div>
            <div className="text-xl font-semibold tabular-nums">{reporting.approved}</div>
          </div>
          <div className="rounded-lg border border-border/70 bg-zinc-950/60 p-3">
            <div className="text-xs text-muted-foreground">Duração média (dias)</div>
            <div className="text-xl font-semibold tabular-nums">
              {reporting.averageEvaluationDurationDays ?? "—"}
            </div>
          </div>
          <div className="rounded-lg border border-border/70 bg-zinc-950/60 p-3">
            <div className="text-xs text-muted-foreground">Renovações semanais</div>
            <div className="text-xl font-semibold tabular-nums">{reporting.totalWeeklyRenewals}</div>
          </div>
        </div>
      ) : null}

      {!tenantId ? (
        <p className="py-6 text-center text-sm">Selecione um clube.</p>
      ) : failed ? (
        <div role="alert" className="space-y-2 py-6 text-center text-sm">
          <p>Não foi possível carregar os dados do Try Out.</p>
          <Button type="button" variant="outline" onClick={load}>Tentar novamente</Button>
        </div>
      ) : loading || !hub ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Atleta</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead>Período</TableHead>
                <TableHead>Bloqueio</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hub.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground">
                    Nenhum candidato no fluxo Try Out.
                  </TableCell>
                </TableRow>
              ) : (
                hub.items.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <Link
                        href={`/dashboard/futebol/captacao/prospects/${p.id}?tenantId=${tenantId}`}
                        className="font-medium hover:underline"
                      >
                        {p.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs">{labelTryoutSource(p.arrivalReferralSource)}</TableCell>
                    <TableCell className="text-xs">{p.targetCategory ?? "—"}</TableCell>
                    <TableCell>
                      <span
                        className={`rounded border px-2 py-0.5 text-xs ${tryoutStageBadgeClass(p.tryoutEffectiveStage)}`}
                      >
                        {labelTryoutStage(p.tryoutEffectiveStage)}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs">
                      {p.tryoutPeriodStartedAt
                        ? formatDateDayMonYear(new Date(p.tryoutPeriodStartedAt))
                        : "—"}
                      {p.tryoutPeriodEndsAt ? (
                        <>
                          {" → "}
                          {formatDateDayMonYear(new Date(p.tryoutPeriodEndsAt))}
                        </>
                      ) : null}
                      {(p.tryoutRenewalCount ?? 0) > 0 ? (
                        <span className="ml-1 text-muted-foreground">· {p.tryoutRenewalCount} renov.</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-[200px] text-xs text-amber-300/90">
                      {p.tryoutProgressBanner ?? p.tryoutBlockReason ?? "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-8"
                          onClick={() => {
                            setActive(p);
                            setDialog("workflow");
                          }}
                        >
                          Fluxo
                        </Button>
                        {p.tryoutEffectiveStage === "aguardando_supervisao" ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8"
                              onClick={() => {
                                setActive(p);
                                setArrivalSource(normalizeTryoutReferralSource(p.arrivalReferralSource));
                                setArrivalDate(toDateInputValue(p.arrivalAt));
                                setDialog("arrival");
                              }}
                            >
                              Origem
                            </Button>
                            <Button
                              size="sm"
                              className="h-8"
                              onClick={() => {
                                setActive(p);
                                setDialog("supervision");
                              }}
                            >
                              Validar
                            </Button>
                          </>
                        ) : null}
                        {p.tryoutEffectiveStage === "aguardando_fisio" ? (
                          <Button size="sm" variant="outline" className="h-8" asChild>
                            <Link
                              href={`/dashboard/saude/fisioterapia/liberacao-tryout?tenantId=${encodeURIComponent(tenantId)}&prospectId=${encodeURIComponent(p.id)}`}
                            >
                              Fisioterapia
                            </Link>
                          </Button>
                        ) : null}
                        {p.tryoutEffectiveStage === "liberado_campo" && p.canStartCtFieldEvaluation ? (
                          <Button
                            size="sm"
                            className="h-8"
                            onClick={() =>
                              void api
                                .post(`/tryout-workflow/prospects/${p.id}/start-field-evaluation`)
                                .then(() => load())
                                .catch(() =>
                                  setFeedback({
                                    open: true,
                                    title: "Não foi possível iniciar",
                                    message: "Verifique documentos e liberação da fisioterapia.",
                                    variant: "error",
                                  }),
                                )
                            }
                          >
                            Iniciar avaliação
                          </Button>
                        ) : null}
                        {p.tryoutEffectiveStage === "em_avaliacao_campo" ? (
                          <Button size="sm" variant="outline" className="h-8" asChild>
                            <Link href={`/dashboard/futebol/captacao?tenantId=${tenantId}`}>Fila CT</Link>
                          </Button>
                        ) : null}
                        {p.tryoutEffectiveStage === "aguardando_gerencia" ? (
                          <Button size="sm" className="h-8" onClick={() => openManager(p)}>
                            Gerência
                          </Button>
                        ) : null}
                        {p.tryoutEffectiveStage === "aprovado_documentacao" ? (
                          <Button
                            size="sm"
                            className="h-8"
                            onClick={() => {
                              setActive(p);
                              setDialog("registration");
                            }}
                          >
                            CBF / BID
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {(hub?.legacyReview?.length ?? 0) > 0 ? (
        <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-4">
          <div className="text-sm font-semibold text-amber-200">Revisar registros anteriores</div>
          <p className="text-xs text-amber-200/70">
            Cadastros antigos sem workflow iniciado. Não entram no fluxo ativo até confirmação explícita.
          </p>
          <div className="space-y-1">
            {hub?.legacyReview?.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/20 bg-zinc-950/40 px-3 py-2 text-sm"
              >
                <span>
                  {p.name}
                  <span className="ml-2 text-xs text-muted-foreground">(legado — sem etapas)</span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 border-amber-500/40"
                  onClick={() => {
                    setActive(p);
                    setArrivalSource(normalizeTryoutReferralSource(p.arrivalReferralSource));
                    setArrivalDate("");
                    setDialog("legacy");
                  }}
                >
                  Ativar workflow
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <Dialog open={newAthleteOpen} onOpenChange={setNewAthleteOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Novo atleta — Try Out</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void api
                .post("/tryout-workflow/direct-entry", {
                  tenantId,
                  ...newAthlete,
                  confirmNewDespiteDuplicates: newAthlete.confirmDuplicate,
                })
                .then(() => {
                  setNewAthleteOpen(false);
                  void load();
                })
                .catch((err: { response?: { data?: { message?: string; duplicates?: unknown } } }) => {
                  const dup = err.response?.data?.duplicates;
                  if (dup) {
                    setFeedback({
                      open: true,
                      title: "Possível duplicidade",
                      message:
                        "Encontramos cadastro similar. Marque confirmação para criar novo registro ou reutilize o existente.",
                      variant: "warning",
                    });
                    setNewAthlete((f) => ({ ...f, confirmDuplicate: true }));
                    return;
                  }
                  setFeedback({
                    open: true,
                    title: "Erro",
                    message: err.response?.data?.message ?? "Não foi possível cadastrar.",
                    variant: "error",
                  });
                });
            }}
          >
            <div className="sm:col-span-2">
              <Label>Origem</Label>
              <NativeSelectField
                value={newAthlete.arrivalReferralSource}
                onChange={(e) =>
                  setNewAthlete((f) => ({ ...f, arrivalReferralSource: e.target.value }))
                }
                options={TRYOUT_DIRECT_ENTRY_SOURCES.map((s) => ({ value: s.value, label: s.label }))}
              />
            </div>
            <div>
              <Label>Nome completo</Label>
              <Input
                required
                className="text-foreground"
                value={newAthlete.name}
                onChange={(e) => setNewAthlete((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div>
              <Label>Nascimento</Label>
              <Input
                required
                type="date"
                className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                value={newAthlete.birthDate}
                onChange={(e) => setNewAthlete((f) => ({ ...f, birthDate: e.target.value }))}
              />
            </div>
            <div>
              <Label>Categoria Try Out</Label>
              <Input
                required
                className="text-foreground"
                value={newAthlete.targetCategory}
                onChange={(e) => setNewAthlete((f) => ({ ...f, targetCategory: e.target.value }))}
              />
            </div>
            <div>
              <Label>Chegada</Label>
              <Input
                required
                type="date"
                className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                value={newAthlete.arrivalAt}
                onChange={(e) => setNewAthlete((f) => ({ ...f, arrivalAt: e.target.value }))}
              />
            </div>
            <div>
              <Label>Posição principal</Label>
              <Input
                className="text-foreground"
                value={newAthlete.position}
                onChange={(e) => setNewAthlete((f) => ({ ...f, position: e.target.value }))}
              />
            </div>
            <div>
              <Label>Celular atleta</Label>
              <Input
                className="text-foreground"
                value={newAthlete.athletePhone}
                onChange={(e) => setNewAthlete((f) => ({ ...f, athletePhone: e.target.value }))}
              />
            </div>
            <div>
              <Label>Responsável</Label>
              <Input
                className="text-foreground"
                value={newAthlete.guardianName}
                onChange={(e) => setNewAthlete((f) => ({ ...f, guardianName: e.target.value }))}
              />
            </div>
            <div>
              <Label>Celular responsável</Label>
              <Input
                className="text-foreground"
                value={newAthlete.guardianPhone}
                onChange={(e) => setNewAthlete((f) => ({ ...f, guardianPhone: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Observações</Label>
              <Textarea
                className="text-foreground"
                value={newAthlete.notes}
                onChange={(e) => setNewAthlete((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" className="w-full sm:w-auto">
                Cadastrar candidato
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "arrival"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Origem de chegada</DialogTitle>
          </DialogHeader>
          {active ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!arrivalDate) {
                  setFeedback({
                    open: true,
                    title: "Data obrigatória",
                    message: "Informe a data de chegada.",
                    variant: "warning",
                  });
                  return;
                }
                void post(`/tryout-workflow/prospects/${active.id}/arrival`, {
                  arrivalReferralSource: arrivalSource,
                  arrivalAt: arrivalDate,
                });
              }}
            >
              <Label>Origem</Label>
              <NativeSelectField
                value={arrivalSource}
                onChange={(e) => setArrivalSource(e.target.value)}
                options={TRYOUT_REFERRAL_SOURCES.map((s) => ({ value: s.value, label: s.label }))}
              />
              <Label>Data de chegada</Label>
              <Input
                required
                type="date"
                className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
              />
              <Button type="submit" disabled={actionBusy}>
                {actionBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
              </Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "legacy"} onOpenChange={(o) => !o && !actionBusy && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ativar registro anterior</DialogTitle>
          </DialogHeader>
          {active ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!arrivalDate) {
                  setFeedback({
                    open: true,
                    title: "Data obrigatória",
                    message: "Informe a data de chegada para ativar o workflow.",
                    variant: "warning",
                  });
                  return;
                }
                setDialog(null);
                setLegacyConfirmOpen(true);
              }}
            >
              <Label>Origem</Label>
              <NativeSelectField
                value={arrivalSource}
                onChange={(e) => setArrivalSource(e.target.value)}
                options={TRYOUT_REFERRAL_SOURCES.map((s) => ({ value: s.value, label: s.label }))}
              />
              <Label>Data de chegada</Label>
              <Input
                required
                type="date"
                className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
              />
              <Button type="submit" disabled={actionBusy}>
                Continuar
              </Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={legacyConfirmOpen} onOpenChange={setLegacyConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ativar workflow Try Out?</AlertDialogTitle>
            <AlertDialogDescription>
              O registro legado de <strong>{active?.name}</strong> passará a integrar o fluxo ativo
              (chegada em {arrivalDate ? formatDateDayMonYear(new Date(`${arrivalDate}T12:00:00`)) : "—"}).
              Esta ação não é automática e não pode ser desfeita pelo hub.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={actionBusy}
              onClick={() => {
                if (!actionBusy) setDialog("legacy");
              }}
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={actionBusy}
              onClick={(e) => {
                e.preventDefault();
                void confirmLegacyActivation();
              }}
            >
              {actionBusy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Ativando…
                </>
              ) : (
                "Confirmar ativação"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={dialog === "supervision"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Validar chegada / documentação</DialogTitle>
          </DialogHeader>
          {active ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void post(`/tryout-workflow/prospects/${active.id}/supervision/validate`, {
                  notes: supervisionNotes.trim() || undefined,
                });
              }}
            >
              <Textarea
                className="text-foreground"
                value={supervisionNotes}
                onChange={(e) => setSupervisionNotes(e.target.value)}
                placeholder="Observações da supervisão (opcional)"
              />
              <Button type="submit" disabled={actionBusy}>
                {actionBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirmar documentação"}
              </Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "workflow"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{active ? `Try Out — ${active.name}` : "Try Out"}</DialogTitle>
          </DialogHeader>
          {active ? (
            <TryoutProspectWorkflowPanel
              prospectId={active.id}
              tenantId={tenantId}
              onUpdated={() => void load()}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "registration"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registro — documentação / CBF / BID</DialogTitle>
          </DialogHeader>
          {active ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void api
                  .patch(`/tryout-workflow/prospects/${active.id}/registration`, regForm)
                  .then(() => load())
                  .then(() => setDialog(null))
                  .catch(() =>
                    setFeedback({
                      open: true,
                      title: "Erro",
                      message: "Não foi possível atualizar o registro.",
                      variant: "error",
                    }),
                  );
              }}
            >
              <div>
                <Label>Documentação</Label>
                <NativeSelectField
                  value={regForm.tryoutRegDocumentation}
                  onChange={(e) => setRegForm((f) => ({ ...f, tryoutRegDocumentation: e.target.value }))}
                  options={TRYOUT_REG_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
                />
              </div>
              <div>
                <Label>CBF</Label>
                <NativeSelectField
                  value={regForm.tryoutRegCbf}
                  onChange={(e) => setRegForm((f) => ({ ...f, tryoutRegCbf: e.target.value }))}
                  options={TRYOUT_REG_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
                />
              </div>
              <div>
                <Label>Federação / transferência</Label>
                <NativeSelectField
                  value={regForm.tryoutRegFederation}
                  onChange={(e) => setRegForm((f) => ({ ...f, tryoutRegFederation: e.target.value }))}
                  options={TRYOUT_FEDERATION_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
                />
              </div>
              <div>
                <Label>BID</Label>
                <NativeSelectField
                  value={regForm.tryoutRegBid}
                  onChange={(e) => setRegForm((f) => ({ ...f, tryoutRegBid: e.target.value }))}
                  options={TRYOUT_REG_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
                />
              </div>
              <Button type="submit">Salvar status</Button>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "manager" && !!hub} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[min(92vh,920px)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Decisão da gerência</DialogTitle>
          </DialogHeader>
          {dialog === "manager" && active && hub?.items.some((item) => item.id === active.id) ? (
            <TryoutManagerEvaluationReview
              key={active.id}
              tenantId={tenantId}
              prospectId={active.id}
              onUpdated={() => {
                load();
                setDialog(null);
                setActive(null);
              }}
            />
          ) : (
            <p role="alert">O atleta não está mais na lista atual.</p>
          )}
        </DialogContent>
      </Dialog>

      <FeedbackModal
        open={feedback.open}
        onOpenChange={(open) => setFeedback((f) => ({ ...f, open }))}
        title={feedback.title}
        message={feedback.message}
        variant={feedback.variant}
      />
    </Cup360PageShell>
  );
}

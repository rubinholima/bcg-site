"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import {
  type AthleteContractHubDto,
  DOCUMENT_CATEGORIES,
  athleteContractDocumentFileUrl,
  uploadAthleteContractDocument,
} from "@/lib/athlete-contract-hub";
import type { PlayerRegistrationProfile } from "@/lib/player-registration-profile";
import { PlayerContractsSection } from "./PlayerContractsSection";
import { PlayerAthleteContractFinanceSection } from "./PlayerAthleteContractFinanceSection";
import { PlayerAthleteContractsPanel, type AthleteContractDto } from "./PlayerAthleteContractsPanel";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { KpiCard } from "@/components/dashboard/cup360/KpiCard";
import type { AthleteFinanceLinkRow, AthleteFinancialSummary } from "@/lib/athlete-contract-finance";

type Props = {
  playerId: string;
  tenantId: string;
  tenantName?: string | null;
  playerName?: string | null;
  playerPhotoUrl?: string | null;
  profile: PlayerRegistrationProfile;
  onProfileChange: (next: PlayerRegistrationProfile) => void;
  canAccessJuridico: boolean;
  canAccessRh: boolean;
};

const EVAL_OPTIONS = [
  { value: "EM_AVALIACAO", label: "Em avaliação" },
  { value: "APROVADO", label: "Aprovado" },
  { value: "REPROVADO", label: "Reprovado" },
];

const FED_OPTIONS = [
  { value: "PENDENTE", label: "Pendente" },
  { value: "DOCUMENTOS_PENDENTES", label: "Documentos pendentes" },
  { value: "DOCUMENTOS_OK", label: "Documentos OK" },
  { value: "EM_REGISTRO", label: "Em registro" },
  { value: "AGUARDANDO_ASSINATURA", label: "Aguardando assinatura" },
  { value: "AGUARDANDO_TAXAS", label: "Aguardando taxas" },
  { value: "CONCLUIDO", label: "Concluído" },
  { value: "REJEITADO", label: "Rejeitado" },
  { value: "CANCELADO", label: "Cancelado" },
];

type ContractTypeRow = { id: string; name: string; code: string; active: boolean };

export function PlayerAthleteContractHub({
  playerId,
  tenantId,
  tenantName,
  playerName,
  playerPhotoUrl,
  profile,
  onProfileChange,
  canAccessJuridico,
  canAccessRh,
}: Props) {
  const [hub, setHub] = useState<AthleteContractHubDto | null>(null);
  const [types, setTypes] = useState<ContractTypeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [evalStatus, setEvalStatus] = useState("EM_AVALIACAO");
  const [fedStatus, setFedStatus] = useState("PENDENTE");
  const [docOpen, setDocOpen] = useState(false);
  const [docCategory, setDocCategory] = useState("CONTRACTUAL");
  const [docType, setDocType] = useState("");
  const [docDesc, setDocDesc] = useState("");
  const [docIssue, setDocIssue] = useState("");
  const [docExpiry, setDocExpiry] = useState("");
  const [docContractId, setDocContractId] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<AthleteContractHubDto>(`/players/${playerId}/athlete-contract-hub`);
      setHub(data);
      if (data.evaluation?.status) setEvalStatus(String(data.evaluation.status));
      if (data.federative?.status) setFedStatus(String(data.federative.status));
    } catch {
      setHub(null);
    } finally {
      setLoading(false);
    }
  }, [playerId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!tenantId) return;
    void api
      .get<ContractTypeRow[]>(`/tenants/${tenantId}/athlete-contract-types`)
      .then((r) => setTypes(Array.isArray(r.data) ? r.data : []))
      .catch(() => {
        setTypes([]);
        setFeedback({
          title: "Tipos de contrato",
          message: "Não foi possível carregar os tipos deste clube.",
        });
      });
  }, [tenantId]);

  async function saveEvaluation() {
    try {
      await api.post(`/players/${playerId}/athlete-evaluation`, { status: evalStatus });
      await load();
      setFeedback({ title: "Avaliação", message: "Situação registrada." });
    } catch (e) {
      setFeedback({
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível salvar a avaliação.",
      });
    }
  }

  async function saveFederative() {
    try {
      await api.post(`/players/${playerId}/athlete-federative`, { status: fedStatus });
      await load();
      setFeedback({ title: "Federação", message: "Status atualizado." });
    } catch (e) {
      setFeedback({
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível salvar o processo federativo.",
      });
    }
  }

  async function startProfessionalization() {
    try {
      await api.post(`/players/${playerId}/athlete-professionalization`, { status: "PENDENTE" });
      await load();
      setFeedback({ title: "Profissionalização", message: "Caso aberto." });
    } catch (e) {
      setFeedback({
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível abrir profissionalização.",
      });
    }
  }

  async function submitDocument() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setFeedback({ title: "Documento", message: "Selecione um arquivo." });
      return;
    }
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", docCategory);
      if (docType.trim()) fd.append("documentType", docType.trim());
      if (docDesc.trim()) fd.append("description", docDesc.trim());
      if (docIssue) fd.append("issueDate", docIssue);
      if (docExpiry) fd.append("expirationDate", docExpiry);
      if (docContractId) fd.append("contractId", docContractId);
      if (hub?.federative && docCategory === "FEDERATIVE") {
        fd.append("federativeProcessId", String((hub.federative as { id: string }).id));
      }
      await uploadAthleteContractDocument(playerId, fd);
      setDocOpen(false);
      if (fileRef.current) fileRef.current.value = "";
      await load();
      setFeedback({ title: "Documento", message: "Anexo registrado." });
    } catch (e) {
      setFeedback({
        title: "Erro",
        message: e instanceof Error ? e.message : "Falha no upload.",
      });
    }
  }

  function openDossierPdf() {
    window.open(`/api/players/${playerId}/contractual-dossier/pdf`, "_blank", "noopener,noreferrer");
  }

  const s = hub?.summary;
  const canManage = Boolean(hub?.access?.canManage);
  const canViewFinancial = hub?.access?.canViewFinancial === true;

  return (
    <div id="player-athlete-contracts-hub" className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiCard label="Contrato vigente" value={s?.primaryContractType ?? (loading ? "…" : "—")} />
        <KpiCard
          label="Vigência"
          value={
            s?.startDate || s?.endDate
              ? `${s?.startDate ?? "—"} → ${s?.endDate ?? "—"}`
              : loading
                ? "…"
                : "—"
          }
          hint={
            s?.daysUntilExpiry != null ? `${s.daysUntilExpiry} dias p/ vencimento` : undefined
          }
        />
        <KpiCard label="Pendências" value={s?.documentPendingCount ?? "0"} hint="Documentos em aberto" />
        <KpiCard
          label="Situação"
          value={s?.athleteSituation ?? (loading ? "…" : "—")}
          hint={[s?.federativeSituation, s?.signatureStatus].filter(Boolean).join(" · ") || undefined}
        />
      </div>
      {s?.pendingItems?.length ? (
        <p className="rounded-lg border border-amber-600/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-100">
          {s.pendingItems.join(" · ")}
        </p>
      ) : null}

      <div className="rounded-lg border border-border/60 px-3 py-2 text-sm">
        <p>
          Avaliação:{" "}
          {EVAL_OPTIONS.find((o) => o.value === evalStatus)?.label ?? "Sem registro"}
        </p>
        <p>
          Federação:{" "}
          {FED_OPTIONS.find((o) => o.value === fedStatus)?.label ?? "Sem registro"}
          {profile.sports?.cbf?.trim() ? " · Registro CBF informado na ficha esportiva" : ""}
        </p>
      </div>

      <PlayerAthleteContractsPanel
        playerId={playerId}
        tenantId={tenantId}
        tenantName={tenantName}
        playerName={playerName}
        playerPhotoUrl={playerPhotoUrl}
        contracts={(hub?.contracts ?? []) as AthleteContractDto[]}
        types={types}
        canManage={canManage}
        canManageTypes={Boolean(hub?.access?.canManageTypes)}
        canSubmitPerformance={Boolean(hub?.access?.canSubmitPerformance)}
        canViewFinancial={Boolean(hub?.access?.canViewFinancial)}
        loading={loading}
        onReload={load}
        onTypesChange={setTypes}
      />

      <PlayerContractsSection
        playerId={playerId}
        tenantName={tenantName}
        profile={profile}
        onProfileChange={onProfileChange}
        canAccessJuridico={canAccessJuridico}
        canAccessRh={canAccessRh}
      />

      <div className="flex flex-wrap gap-2 border-t border-border/50 pt-4">
        {canManage ? (
          <Button type="button" size="sm" variant="secondary" onClick={() => setDocOpen(true)}>
            Adicionar documento
          </Button>
        ) : null}
        {canManage ? (
          <Button type="button" size="sm" variant="outline" onClick={() => void startProfessionalization()}>
            Solicitar profissionalização
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="secondary" onClick={openDossierPdf}>
          Dossiê contratual (PDF)
        </Button>
        <Button type="button" size="sm" variant="outline" asChild>
          <Link href={`/dashboard/relatorios/futebol/contratos-atletas?tenantId=${tenantId}`}>
            Relatório de contratos
          </Link>
        </Button>
      </div>

      <PlayerAthleteContractFinanceSection
        playerId={playerId}
        tenantId={tenantId}
        canViewFinancial={canViewFinancial}
        canManage={canManage && canViewFinancial}
        financeLinks={canViewFinancial ? ((hub?.financeLinks ?? []) as AthleteFinanceLinkRow[]) : []}
        financialSummary={
          canViewFinancial && hub?.financialSummary && !("restricted" in hub.financialSummary)
            ? (hub.financialSummary as AthleteFinancialSummary)
            : null
        }
        contracts={(hub?.contracts ?? []).map((c) => {
          const row = c as { id: string; contractType?: { name?: string } };
          return {
            id: row.id,
            label: row.contractType?.name ?? `Contrato ${row.id.slice(0, 8)}`,
          };
        })}
        federativeId={
          hub?.federative && typeof (hub.federative as { id?: string }).id === "string"
            ? String((hub.federative as { id: string }).id)
            : null
        }
        onReload={load}
      />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Documentos do hub</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Categoria</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead>Emissão</TableHead>
                <TableHead>Validade</TableHead>
                <TableHead className="text-right">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!hub?.attachments?.length ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-6">
                    {loading ? "Carregando…" : "Nenhum documento."}
                  </TableCell>
                </TableRow>
              ) : (
                hub.attachments.map((a) => {
                  const row = a as {
                    id: string;
                    category?: string;
                    documentType?: string;
                    description?: string;
                    issueDate?: string;
                    expirationDate?: string;
                    uploadedByEmail?: string;
                    uploadedAt?: string;
                    contractLabel?: string;
                  };
                  return (
                    <TableRow key={row.id}>
                      <TableCell>{row.category}</TableCell>
                      <TableCell>{row.documentType ?? "—"}</TableCell>
                      <TableCell>
                        {row.description ?? "—"}
                        {row.contractLabel ? (
                          <span className="block text-xs text-muted-foreground">{row.contractLabel}</span>
                        ) : null}
                      </TableCell>
                      <TableCell>{row.issueDate?.slice(0, 10) ?? "—"}</TableCell>
                      <TableCell>{row.expirationDate?.slice(0, 10) ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <Button type="button" size="sm" variant="link" asChild>
                          <a
                            href={athleteContractDocumentFileUrl(playerId, row.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Abrir
                          </a>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="rounded-xl border border-border/80">
        <CardContent className="grid grid-cols-2 items-end gap-4 p-4 max-[420px]:grid-cols-1 md:gap-8">
          <div className="min-w-0 space-y-2 border-border/50 pr-0 md:border-r md:pr-6 max-[420px]:border-0 max-[420px]:pr-0">
            <CardTitle className="text-base">Avaliação</CardTitle>
            {hub?.evaluation?.status ? (
              <p className="text-xs text-muted-foreground">
                Situação atual: {EVAL_OPTIONS.find((o) => o.value === String(hub.evaluation?.status))?.label ?? String(hub.evaluation.status)}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhuma avaliação registrada.</p>
            )}
            <div className="flex items-stretch gap-2">
              <NativeSelect
                value={evalStatus}
                onChange={(e) => setEvalStatus(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1"
              >
                {EVAL_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
              <Button type="button" className="min-h-[44px] shrink-0 px-4" onClick={() => void saveEvaluation()} disabled={!canManage}>
                Salvar
              </Button>
            </div>
          </div>
          <div className="min-w-0 space-y-2 md:pl-2">
            <CardTitle className="text-base">Federação</CardTitle>
            {profile.sports?.cbf?.trim() ? (
              <p className="text-xs text-muted-foreground">Registro CBF já informado na ficha esportiva.</p>
            ) : null}
            {hub?.federative?.status ? (
              <p className="text-xs text-muted-foreground">
                Situação atual: {FED_OPTIONS.find((o) => o.value === String(hub.federative?.status))?.label ?? String(hub.federative.status)}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhum processo federativo registrado.</p>
            )}
            <div className="flex items-stretch gap-2">
              <NativeSelect
                value={fedStatus}
                onChange={(e) => setFedStatus(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1"
              >
                {FED_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
              <Button type="button" className="min-h-[44px] shrink-0 px-4" onClick={() => void saveFederative()} disabled={!canManage}>
                Salvar
              </Button>
            </div>
            {evalStatus === "APROVADO" && canManage ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full max-[420px]:w-full md:w-auto"
                onClick={() => {
                  setFedStatus("PENDENTE");
                  void saveFederative();
                }}
              >
                Iniciar/atualizar federação
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Dialog open={docOpen} onOpenChange={setDocOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adicionar documento</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <NativeSelect value={docCategory} onChange={(e) => setDocCategory(e.target.value)}>
              {DOCUMENT_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
            <Input value={docType} onChange={(e) => setDocType(e.target.value)} placeholder="Tipo do documento" />
            <Textarea value={docDesc} onChange={(e) => setDocDesc(e.target.value)} placeholder="Descrição" rows={2} />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="date"
                className="text-foreground"
                value={docIssue}
                onChange={(e) => setDocIssue(e.target.value)}
                aria-label="Emissão"
              />
              <Input
                type="date"
                className="text-foreground"
                value={docExpiry}
                onChange={(e) => setDocExpiry(e.target.value)}
                aria-label="Validade"
              />
            </div>
            <NativeSelect value={docContractId} onChange={(e) => setDocContractId(e.target.value)}>
              <option value="">Vínculo contrato (opcional)</option>
              {(hub?.contracts ?? []).map((c) => (
                <option key={String((c as { id: string }).id)} value={String((c as { id: string }).id)}>
                  {(c as { contractType?: { name?: string } }).contractType?.name ?? String((c as { id: string }).id)}
                </option>
              ))}
            </NativeSelect>
            <Input ref={fileRef} type="file" accept=".pdf,image/*" className="text-foreground" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDocOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={() => void submitDocument()}>
              Enviar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FeedbackModal
        open={!!feedback}
        onOpenChange={() => setFeedback(null)}
        title={feedback?.title ?? ""}
        message={feedback?.message ?? ""}
      />
    </div>
  );
}

export function PlayerAdmissionStatusStrip({
  playerId,
  cbf,
}: {
  playerId: string;
  cbf?: string | null;
}) {
  const [evaluation, setEvaluation] = useState<string | null>(null);
  const [federative, setFederative] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .get<AthleteContractHubDto>(`/players/${playerId}/athlete-contract-hub`)
      .then((r) => {
        if (cancelled) return;
        const evalStatus = r.data.evaluation?.status;
        const fedStatus = r.data.federative?.status;
        setEvaluation(evalStatus ? String(evalStatus) : null);
        setFederative(fedStatus ? String(fedStatus) : null);
      })
      .catch(() => {
        if (!cancelled) {
          setEvaluation(null);
          setFederative(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [playerId]);

  const evalLabel = EVAL_OPTIONS.find((o) => o.value === evaluation)?.label ?? "Sem registro";
  const fedLabel = FED_OPTIONS.find((o) => o.value === federative)?.label ?? "Sem registro";

  return (
    <div className="space-y-1 rounded-lg border border-border/60 px-3 py-2 text-sm sm:col-span-2">
      <p>Avaliação: {evalLabel}</p>
      <p>Federação: {fedLabel}</p>
      {cbf?.trim() ? <p className="text-muted-foreground">Registro CBF informado nesta ficha.</p> : null}
    </div>
  );
}

"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2, Pencil, Plus, Trash2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, nativeSelectClassName } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { cup360 } from "@/lib/cup360-design-tokens";
import { getPublicImageUrl } from "@/lib/media-url";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { uploadAthleteContractDocument } from "@/lib/athlete-contract-hub";
import { ContractCreationWizard } from "./ContractCreationWizard";

export type ContractTypeRow = { id: string; name: string; code: string; active: boolean };

type PartyRow = { partyType: string; partyName: string; roleLabel: string; percentage: string };
type ParticipationRow = { participationType: string; partyName: string; percentage: string };

export type AthleteContractDto = {
  id: string;
  status: string;
  startDate?: string | null;
  endDate?: string | null;
  isLegacyImport?: boolean;
  originClubName?: string | null;
  destinationClubName?: string | null;
  notes?: string | null;
  contractType?: { id: string; name: string } | null;
  workflowStage?: string | null;
  instrumentKind?: string | null;
  parties?: Array<{
    partyType: string;
    partyName: string;
    roleLabel?: string | null;
    percentage?: number | string | null;
  }>;
  participations?: Array<{
    participationType: string;
    partyName?: string | null;
    percentage?: number | string | null;
  }>;
};

const NEXT_STAGE: Record<string, string> = {
  draft: "negotiation_review",
  negotiation_review: "internal_approval",
  internal_approval: "legal_review",
  legal_review: "ready_for_signature",
  ready_for_signature: "sent_for_signature",
  sent_for_signature: "fully_signed",
  partially_signed: "fully_signed",
  fully_signed: "active",
  pending_federal_registration: "active",
};

const STAGE_LABEL: Record<string, string> = {
  draft: "Rascunho",
  negotiation_review: "Revisão da negociação",
  internal_approval: "Aprovação interna",
  legal_review: "Revisão jurídica",
  ready_for_signature: "Pronto para assinatura",
  sent_for_signature: "Enviado para assinatura",
  partially_signed: "Parcialmente assinado",
  fully_signed: "Totalmente assinado",
  pending_federal_registration: "Registro federal pendente",
  active: "Vigente",
  expired: "Encerrado por prazo",
  terminated: "Rescindido",
};

const INSTRUMENTS = [
  { value: "professional_employment", label: "Contrato de trabalho desportivo" },
  { value: "sports_formation", label: "Contrato de formação" },
  { value: "image_rights", label: "Direito de imagem" },
  { value: "signing_bonus", label: "Luvas" },
  { value: "performance_bonus", label: "Bônus de desempenho" },
  { value: "economic_rights_assignment", label: "Direitos econômicos futuros" },
  { value: "intermediation_exclusivity", label: "Intermediação e exclusividade" },
  { value: "amendment_or_termination", label: "Aditivo ou rescisão" },
];

const STATUS_OPTS = [
  { value: "DRAFT", label: "Rascunho" },
  { value: "ACTIVE", label: "Ativo" },
  { value: "PENDING_SIGNATURE", label: "Aguardando assinatura" },
  { value: "EXPIRING", label: "Vencendo" },
  { value: "ARCHIVED", label: "Arquivado" },
  { value: "TERMINATED", label: "Encerrado" },
];

const PARTY_TYPES = [
  { value: "club", label: "Clube" },
  { value: "athlete", label: "Atleta" },
  { value: "guardian", label: "Responsável legal" },
  { value: "agent", label: "Agente" },
  { value: "witness", label: "Testemunha" },
  { value: "partner", label: "Parceiro" },
  { value: "other", label: "Outro" },
];

const PART_TYPES = [
  { value: "economic_rights", label: "Direitos econômicos" },
  { value: "ownership_split", label: "Participação societária" },
  { value: "agent_commission", label: "Comissão agente" },
  { value: "partnership", label: "Parceria" },
  { value: "other", label: "Outro" },
];

function slugCode(name: string) {
  return name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48);
}

function fmtDate(v?: string | null) {
  if (!v) return "—";
  return String(v).slice(0, 10);
}

function statusLabel(code: string) {
  return STATUS_OPTS.find((o) => o.value === code)?.label ?? code;
}

function statusBadgeClass(code: string) {
  switch (code) {
    case "ACTIVE":
      return "border-emerald-600/35 bg-emerald-500/12 text-emerald-900 dark:text-emerald-200";
    case "EXPIRING":
    case "PENDING_SIGNATURE":
      return "border-amber-600/35 bg-amber-500/12 text-amber-950 dark:text-amber-100";
    case "TERMINATED":
    case "ARCHIVED":
      return "border-border/60 bg-muted/40 text-muted-foreground";
    default:
      return "border-border/60 bg-muted/30 text-foreground";
  }
}

function emptyParty(): PartyRow {
  return { partyType: "club", partyName: "", roleLabel: "", percentage: "" };
}

function emptyPart(): ParticipationRow {
  return { participationType: "economic_rights", partyName: "", percentage: "" };
}

const FIELD_SELECT = cn(nativeSelectClassName(), "min-h-[44px] w-full min-w-0");
const FIELD_INPUT = "min-h-[44px] w-full min-w-0 text-foreground";
const FIELD_DATE = cn(
  FIELD_INPUT,
  "block [&::-webkit-calendar-picker-indicator]:ml-1 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-90",
  "[&::-webkit-datetime-edit]:min-w-0 [&::-webkit-datetime-edit]:text-foreground",
  "[&::-webkit-datetime-edit-fields-wrapper]:text-foreground",
);
const FILE_INPUT_CLASS =
  "min-h-[44px] w-full text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:text-xs file:font-medium file:text-primary-foreground";

function DialogField({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

function DialogSection({
  title,
  children,
  trailing,
}: {
  title: string;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <section
      className={cn(
        "space-y-4 rounded-lg border p-4 sm:p-5",
        "border-zinc-200 bg-white shadow-sm athlete-contract-section",
        "dark:border-border/60 dark:bg-muted/20 dark:shadow-none",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={cup360.type.sectionTitle}>{title}</h3>
        {trailing}
      </div>
      {children}
    </section>
  );
}

type Props = {
  playerId: string;
  tenantId: string;
  tenantName?: string | null;
  playerName?: string | null;
  playerPhotoUrl?: string | null;
  contracts: AthleteContractDto[];
  types: ContractTypeRow[];
  canManage: boolean;
  canManageTypes: boolean;
  canSubmitPerformance?: boolean;
  canViewFinancial?: boolean;
  loading: boolean;
  onReload: () => void;
  onTypesChange: (rows: ContractTypeRow[]) => void;
};

export function PlayerAthleteContractsPanel({
  playerId,
  tenantId,
  tenantName,
  playerName,
  playerPhotoUrl,
  contracts,
  types,
  canManage,
  canManageTypes,
  canSubmitPerformance = false,
  canViewFinancial = false,
  loading,
  onReload,
  onTypesChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [typeDialog, setTypeDialog] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [historic, setHistoric] = useState(false);
  const [saving, setSaving] = useState(false);
  const [typeName, setTypeName] = useState("");
  const [typeCode, setTypeCode] = useState("");
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  const [contractTypeId, setContractTypeId] = useState("");
  const [instrumentKind, setInstrumentKind] = useState("");
  const [evidenceContractId, setEvidenceContractId] = useState("");
  const [evidenceRules, setEvidenceRules] = useState<Array<{ id: string; metric: string }>>([]);
  const [evidenceRuleId, setEvidenceRuleId] = useState("");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [evidenceKind, setEvidenceKind] = useState("official_stat");
  const [evidenceDate, setEvidenceDate] = useState("");
  const [status, setStatus] = useState("DRAFT");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [originClub, setOriginClub] = useState("");
  const [destinationClub, setDestinationClub] = useState("");
  const [notes, setNotes] = useState("");
  const [parties, setParties] = useState<PartyRow[]>([emptyParty()]);
  const [participations, setParticipations] = useState<ParticipationRow[]>([emptyPart()]);
  const [contractFileName, setContractFileName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const activeTypes = useMemo(() => types.filter((t) => t.active), [types]);

  function resetForm() {
    setEditId(null);
    setHistoric(false);
    setContractTypeId("");
    setStatus("DRAFT");
    setStartDate("");
    setEndDate("");
    setOriginClub("");
    setDestinationClub("");
    setNotes("");
    setParties([emptyParty()]);
    setParticipations([emptyPart()]);
    setContractFileName("");
    if (fileRef.current) fileRef.current.value = "";
  }

  function openCreate(hist = false) {
    resetForm();
    setHistoric(hist);
    setStatus(hist ? "ACTIVE" : "DRAFT");
    setOpen(true);
  }

  function openEdit(row: AthleteContractDto) {
    setEditId(row.id);
    setHistoric(Boolean(row.isLegacyImport));
    setContractTypeId(row.contractType?.id ?? "");
    setStatus(row.status || "DRAFT");
    setStartDate(fmtDate(row.startDate) === "—" ? "" : fmtDate(row.startDate));
    setEndDate(fmtDate(row.endDate) === "—" ? "" : fmtDate(row.endDate));
    setOriginClub(row.originClubName ?? "");
    setDestinationClub(row.destinationClubName ?? "");
    setNotes(row.notes ?? "");
    setParties(
      row.parties?.length
        ? row.parties.map((p) => ({
            partyType: p.partyType,
            partyName: p.partyName,
            roleLabel: p.roleLabel ?? "",
            percentage: p.percentage != null ? String(p.percentage) : "",
          }))
        : [emptyParty()],
    );
    setParticipations(
      row.participations?.length
        ? row.participations.map((p) => ({
            participationType: p.participationType,
            partyName: p.partyName ?? "",
            percentage: p.percentage != null ? String(p.percentage) : "",
          }))
        : [emptyPart()],
    );
    setOpen(true);
  }

  async function saveNewType() {
    const name = typeName.trim();
    if (!name) return;
    const code = (typeCode.trim() || slugCode(name)).slice(0, 48);
    try {
      const { data } = await api.post<ContractTypeRow>(`/tenants/${tenantId}/athlete-contract-types`, {
        code,
        name,
      });
      onTypesChange([...types, data]);
      setContractTypeId(data.id);
      setTypeDialog(false);
      setTypeName("");
      setTypeCode("");
      setFeedback({ title: "Tipo de contrato", message: "Tipo cadastrado e selecionado." });
    } catch (e) {
      setFeedback({
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível criar o tipo.",
      });
    }
  }

  async function loadEvidenceRules(contractId: string) {
    setEvidenceContractId(contractId);
    setEvidenceRuleId("");
    if (!contractId) {
      setEvidenceRules([]);
      return;
    }
    try {
      const res = await api.get<Array<{ id: string; metric: string }>>(
        `/players/${playerId}/athlete-contracts/${contractId}/bonus-rules`,
      );
      setEvidenceRules(res.data ?? []);
    } catch (e) {
      setEvidenceRules([]);
      setFeedback({ title: "Desempenho", message: e instanceof Error ? e.message : "Não foi possível carregar as regras." });
    }
  }

  async function advance(contractId: string, stage: string) {
    try {
      await api.post(`/players/${playerId}/athlete-contracts/${contractId}/workflow`, { stage });
      setFeedback({ title: "Contrato", message: "Etapa atualizada." });
      onReload();
    } catch (e) {
      setFeedback({ title: "Contrato", message: e instanceof Error ? e.message : "Não foi possível avançar a etapa." });
    }
  }

  async function submitEvidence() {
    if (!evidenceContractId || !evidenceRuleId || !evidenceRef.trim()) {
      setFeedback({ title: "Desempenho", message: "Informe o contrato, a regra e a referência do evento." });
      return;
    }
    try {
      await api.post(`/players/${playerId}/athlete-contracts/${evidenceContractId}/bonus-evidence`, {
        ruleId: evidenceRuleId,
        eventRef: evidenceRef.trim(),
        evidenceKind,
        triggerOn: evidenceDate || undefined,
      });
      setEvidenceRef("");
      setFeedback({ title: "Desempenho", message: "Evidência registrada para validação." });
    } catch (e) {
      setFeedback({ title: "Desempenho", message: e instanceof Error ? e.message : "Não foi possível registrar a evidência." });
    }
  }

  async function submitContract() {
    if (saving) return;
    if (!contractTypeId || !startDate || !endDate) {
      setFeedback({
        title: "Contrato",
        message: "Informe o tipo de contrato e as datas de início e fim.",
      });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        contractTypeId: contractTypeId || undefined,
        instrumentKind: instrumentKind || undefined,
        status,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        originClubName: originClub.trim() || undefined,
        destinationClubName: destinationClub.trim() || undefined,
        clubName: tenantName ?? undefined,
        notes: notes.trim() || undefined,
        parties: parties
          .filter((p) => p.partyName.trim())
          .map((p) => ({
            partyType: p.partyType,
            partyName: p.partyName.trim(),
            roleLabel: p.roleLabel.trim() || undefined,
            percentage: p.percentage.trim() ? Number(p.percentage) : undefined,
          })),
        participations: participations
          .filter((p) => p.partyName.trim() || p.percentage.trim())
          .map((p) => ({
            participationType: p.participationType,
            partyName: p.partyName.trim() || undefined,
            percentage: p.percentage.trim() ? Number(p.percentage) : undefined,
          })),
      };

      let contractId = editId;
      if (editId) {
        await api.patch(`/players/${playerId}/athlete-contracts/${editId}`, payload);
      } else if (historic) {
        const res = await api.post<{ id: string }>(`/players/${playerId}/athlete-contracts/legacy`, {
          ...payload,
          status: "ACTIVE",
          legacySourceLabel: fileRef.current?.files?.[0] ? "arquivo_digital" : "registro_manual",
        });
        contractId = res.data.id;
      } else {
        const res = await api.post<{ id: string }>(`/players/${playerId}/athlete-contracts`, payload);
        contractId = res.data.id;
      }

      const file = fileRef.current?.files?.[0];
      if (file && contractId) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("category", "CONTRACTUAL");
        fd.append("documentType", "contrato_pdf");
        fd.append("contractId", contractId);
        if (notes.trim()) fd.append("description", notes.trim());
        await uploadAthleteContractDocument(playerId, fd);
      }

      setOpen(false);
      resetForm();
      onReload();
      setFeedback({ title: "Contrato", message: editId ? "Contrato atualizado." : "Contrato registrado." });
    } catch (e) {
      setFeedback({
        title: "Erro",
        message: e instanceof Error ? e.message : "Não foi possível salvar o contrato.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Card className={cn("overflow-hidden", cup360.surface1)}>
        <CardHeader className="flex flex-col gap-3 border-b border-border/50 bg-muted/10 px-4 pb-3 pt-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <CardTitle className={cup360.type.sectionTitle}>Contratos do atleta</CardTitle>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <ContractCreationWizard
                playerId={playerId}
                tenantId={tenantId}
                playerName={playerName}
                tenantName={tenantName}
                canViewFinancial={canViewFinancial}
              />
              <Button type="button" size="sm" onClick={() => openCreate(false)}>
                <Plus className="mr-1 h-4 w-4" />
                Novo contrato
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => openCreate(true)}>
                Incluir já assinado
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="overflow-x-auto p-0 sm:p-0">
          <Table>
            <TableHeader>
              <TableRow className="h-10 hover:bg-transparent">
                <TableHead className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Tipo
                </TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Status
                </TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Início
                </TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Fim
                </TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Parceiro / destino
                </TableHead>
                <TableHead className="w-16" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </TableCell>
                </TableRow>
              ) : contracts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    Nenhum contrato neste cadastro. Use &quot;Novo contrato&quot; ou &quot;Incluir já assinado&quot;.
                  </TableCell>
                </TableRow>
              ) : (
                contracts.map((c) => (
                  <TableRow key={c.id} id={`athlete-contract-${c.id}`} className="h-11">
                    <TableCell className="text-sm font-medium">
                      {c.contractType?.name ?? (c.isLegacyImport ? "Histórico" : "—")}
                      {c.workflowStage ? (
                        <div className="text-xs text-muted-foreground">{STAGE_LABEL[c.workflowStage] ?? c.workflowStage}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium",
                          statusBadgeClass(c.status),
                        )}
                      >
                        {statusLabel(c.status)}
                      </span>
                    </TableCell>
                    <TableCell>{fmtDate(c.startDate)}</TableCell>
                    <TableCell>{fmtDate(c.endDate)}</TableCell>
                    <TableCell>{c.destinationClubName || c.originClubName || "—"}</TableCell>
                    <TableCell className="text-right">
                      {canManage ? (
                        <Button type="button" variant="ghost" size="icon" onClick={() => openEdit(c)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      ) : null}
                      {canManage && c.workflowStage && NEXT_STAGE[c.workflowStage] ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="ml-1 min-h-11"
                          onClick={() => void advance(c.id, NEXT_STAGE[c.workflowStage!]!)}
                        >
                          Avançar
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {canSubmitPerformance ? (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-base">Desempenho contratual</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <NativeSelect value={evidenceContractId} onChange={(e) => void loadEvidenceRules(e.target.value)} className={FIELD_SELECT}>
              <option value="">Contrato</option>
              {contracts.map((c) => (
                <option key={c.id} value={c.id}>{c.contractType?.name ?? c.id}</option>
              ))}
            </NativeSelect>
            <NativeSelect value={evidenceRuleId} onChange={(e) => setEvidenceRuleId(e.target.value)} className={FIELD_SELECT}>
              <option value="">Regra</option>
              {evidenceRules.map((rule) => (
                <option key={rule.id} value={rule.id}>{rule.metric}</option>
              ))}
            </NativeSelect>
            <Input className={FIELD_INPUT} value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} placeholder="Referência do evento" />
            <Input type="date" className={FIELD_DATE} value={evidenceDate} onChange={(e) => setEvidenceDate(e.target.value)} />
            <NativeSelect value={evidenceKind} onChange={(e) => setEvidenceKind(e.target.value)} className={FIELD_SELECT}>
              <option value="official_stat">Estatística oficial</option>
              <option value="manual">Evidência manual</option>
            </NativeSelect>
            <Button type="button" className="min-h-11" onClick={() => void submitEvidence()}>Registrar</Button>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetForm(); }}>
        <DialogContent
          className="athlete-contract-dialog w-[min(40rem,calc(100vw-1.25rem))] max-w-[40rem] sm:max-w-[40rem]"
          contentClassName="flex max-h-[min(92vh,calc(100vh-1.5rem))] flex-col gap-0 overflow-hidden p-0"
        >
          <DialogHeader className="shrink-0 space-y-0 border-b border-zinc-200 bg-white px-5 py-4 text-left dark:border-border/60 dark:bg-muted/10 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-violet-500/35 bg-muted">
                {playerPhotoUrl ? (
                  <img
                    src={getPublicImageUrl(playerPhotoUrl)}
                    alt=""
                    className="h-full w-full object-cover object-[center_20%]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <DialogTitle className="truncate text-base font-semibold tracking-tight">
                  {playerName?.trim() || "Atleta"}
                </DialogTitle>
                <p className="text-xs text-muted-foreground">
                  {editId ? "Editar contrato" : historic ? "Contrato já assinado" : "Novo contrato"}
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 dark:bg-transparent sm:px-6">
            <div className="flex w-full flex-col gap-4">
            <DialogSection title="Dados do contrato">
              <div className="flex flex-col gap-4">
                <DialogField label="Tipo de contratação">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                    <NativeSelect
                      value={contractTypeId}
                      onChange={(e) => setContractTypeId(e.target.value)}
                      className={cn(FIELD_SELECT, "sm:min-w-0 sm:flex-1")}
                    >
                      <option value="">Selecione…</option>
                      {activeTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </NativeSelect>
                    {activeTypes.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Nenhum tipo de contrato configurado.
                        {canManageTypes ? (
                          <>
                            {" "}
                            <a
                              className="underline"
                              href={`/dashboard/relatorios/futebol/contratos-atletas/tipos?tenantId=${tenantId}`}
                            >
                              Configurar tipos
                            </a>
                          </>
                        ) : null}
                      </p>
                    ) : null}
                    {canManageTypes ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] shrink-0 sm:px-4"
                        onClick={() => setTypeDialog(true)}
                      >
                        Novo tipo
                      </Button>
                    ) : null}
                  </div>
                </DialogField>
                <div className="grid grid-cols-1 gap-3 min-[520px]:grid-cols-3 min-[520px]:items-end">
                  <DialogField label="Instrumento">
                    <NativeSelect value={instrumentKind} onChange={(e) => setInstrumentKind(e.target.value)} className={FIELD_SELECT}>
                      <option value="">Selecione…</option>
                      {INSTRUMENTS.map((item) => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </NativeSelect>
                  </DialogField>
                  <DialogField label="Status">
                    <NativeSelect
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                      className={FIELD_SELECT}
                    >
                      {STATUS_OPTS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </DialogField>
                  <DialogField label="Início da vigência">
                    <Input
                      type="date"
                      className={FIELD_DATE}
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </DialogField>
                  <DialogField label="Fim da vigência">
                    <Input
                      type="date"
                      className={FIELD_DATE}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </DialogField>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                  <DialogField label="Clube de origem">
                    <Input
                      value={originClub}
                      onChange={(e) => setOriginClub(e.target.value)}
                      className={FIELD_INPUT}
                      placeholder="Empréstimo ou transferência"
                    />
                  </DialogField>
                  <DialogField label="Clube parceiro / destino">
                    <Input
                      value={destinationClub}
                      onChange={(e) => setDestinationClub(e.target.value)}
                      className={FIELD_INPUT}
                      placeholder="Opcional"
                    />
                  </DialogField>
                </div>
              </div>
            </DialogSection>

            <DialogSection
              title="Partes"
              trailing={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  onClick={() => setParties([...parties, emptyParty()])}
                >
                  <Plus className="mr-1 h-4 w-4" />
                  Adicionar
                </Button>
              }
            >
              <div className="divide-y divide-border/50">
                {parties.map((p, i) => (
                  <div key={i} className={cn("space-y-3 py-3 first:pt-0 last:pb-0")}>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                    <DialogField label="Tipo">
                      <NativeSelect
                        value={p.partyType}
                        onChange={(e) => {
                          const next = [...parties];
                          next[i] = { ...next[i], partyType: e.target.value };
                          setParties(next);
                        }}
                        className={FIELD_SELECT}
                      >
                        {PARTY_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </DialogField>
                    <DialogField label="Nome">
                      <Input
                        value={p.partyName}
                        onChange={(e) => {
                          const next = [...parties];
                          next[i] = { ...next[i], partyName: e.target.value };
                          setParties(next);
                        }}
                        className={FIELD_INPUT}
                        placeholder="Nome da parte"
                      />
                    </DialogField>
                    <DialogField label="Papel">
                      <Input
                        value={p.roleLabel}
                        onChange={(e) => {
                          const next = [...parties];
                          next[i] = { ...next[i], roleLabel: e.target.value };
                          setParties(next);
                        }}
                        className={FIELD_INPUT}
                        placeholder="Opcional"
                      />
                    </DialogField>
                    </div>
                    {parties.length > 1 ? (
                      <div className="flex justify-end border-t border-border/40 pt-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => setParties(parties.filter((_, j) => j !== i))}
                        >
                          <Trash2 className="mr-1 h-4 w-4" />
                          Remover parte
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </DialogSection>

            <DialogSection
              title="Direitos econômicos"
              trailing={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  onClick={() => setParticipations([...participations, emptyPart()])}
                >
                  <Plus className="mr-1 h-4 w-4" />
                  Adicionar
                </Button>
              }
            >
              <div className="divide-y divide-border/50">
                {participations.map((p, i) => (
                  <div key={i} className={cn("space-y-3 py-3 first:pt-0 last:pb-0")}>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                    <DialogField label="Tipo">
                      <NativeSelect
                        value={p.participationType}
                        onChange={(e) => {
                          const next = [...participations];
                          next[i] = { ...next[i], participationType: e.target.value };
                          setParticipations(next);
                        }}
                        className={FIELD_SELECT}
                      >
                        {PART_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </DialogField>
                    <DialogField label="Titular">
                      <Input
                        value={p.partyName}
                        onChange={(e) => {
                          const next = [...participations];
                          next[i] = { ...next[i], partyName: e.target.value };
                          setParticipations(next);
                        }}
                        className={FIELD_INPUT}
                        placeholder="Clube ou titular"
                      />
                    </DialogField>
                    <DialogField label="Percentual (%)">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={p.percentage}
                        onChange={(e) => {
                          const next = [...participations];
                          next[i] = { ...next[i], percentage: e.target.value };
                          setParticipations(next);
                        }}
                        className={FIELD_INPUT}
                        placeholder="0–100"
                      />
                    </DialogField>
                    </div>
                    {participations.length > 1 ? (
                      <div className="flex justify-end border-t border-border/40 pt-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => setParticipations(participations.filter((_, j) => j !== i))}
                        >
                          <Trash2 className="mr-1 h-4 w-4" />
                          Remover linha
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </DialogSection>

            <DialogSection title="Observações e anexo">
              <div className="grid gap-4">
                <DialogField label="Observações">
                  <Textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    className="min-h-[88px] w-full resize-y text-foreground"
                    placeholder="Notas internas sobre este contrato"
                  />
                </DialogField>
                <DialogField label={historic ? "PDF do contrato" : "Anexo (PDF ou imagem)"}>
                  <Input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,image/*"
                    className={FILE_INPUT_CLASS}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      setContractFileName(f?.name ?? "");
                    }}
                  />
                  {contractFileName ? (
                    <p className="text-xs text-muted-foreground">Arquivo: {contractFileName}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Opcional em rascunho; recomendado quando já assinado.
                    </p>
                  )}
                </DialogField>
              </div>
            </DialogSection>
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-zinc-200 bg-zinc-50 px-5 py-4 dark:border-border/60 dark:bg-muted/10 sm:flex-row sm:justify-end sm:px-6">
            <Button type="button" variant="outline" className="min-h-[44px] w-full sm:w-auto" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              className="min-h-[44px] w-full min-w-[7rem] sm:w-auto"
              disabled={saving}
              onClick={() => void submitContract()}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={typeDialog} onOpenChange={setTypeDialog}>
        <DialogContent className="w-[min(28rem,calc(100vw-1.5rem))] sm:max-w-md" fitContent>
          <DialogHeader className="text-left">
            <DialogTitle>Novo tipo de contrato</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <DialogField label="Nome exibido">
              <Input
                value={typeName}
                onChange={(e) => {
                  setTypeName(e.target.value);
                  if (!typeCode.trim()) setTypeCode(slugCode(e.target.value));
                }}
                className={FIELD_INPUT}
                placeholder="Ex.: Formação, Parceria"
              />
            </DialogField>
            <DialogField label="Código interno">
              <Input
                value={typeCode}
                onChange={(e) => setTypeCode(e.target.value)}
                className={FIELD_INPUT}
                placeholder="Gerado automaticamente"
              />
            </DialogField>
          </div>
          <DialogFooter className="pt-1">
            <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => setTypeDialog(false)}>
              Cancelar
            </Button>
            <Button type="button" className="min-h-[44px]" onClick={() => void saveNewType()}>
              Salvar tipo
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
    </>
  );
}
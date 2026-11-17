"use client";

import { useMemo, useRef, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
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
  { value: "agent", label: "Agente" },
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

function emptyParty(): PartyRow {
  return { partyType: "club", partyName: "", roleLabel: "", percentage: "" };
}

function emptyPart(): ParticipationRow {
  return { participationType: "economic_rights", partyName: "", percentage: "" };
}

type Props = {
  playerId: string;
  tenantId: string;
  tenantName?: string | null;
  contracts: AthleteContractDto[];
  types: ContractTypeRow[];
  canManage: boolean;
  canManageTypes: boolean;
  loading: boolean;
  onReload: () => void;
  onTypesChange: (rows: ContractTypeRow[]) => void;
};

export function PlayerAthleteContractsPanel({
  playerId,
  tenantId,
  tenantName,
  contracts,
  types,
  canManage,
  canManageTypes,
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
  const [status, setStatus] = useState("DRAFT");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [originClub, setOriginClub] = useState("");
  const [destinationClub, setDestinationClub] = useState("");
  const [notes, setNotes] = useState("");
  const [parties, setParties] = useState<PartyRow[]>([emptyParty()]);
  const [participations, setParticipations] = useState<ParticipationRow[]>([emptyPart()]);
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
    if (fileRef.current) fileRef.current.value = "";
  }

  function openCreate(hist = false) {
    resetForm();
    setHistoric(hist);
    if (hist) setStatus("ARCHIVED");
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

  async function submitContract() {
    setSaving(true);
    try {
      const payload = {
        contractTypeId: contractTypeId || undefined,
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
        let attachmentId: string | undefined;
        const file = fileRef.current?.files?.[0];
        if (file) {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("category", "CONTRACTUAL");
          fd.append("documentType", "contrato_historico");
          fd.append("description", notes.trim() || "Contrato já assinado");
          const uploaded = await uploadAthleteContractDocument(playerId, fd);
          attachmentId = uploaded.id;
        }
        const res = await api.post<{ id: string }>(`/players/${playerId}/athlete-contracts/legacy`, {
          ...payload,
          legacySourceLabel: file ? "arquivo_digital" : "registro_manual",
          attachmentId,
        });
        contractId = res.data.id;
      } else {
        const res = await api.post<{ id: string }>(`/players/${playerId}/athlete-contracts`, payload);
        contractId = res.data.id;
      }

      const file = fileRef.current?.files?.[0];
      if (file && contractId && !historic) {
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
      <Card>
        <CardHeader className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Contratos do atleta</CardTitle>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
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
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tipo</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Início</TableHead>
                <TableHead>Fim</TableHead>
                <TableHead>Parceiro / destino</TableHead>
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
                  <TableRow key={c.id} id={`athlete-contract-${c.id}`}>
                    <TableCell>
                      {c.contractType?.name ?? (c.isLegacyImport ? "Histórico" : "—")}
                    </TableCell>
                    <TableCell>{c.status}</TableCell>
                    <TableCell>{fmtDate(c.startDate)}</TableCell>
                    <TableCell>{fmtDate(c.endDate)}</TableCell>
                    <TableCell>{c.destinationClubName || c.originClubName || "—"}</TableCell>
                    <TableCell className="text-right">
                      {canManage ? (
                        <Button type="button" variant="ghost" size="icon" onClick={() => openEdit(c)}>
                          <Pencil className="h-4 w-4" />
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

      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetForm(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editId ? "Editar contrato" : historic ? "Contrato já assinado" : "Novo contrato"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end">
              <NativeSelect
                value={contractTypeId}
                onChange={(e) => setContractTypeId(e.target.value)}
                className="flex-1"
              >
                <option value="">Tipo de contratação…</option>
                {activeTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
              {canManageTypes ? (
                <Button type="button" size="sm" variant="outline" onClick={() => setTypeDialog(true)}>
                  Novo tipo
                </Button>
              ) : null}
            </div>
            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUS_OPTS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="date"
                className="text-foreground"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-label="Início da vigência"
              />
              <Input
                type="date"
                className="text-foreground"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-label="Fim da vigência"
              />
            </div>
            <Input
              value={originClub}
              onChange={(e) => setOriginClub(e.target.value)}
              placeholder="Clube de origem (empréstimo / transferência)"
            />
            <Input
              value={destinationClub}
              onChange={(e) => setDestinationClub(e.target.value)}
              placeholder="Clube parceiro / destino"
            />

            <p className="text-sm font-medium text-foreground">Partes (parceria, clubes envolvidos)</p>
            {parties.map((p, i) => (
              <div key={i} className="grid gap-2 rounded-md border border-border/50 p-2">
                <NativeSelect
                  value={p.partyType}
                  onChange={(e) => {
                    const next = [...parties];
                    next[i] = { ...next[i], partyType: e.target.value };
                    setParties(next);
                  }}
                >
                  {PARTY_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </NativeSelect>
                <Input
                  value={p.partyName}
                  onChange={(e) => {
                    const next = [...parties];
                    next[i] = { ...next[i], partyName: e.target.value };
                    setParties(next);
                  }}
                  placeholder="Nome da parte"
                />
                <Input
                  value={p.roleLabel}
                  onChange={(e) => {
                    const next = [...parties];
                    next[i] = { ...next[i], roleLabel: e.target.value };
                    setParties(next);
                  }}
                  placeholder="Papel (opcional)"
                />
                {parties.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-fit"
                    onClick={() => setParties(parties.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="mr-1 h-4 w-4" />
                    Remover parte
                  </Button>
                ) : null}
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setParties([...parties, emptyParty()])}>
              <Plus className="mr-1 h-4 w-4" />
              Adicionar parte
            </Button>

            <p className="text-sm font-medium text-foreground">Direitos econômicos e percentuais</p>
            {participations.map((p, i) => (
              <div key={i} className="grid gap-2 rounded-md border border-border/50 p-2">
                <NativeSelect
                  value={p.participationType}
                  onChange={(e) => {
                    const next = [...participations];
                    next[i] = { ...next[i], participationType: e.target.value };
                    setParticipations(next);
                  }}
                >
                  {PART_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </NativeSelect>
                <Input
                  value={p.partyName}
                  onChange={(e) => {
                    const next = [...participations];
                    next[i] = { ...next[i], partyName: e.target.value };
                    setParticipations(next);
                  }}
                  placeholder="Clube / titular do direito"
                />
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
                  placeholder="Percentual"
                />
                {participations.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-fit"
                    onClick={() => setParticipations(participations.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="mr-1 h-4 w-4" />
                    Remover linha
                  </Button>
                ) : null}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() => setParticipations([...participations, emptyPart()])}
            >
              <Plus className="mr-1 h-4 w-4" />
              Adicionar participação
            </Button>

            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Observações" />
            <Input ref={fileRef} type="file" accept=".pdf,image/*" className="text-foreground" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={saving} onClick={() => void submitContract()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={typeDialog} onOpenChange={setTypeDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo tipo de contrato</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <Input
              value={typeName}
              onChange={(e) => {
                setTypeName(e.target.value);
                if (!typeCode.trim()) setTypeCode(slugCode(e.target.value));
              }}
              placeholder="Ex.: Formação, Parceria, Trabalho desportivo"
            />
            <Input
              value={typeCode}
              onChange={(e) => setTypeCode(e.target.value)}
              placeholder="Código interno"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTypeDialog(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={() => void saveNewType()}>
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
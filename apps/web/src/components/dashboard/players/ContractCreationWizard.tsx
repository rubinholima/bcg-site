"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { api } from "@/lib/api";

type CatalogItem = { code: string; name: string; instrumentKind: string; approvalStatus: string };
type TemplateRow = { id: string; name: string; instrumentKind: string; approvalStatus: string; versions?: Array<{ id: string; approvedAt?: string | null }> };

const STEPS = ["Atleta", "Modelo", "Dados", "Condições", "Assinantes", "Prévia", "Aprovação", "Assinatura"];

export function ContractCreationWizard({
  playerId,
  tenantId,
  playerName,
  tenantName,
  canViewFinancial,
}: {
  playerId: string;
  tenantId: string;
  playerName?: string | null;
  tenantName?: string | null;
  canViewFinancial: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [contractId, setContractId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [monthlyAmount, setMonthlyAmount] = useState("");
  const [counterpartyName, setCounterpartyName] = useState("");
  const [check, setCheck] = useState<{ missing: string[]; flags: string[]; ambiguousAmounts: boolean } | null>(null);
  const [signature, setSignature] = useState<{ credentialsPresent?: boolean; sendEnabled?: boolean } | null>(null);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    void api.get<{ drafts: CatalogItem[]; signature: { credentialsPresent?: boolean; sendEnabled?: boolean } }>("/athlete-legal-templates/catalog").then((res) => {
      setCatalog(res.data.drafts ?? []);
      setSignature(res.data.signature ?? null);
    }).catch(() => setCatalog([]));
    void api.get<TemplateRow[]>(`/tenants/${tenantId}/athlete-legal-templates`).then((res) => setTemplates(res.data ?? [])).catch(() => setTemplates([]));
  }, [open, tenantId]);

  const approved = templates.filter((item) => item.approvalStatus === "approved");

  async function createDraft() {
    const template = approved.find((item) => item.id === templateId);
    if (!template || !startDate || !endDate) {
      setFeedback({ title: "Contrato", message: "Selecione um modelo aprovado e as datas." });
      return;
    }
    const types = await api.get<Array<{ id: string }>>(`/tenants/${tenantId}/athlete-contract-types`);
    const contractTypeId = types.data?.[0]?.id;
    if (!contractTypeId) {
      setFeedback({ title: "Contrato", message: "Cadastre um tipo de contrato antes de gerar." });
      return;
    }
    const created = await api.post<{ id: string }>(`/players/${playerId}/athlete-contracts`, {
      contractTypeId,
      instrumentKind: template.instrumentKind,
      templateVersionId: template.versions?.find((version) => version.approvedAt)?.id,
      startDate,
      endDate,
      documentData: { counterpartyName: counterpartyName || undefined },
      financialTerms: canViewFinancial && monthlyAmount ? { salaryMonthly: Number(monthlyAmount), currency: "BRL" } : undefined,
    });
    setContractId(created.data.id);
    setStep(5);
  }

  async function loadCheck() {
    if (!contractId) return;
    const res = await api.get<{ missing: string[]; flags: string[]; ambiguousAmounts: boolean }>(
      `/players/${playerId}/athlete-contracts/${contractId}/document-check`,
    );
    setCheck(res.data);
  }

  async function submitReview() {
    if (!contractId) return;
    await api.post(`/players/${playerId}/athlete-contracts/${contractId}/workflow`, { stage: "negotiation_review" });
    setFeedback({ title: "Contrato", message: "Enviado para revisão." });
    setStep(7);
  }

  return (
    <>
      <Button type="button" className="min-h-11" onClick={() => { setOpen(true); setStep(0); }}>Gerar contrato</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{STEPS[step]}</DialogTitle>
          </DialogHeader>
          {step === 0 ? (
            <div className="space-y-2 text-sm">
              <p>{playerName || "Atleta"}</p>
              <p>{tenantName || "Empresa"}</p>
            </div>
          ) : null}
          {step === 1 ? (
            <NativeSelect value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="min-h-11 w-full text-foreground">
              <option value="">Modelo aprovado</option>
              {approved.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </NativeSelect>
          ) : null}
          {step === 2 ? (
            <div className="space-y-2 text-sm">
              <p>Nome, empresa, CNPJ e documentos saem do cadastro.</p>
              <p>{catalog.length} modelos de referência continuam em rascunho até o Jurídico aprovar.</p>
            </div>
          ) : null}
          {step === 3 ? (
            <div className="grid gap-2">
              <Input type="date" className="text-foreground" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <Input type="date" className="text-foreground" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              <Input value={counterpartyName} onChange={(e) => setCounterpartyName(e.target.value)} placeholder="Outra parte" className="text-foreground" />
              {canViewFinancial ? (
                <Input value={monthlyAmount} onChange={(e) => setMonthlyAmount(e.target.value)} placeholder="Valor mensal" className="text-foreground" />
              ) : null}
            </div>
          ) : null}
          {step === 4 ? <p className="text-sm">Atleta, clube e testemunhas. Formação inclui o responsável legal.</p> : null}
          {step === 5 ? (
            <div className="space-y-2 text-sm">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => void loadCheck()}>Conferir dados</Button>
              {check ? (
                <p>{check.missing.length ? `Faltam: ${check.missing.join(", ")}` : "Dados obrigatórios preenchidos."} {check.flags.length ? `Revisão: ${check.flags.join(", ")}` : ""}</p>
              ) : null}
            </div>
          ) : null}
          {step === 6 ? <p className="text-sm">A etapa seguinte envia o rascunho para revisão interna e jurídica. Nenhum valor é lançado antes da assinatura.</p> : null}
          {step === 7 ? (
            <p className="text-sm">
              {signature?.credentialsPresent ? "DocuSign configurado." : "DocuSign ainda sem credenciais."} Nenhum envelope é enviado daqui.
              {signature?.sendEnabled ? "" : " Dropbox Sign permanece disponível."}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            {step > 0 ? <Button type="button" variant="outline" className="min-h-11" onClick={() => setStep((value) => value - 1)}>Voltar</Button> : null}
            {step < 3 ? <Button type="button" className="min-h-11" onClick={() => setStep((value) => value + 1)}>Continuar</Button> : null}
            {step === 3 ? <Button type="button" className="min-h-11" onClick={() => void createDraft()}>Criar rascunho</Button> : null}
            {step === 5 || step === 6 ? <Button type="button" className="min-h-11" onClick={() => void submitReview()}>Enviar para revisão</Button> : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <FeedbackModal open={!!feedback} title={feedback?.title ?? ""} message={feedback?.message ?? ""} onOpenChange={() => setFeedback(null)} />
    </>
  );
}

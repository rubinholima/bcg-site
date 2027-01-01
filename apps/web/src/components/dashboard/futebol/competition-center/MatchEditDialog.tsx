"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { kickoffLabels } from "@/lib/coverage-rotation";
import type { CalendarMatch } from "../CompetitionCalendar";

type Snapshot = {
  dateLabel: string | null;
  timeLabel: string | null;
  venue: string | null;
  city: string | null;
  broadcaster: string | null;
  transmissionUrl: string | null;
  recordingUrl: string | null;
  status: string;
  adminNotes: string | null;
};

type Preview = {
  expectedVersion: number;
  broadcastVersion: string;
  before: Snapshot;
  after: Snapshot;
  affectedEvaluators: Array<{ userId: string; name: string | null; status: string; replay: boolean }>;
  conflicts: Array<{ userId: string; userName: string | null; kinds: string[]; blocking: boolean }>;
  unresolvedConflicts: Array<{ userId: string; userName: string | null; kinds: string[]; blocking: boolean }>;
  replacementCandidates: Array<{ userId: string; name: string | null }>;
  coverageEditorHref: string;
};

const STATUS_OPTIONS = [
  { value: "scheduled", label: "Agendado" },
  { value: "postponed", label: "Adiado" },
  { value: "rescheduled", label: "Remarcado" },
  { value: "cancelled", label: "Cancelado" },
] as const;

function labels(m: EditableMatch) {
  const kick = kickoffLabels(m);
  return {
    dateLabel: kick.date ?? m.dateLabel ?? "",
    timeLabel: kick.time ?? m.timeLabel ?? "",
    venue: m.venue ?? "",
    city: m.city ?? "",
    broadcaster: m.broadcaster ?? "",
    transmissionUrl: m.transmissionUrl ?? "",
    recordingUrl: m.recordingUrl ?? "",
    status: (STATUS_OPTIONS.some((s) => s.value === m.status) ? m.status : "scheduled") as Preview["before"]["status"],
    adminNotes: m.adminNotes ?? "",
    recordingAuthorized: false,
  };
}

type Form = ReturnType<typeof labels> & { adminNotes: string };

export type EditableMatch = Pick<CalendarMatch,
  "id" | "matchNumber" | "homeLabel" | "awayLabel" | "adminNotes" | "editVersion" | "broadcastVersion" |
  "dateLabel" | "timeLabel" | "kickoffAt" | "venue" | "city" | "broadcaster" | "transmissionUrl" | "recordingUrl" | "status"
>;

type Props = {
  match: EditableMatch | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

export function MatchEditDialog({ match, open, onOpenChange, onSaved }: Props) {
  const [form, setForm] = useState<Form | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [step, setStep] = useState<"form" | "review">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !match) return;
    setForm(labels(match));
    setPreview(null);
    setStep("form");
    setError("");
  }, [open, match]);

  if (!match || !form) return null;

  async function runPreview() {
    if (!match || !form || busy) return;
    if (form.recordingUrl.trim() && form.recordingUrl.trim() !== match.recordingUrl && !form.recordingAuthorized) {
      setError("Confirme o uso autorizado da gravação.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post<Preview>(`/captacao/competitions/fixtures/${match.id}/match-edit/preview`, {
        ...form,
        expectedVersion: match.editVersion ?? 0,
        broadcastVersion: match.broadcastVersion,
      });
      setPreview(data);
      setStep("review");
    } catch {
      setError("Não foi possível gerar a prévia. Confira os campos e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmSave() {
    if (!preview || !match || !form || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.patch(`/captacao/competitions/fixtures/${match.id}/match-edit`, {
        ...form,
        expectedVersion: preview.expectedVersion,
        broadcastVersion: preview.broadcastVersion,
        confirm: true,
      });
      onSaved();
      onOpenChange(false);
    } catch {
      setError("Não foi possível salvar. A partida pode ter sido alterada por outra pessoa — recarregue e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  const title = `#${match.matchNumber ?? "—"} · ${match.homeLabel ?? "Mandante"} × ${match.awayLabel ?? "Visitante"}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar partida</DialogTitle>
          <p className="text-sm text-muted-foreground">{title}</p>
        </DialogHeader>
        {step === "form" ? (
          <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm">
            <label className="grid gap-1">
              Data
              <Input type="date" className="text-foreground" value={form.dateLabel} onChange={(e) => setForm({ ...form, dateLabel: e.target.value })} />
            </label>
            <label className="grid gap-1">
              Horário (Brasília)
              <Input type="time" className="text-foreground" value={form.timeLabel} onChange={(e) => setForm({ ...form, timeLabel: e.target.value })} />
            </label>
            <label className="grid gap-1">
              Estádio
              <Input value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
            </label>
            <label className="grid gap-1">
              Cidade
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </label>
            <label className="grid gap-1">
              Emissora
              <Input value={form.broadcaster} onChange={(e) => setForm({ ...form, broadcaster: e.target.value })} />
            </label>
            <label className="grid gap-1">
              URL transmissão ao vivo
              <Input value={form.transmissionUrl} onChange={(e) => setForm({ ...form, transmissionUrl: e.target.value })} />
            </label>
            <label className="grid gap-1">
              URL gravação
              <Input value={form.recordingUrl} onChange={(e) => setForm({ ...form, recordingUrl: e.target.value, recordingAuthorized: false })} />
            </label>
            {form.recordingUrl.trim() && form.recordingUrl.trim() !== match.recordingUrl && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.recordingAuthorized}
                  onChange={e => setForm({ ...form, recordingAuthorized: e.target.checked })} />
                Confirmo a disponibilidade e o uso autorizado da gravação.
              </label>
            )}
            <label className="grid gap-1">
              Status
              <NativeSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1">
              Observações administrativas
              <Input value={form.adminNotes} onChange={(e) => setForm({ ...form, adminNotes: e.target.value })} />
            </label>
          </fieldset>
        ) : preview ? (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium">Antes → Depois</p>
              <p>Data/hora: {preview.before.dateLabel} {preview.before.timeLabel} → {preview.after.dateLabel} {preview.after.timeLabel}</p>
              <p>Local: {preview.before.venue} · {preview.before.city} → {preview.after.venue} · {preview.after.city}</p>
              <p>Emissora: {preview.before.broadcaster} → {preview.after.broadcaster}</p>
              <p>Status: {preview.before.status} → {preview.after.status}</p>
            </div>
            {preview.affectedEvaluators.length ? (
              <div>
                <p className="font-medium">Avaliadores afetados</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {preview.affectedEvaluators.map((e) => (
                    <li key={e.userId}>{e.name ?? e.userId}{e.replay ? " · reprise" : ""} · {e.status}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {preview.conflicts.length ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="font-medium text-amber-100">Conflitos de agenda</p>
                <ul className="mt-1 space-y-1">
                  {preview.conflicts.map((c) => (
                    <li key={c.userId}>
                      {c.userName ?? c.userId}: {c.kinds.join(", ")}{c.blocking ? " · bloqueante" : " · atenção"}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  Você pode salvar a correção oficial mesmo com conflitos. Resolva em{" "}
                  <Link className="text-primary underline" href={preview.coverageEditorHref}>Cobertura</Link>.
                </p>
              </div>
            ) : null}
            {preview.replacementCandidates.length ? (
              <details>
                <summary className="cursor-pointer font-medium">Substitutos disponíveis ({preview.replacementCandidates.length})</summary>
                <p className="mt-1 text-muted-foreground">
                  {preview.replacementCandidates.map((c) => c.name ?? c.userId).join(", ")}
                </p>
              </details>
            ) : null}
          </div>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          {step === "review" ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => setStep("form")}>Voltar</Button>
          ) : null}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>Cancelar</Button>
          {step === "form" ? (
            <Button type="button" disabled={busy} onClick={() => void runPreview()}>Conferir alterações</Button>
          ) : (
            <Button type="button" disabled={busy} onClick={() => void confirmSave()}>Confirmar partida oficial</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

type Props = {
  fixtureId: string;
  version: number;
  currentHome?: number | null;
  currentAway?: number | null;
  clubId: string;
  reportUrl: string | null;
  roster: Array<{ clubId: string; role: string; shirtNumber: number | null; athlete: { id: string; name: string } }>;
  reload: () => Promise<void>;
};

export function FpfReportReview({ fixtureId, clubId, reportUrl, roster, reload, version, currentHome, currentAway }: Props) {
  const [url, setUrl] = useState(reportUrl ?? "");
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [player, setPlayer] = useState("");
  const [registration, setRegistration] = useState("");
  const [shirt, setShirt] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function confirm(kind: "score" | "player") {
    const slot = roster.find(p => p.athlete.id === player);
    const differences = [
      reportUrl && reportUrl !== url.trim() && "O endereço da súmula mudou.",
      kind === "score" && currentHome != null && (currentHome !== Number(home) || currentAway !== Number(away)) &&
        `Placar atual ${currentHome} × ${currentAway}. Súmula ${home} × ${away}.`,
      kind === "player" && slot && (slot.shirtNumber !== Number(shirt) || slot.role !== role) &&
        "A camisa ou a participação diverge da escalação.",
    ].filter(Boolean);
    if (differences.length && !window.confirm(differences.join("\n") + "\nConfirmar os dados da súmula?")) return;
    setBusy(true);
    try {
      const fields = kind === "score" ? { homeScore: Number(home), awayScore: Number(away) } : {
        player: { athleteId: player, clubId, registrationId: registration.trim(), shirtNumber: Number(shirt), role },
      };
      await api.post(`/captacao/competitions/fixtures/${fixtureId}/fpf-review`, {
        ...fields, reportUrl: url.trim(), confirm: true, reviewedVersion: version, resolveConflict: differences.length > 0,
      });
      setMessage("Conferência registrada.");
      setPlayer("");
      setRegistration("");
      await reload();
    } catch {
      setMessage("Não foi possível confirmar. Confira a súmula, o início do jogo e possíveis conflitos de registro.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded border border-border p-3 text-sm">
      <summary className="cursor-pointer">Conferência manual da súmula pela coordenação</summary>
      <div className="mt-3 space-y-3">
        <label>Link da súmula individual da FPF<Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <div className="grid items-end gap-2 sm:grid-cols-3">
          <label>Gols do mandante<Input type="number" min={0} value={home} onChange={(e) => setHome(e.target.value)} /></label>
          <label>Gols do visitante<Input type="number" min={0} value={away} onChange={(e) => setAway(e.target.value)} /></label>
          <Button disabled={busy || !url.trim() || !home || !away} onClick={() => void confirm("score")}>Confirmar placar final</Button>
        </div>
        <label>Atleta da equipe selecionada
          <NativeSelect value={player} onChange={(e) => {
            const id = e.target.value;
            const slot = roster.find((p) => p.athlete.id === id);
            setPlayer(id);
            setRegistration("");
            setShirt(String(slot?.shirtNumber ?? ""));
            setRole(slot?.role ?? "");
          }}>
            <option value="">Selecione o atleta da súmula</option>
            {roster.filter((p) => p.clubId === clubId).map((p) =>
              <option key={p.athlete.id} value={p.athlete.id}>{p.shirtNumber} · {p.athlete.name}</option>)}
          </NativeSelect>
        </label>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>Registro oficial<Input value={registration} onChange={(e) => setRegistration(e.target.value)} /></label>
          <label>Camisa<Input type="number" min={1} value={shirt} onChange={(e) => setShirt(e.target.value)} /></label>
          <label>Participação<NativeSelect value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Selecione</option><option value="starter">Titular</option><option value="substitute">Reserva</option>
          </NativeSelect></label>
        </div>
        <Button disabled={busy || !url.trim() || !player || !registration.trim() || !shirt || !role}
          onClick={() => void confirm("player")}>Confirmar vínculo com o registro oficial</Button>
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  );
}

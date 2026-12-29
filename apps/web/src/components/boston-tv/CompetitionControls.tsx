"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const modes: Record<string, string> = {
  today: "Jogos do dia",
  competition: "Central da competição",
  scouting: "Sala de captação · privada",
  executive: "Inteligência executiva · privada",
};

type Competition = { id: string; name: string; season: string };
type Device = { id: string; name: string; authorized: boolean };

export function useTvCompetitions(tenantId?: string) {
  const [options, setOptions] = useState<Competition[]>([]);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!tenantId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setOptions([]);
    setError(false);
    void api.get<Competition[]>("/boston-tv/competitions?tenantId=" + encodeURIComponent(tenantId), { signal })
      .then(({ data }) => { if (!signal.aborted) setOptions(data); })
      .catch(() => { if (!signal.aborted) setError(true); });
    return () => controller.abort();
  }, [tenantId, attempt]);
  return { options, error, retry: () => retry(n => n + 1) };
}

export function CompetitionSettings({ value, change, duration, setDuration, list }: {
  value: string; change: (value: string) => void; duration: string;
  setDuration: (v: string) => void; list: ReturnType<typeof useTvCompetitions>;
}) {
  const [competition = "", mode = "today", rotation = "12"] = value.split("|");
  const update = (id: string, next: string, seconds: string) => change([id, next, seconds].join("|"));
  return (
    <div className="basis-full space-y-3 rounded-xl border border-border p-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Competição
          <NativeSelect value={competition} onChange={e => update(e.target.value, mode, rotation)}>
            <option value="">Selecione a competição</option>
            {list.options.map(c => <option key={c.id} value={c.id}>{c.name} · {c.season}</option>)}
          </NativeSelect>
        </label>
        <label>Apresentação
          <NativeSelect value={mode} onChange={e => update(competition, e.target.value, rotation)}>
            {Object.entries(modes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </NativeSelect>
        </label>
        <label>Duração na playlist (s)<Input type="number" min={5} max={86400} value={duration} onChange={e => setDuration(e.target.value)} /></label>
        <label>Rotação por página (s)<Input type="number" min={5} max={300} value={rotation} onChange={e => update(competition, mode, e.target.value)} /></label>
      </div>
      {list.error && <Button variant="outline" onClick={list.retry}>Falha ao consultar competições. Tentar novamente</Button>}
      <p className="text-muted-foreground">Use tela horizontal 16:9 e o player Web do BCG TV. Fontes NDI exclusivas exigem uma playlist separada.</p>
      {(mode === "scouting" || mode === "executive") &&
        <p>Após salvar, abra a tela em BCG TV e autorize o código em Dispositivos privados. Alterar a competição, o modo ou a rotação cancela as autorizações.</p>}
    </div>
  );
}

export function CompetitionItem({ value, itemId, options }: { value: string; itemId: string; options: Competition[] }) {
  const [id, mode, seconds] = value.split("|");
  const [devices, setDevices] = useState<Device[]>([]);
  const [screen, setScreen] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = "/boston-tv/competition-items/" + itemId + "/devices";
  const selected = devices.find(d => d.id === screen);
  const code = input.replace(/[\s-]/g, "");
  async function refresh() {
    setError("");
    try { setDevices((await api.get<Device[]>(base)).data); }
    catch { setError("Falha ao consultar dispositivos. Confira as permissões de TV e captação."); }
  }
  async function save(revoke: boolean) {
    setBusy(true);
    setError("");
    try {
      await api.post(base + "/" + screen, { code: revoke ? null : code });
      setInput("");
      await refresh();
    } catch { setError("Falha ao atualizar. Confira o código e tente novamente."); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-2 whitespace-normal">
      <strong>{options.find(c => c.id === id)?.name ?? "Competição"}</strong>
      <p>{modes[mode]} · {seconds}s por página</p>
      {(mode === "scouting" || mode === "executive") && (
        <details onToggle={e => { if (e.currentTarget.open) void refresh(); }}>
          <summary className="min-h-11 cursor-pointer text-primary">Dispositivos privados</summary>
          <fieldset disabled={busy} className="space-y-2">
            <NativeSelect aria-label="Tela BCG TV" value={screen} onChange={e => { setScreen(e.target.value); setInput(""); }}>
              <option value="">Selecionar tela</option>
              {devices.map(d => <option key={d.id} value={d.id}>{d.name}{d.authorized ? " · autorizado" : ""}</option>)}
            </NativeSelect>
            <Input placeholder="24 caracteres exibidos na TV" autoComplete="off" value={input} onChange={e => setInput(e.target.value)} />
            <Button disabled={!selected || !/^[0-9a-f]{24}$/i.test(code)} onClick={() => void save(false)}>
              {selected?.authorized ? "Substituir dispositivo" : "Autorizar dispositivo"}
            </Button>
            {selected?.authorized && <Button variant="outline" onClick={() => void save(true)}>Revogar acesso</Button>}
            {error && <p role="alert">{error} <button onClick={() => void refresh()}>Atualizar</button></p>}
          </fieldset>
        </details>
      )}
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { recordingLabel, type BroadcastInfo } from "@/lib/match-transmission";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Video = { id: string; title: string; analysisSession: { title: string } };
type Game = BroadcastInfo & { id: string; broadcastVersion: string };

async function upload(path: string, file: File, version: string, expiresAt: string | null, signal: AbortSignal, progress: (n: number) => void) {
  if (file.size > 10 * 1024 ** 3 || !file.name.toLowerCase().endsWith(".mp4"))
    throw new Error("Envie um MP4 de até 10 GiB.");
  const {
    data: { ticket, partBytes },
  } = await api.post<{ ticket: string; partBytes: number }>(path, {
    action: "start",
    size: file.size,
    broadcastVersion: version,
    expiresAt,
    authorized: true,
  });
  try {
    const tags: string[] = [];
    for (let offset = 0; offset < file.size; offset += partBytes) {
      const form = new FormData();
      form.append("ticket", ticket);
      form.append("file", file.slice(offset, offset + partBytes), "part.mp4");
      const part = tags.length + 1;
      const response = await fetch("/api" + path + "/" + part, {
        method: "POST",
        credentials: "include",
        body: form,
        signal,
      });
      if (!response.ok) throw new Error("Falha ao enviar a parte " + part + ". Confira o MP4 e tente novamente.");
      tags.push((await response.json()).tag);
      progress(Math.min(99, Math.floor((100 * (offset + partBytes)) / file.size)));
    }
    signal.throwIfAborted();
    await api.post(path, { action: "finish", ticket, tags });
  } catch (error) {
    await api.post(path, { action: "cancel", ticket }).catch(() => undefined);
    throw error;
  }
}

function brasilia(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Date(Date.parse(value) - 3 * 3600000).toISOString().slice(0, 16);
}

export function RecordingManager({ game, refresh }: { game: Game; refresh: () => void }) {
  const [state, setState] = useState<string>(game.recordingState ?? "waiting");
  const [url, setUrl] = useState(game.recordingUrl ?? "");
  const [live, setLive] = useState(!!game.live);
  const [until, setUntil] = useState(game.recordingUnavailable ? "" : brasilia(game.expiresAt));
  const [authorized, setAuthorized] = useState(false);
  const [videos, setVideos] = useState<Video[]>([]);
  const [video, setVideo] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const path = "/captacao/competitions/fixtures/" + game.id;
  const external = state === "available" || state === "limited";
  const binding = state === "analysis" || state === "upload" || state === "internal";
  async function save() {
    setBusy(true);
    setMessage("");
    const expiresAt = (external || binding) && until ? until + ":00-03:00" : null;
    try {
      if (state === "upload" && file) {
        controller.current = new AbortController();
        setProgress(0);
        await upload(path + "/archive", file, game.broadcastVersion, expiresAt, controller.current.signal, setProgress);
      } else {
        await api.post(path + "/transmission", {
          broadcastVersion: game.broadcastVersion,
          live,
          recordingState: state === "analysis" ? "internal" : state,
          recordingUrl: external ? url.trim() : undefined,
          analysisVideoId: state === "analysis" ? video : undefined,
          expiresAt,
          authorized,
        });
      }
      setMessage("Disponibilidade atualizada.");
      refresh();
    } catch (error) {
      setMessage(
        controller.current?.signal.aborted
          ? "Envio cancelado."
          : error instanceof Error
            ? error.message
            : "Falha ao salvar.",
      );
    } finally {
      controller.current = null;
      setBusy(false);
    }
  }
  return (
    <details className="rounded-lg border border-border p-3 text-sm">
      <summary className="min-h-11 cursor-pointer font-medium">Biblioteca · {recordingLabel(game)}</summary>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {state !== "upload" && (
          <label className="block">
            Transmissão
            <NativeSelect value={live ? "live" : "scheduled"} onChange={(e) => setLive(e.target.value === "live")}>
              <option value="scheduled">Transmissão prevista</option>
              <option value="live">Ao vivo</option>
            </NativeSelect>
          </label>
        )}
        <label className="block">
          Disponibilidade da gravação
          <NativeSelect
            value={state}
            onChange={(e) => {
              const choice = e.target.value;
              setState(choice);
              setAuthorized(false);
              setMessage("");
              setVideo("");
              setFile(undefined);
              if (choice === "analysis")
                void api
                  .get<Video[]>(path + "/private-videos")
                  .then(({ data }) => {
                    setVideos(data);
                    if (!data.length) setMessage("Nenhum vídeo privado elegível neste clube.");
                  })
                  .catch(() =>
                    setMessage("É necessário acesso à Análise de Desempenho para selecionar vídeos privados."),
                  );
            }}
          >
            <option value="waiting">Aguardando gravação</option>
            <option value="unavailable">Gravação indisponível</option>
            <option value="available">Reprise disponível</option>
            <option value="limited">Disponibilidade limitada</option>
            {(game.archiveAvailable || game.uploadedArchive) && <option value="internal">Arquivo interno autorizado</option>}
            <option value="analysis">Vincular vídeo privado de análise</option>
            <option value="upload">Enviar partida em MP4</option>
          </NativeSelect>
        </label>
        {external && (
          <label className="block">
            YouTube oficial ou gravação externa autorizada
            <Input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setAuthorized(false);
              }}
              placeholder="https://"
            />
          </label>
        )}
        {state === "analysis" && (
          <NativeSelect
            aria-label="Vídeo privado"
            value={video}
            onChange={(e) => {
              setVideo(e.target.value);
              setAuthorized(false);
            }}
          >
            <option value="">Selecione o vídeo</option>
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.analysisSession.title} · {v.title}
              </option>
            ))}
          </NativeSelect>
        )}
        {state === "upload" && (
          <label className="block">
            MP4 autorizado · até 10 GiB
            <Input
              type="file"
              accept="video/mp4,.mp4"
              onChange={(e) => {
                setFile(e.target.files?.[0]);
                setAuthorized(false);
              }}
            />
          </label>
        )}
        {(external || binding) && (
          <label className="block">
            Expiração em Brasília (opcional)
            <Input
              type="datetime-local"
              className="text-foreground"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </label>
        )}
        {(binding || external) && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} />
            Confirmo a disponibilidade e a autorização para os avaliadores desta competição.
          </label>
        )}
        <Button
          type="button"
          disabled={
            busy ||
            ((binding || external) && !authorized) ||
            (external && !url.trim()) ||
            (state === "analysis" && !video) ||
            (state === "upload" && !file)
          }
          onClick={() => void save()}
        >
          {state === "upload" ? "Enviar gravação" : "Salvar disponibilidade"}
        </Button>
      </fieldset>
      {busy && state === "upload" && (
        <div className="flex items-center gap-2">
          <progress value={progress} max={100} />
          {progress}%
          <Button type="button" variant="outline" onClick={() => controller.current?.abort()}>
            Cancelar
          </Button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}

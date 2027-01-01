"use client";

import { type ReactNode, useCallback, useRef, useState } from "react";
import { Expand, ExternalLink, PictureInPicture2, Radio, Shrink } from "lucide-react";
import { api } from "@/lib/api";
import { classifyMatchTransmission, youtubeEmbedSrc, type BroadcastInfo } from "@/lib/match-transmission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { cn } from "@/lib/utils";

type GameBroadcast = BroadcastInfo & {
  id: string;
  status: string;
  broadcastVersion: string;
  canCoordinate?: boolean;
};

export function MatchBroadcastPanel({
  game,
  expanded,
  onToggleExpand,
  quickObservation,
  onTransmissionSaved,
}: {
  game: GameBroadcast;
  expanded?: boolean;
  onToggleExpand?: () => void;
  quickObservation?: ReactNode;
  onTransmissionSaved?: () => void;
}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [edit, setEdit] = useState<{ url: string; recording: string; unavailable: boolean; broadcaster: string; version: string } | null>(null);
  const fields = edit ?? { unavailable: !!game.recordingUnavailable, recording: game.recordingUrl ?? "", url: game.transmissionUrl ?? "", broadcaster: game.broadcaster ?? "", version: game.broadcastVersion };
  const stale = fields.version !== game.broadcastVersion;
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ open: false, title: "", message: "" });

  const view = classifyMatchTransmission(game);
  const embedSrc = view.embedYoutubeId ? youtubeEmbedSrc(view.embedYoutubeId) : null;
  const playerKey = `${game.id}:${view.embedYoutubeId ?? "none"}`;

  const enterFullscreen = useCallback(() => {
    const el = shellRef.current;
    if (!el) return;
    void (el.requestFullscreen?.() ?? document.documentElement.requestFullscreen?.()).catch(() => undefined);
  }, []);

  const tryPip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) {
      setFeedback({ open: true, title: "Picture-in-Picture", message: "Disponível apenas para vídeo HTML5 embutido. No YouTube, use tela cheia ou abra no canal oficial." });
      return;
    }
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      setFeedback({ open: true, title: "Picture-in-Picture", message: "Não foi possível ativar PiP neste dispositivo." });
    }
  }, []);


  return (
    <section className={cn("space-y-2", expanded ? "lg:col-span-1" : "")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Radio className="size-4 text-primary" aria-hidden />
          {view.label}
        </p>
        <p className="text-xs text-muted-foreground">{view.detail}</p>
      </div>

      <div
        ref={shellRef}
        className={cn(
          "relative overflow-hidden rounded-xl border border-border bg-black",
          expanded ? "aspect-video max-h-[70vh] lg:max-h-none" : "aspect-video max-h-[42vh] landscape:max-h-[55vh] sm:max-h-[50vh]",
          "sticky top-[4.5rem] z-10 lg:static lg:top-auto",
        )}
      >
        {embedSrc ? (
          <iframe
            key={playerKey}
            title="Transmissão autorizada"
            src={embedSrc}
            className="absolute inset-0 size-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground">
            <p>{view.label}</p>
            {game.broadcaster ? <p className="text-foreground">{game.broadcaster}</p> : null}
            {view.officialChannelUrl && !view.externalUrl ? (
              <Button type="button" variant="secondary" className="min-h-11" asChild>
                <a href={view.officialChannelUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-2 size-4" /> Abrir canal oficial
                </a>
              </Button>
            ) : null}
            {view.externalUrl && !embedSrc ? (
              <Button type="button" className="min-h-11" asChild>
                <a href={view.externalUrl} target="_blank" rel="noreferrer">
                  Assistir fora do CUP360
                </a>
              </Button>
            ) : null}
          </div>
        )}
        <video ref={videoRef} className="hidden" playsInline muted />
      </div>

      <div className="flex flex-wrap gap-2">
        {embedSrc ? (
          <>
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={enterFullscreen}>
              {expanded ? <Shrink className="mr-1 size-4" /> : <Expand className="mr-1 size-4" />}
              Tela cheia
            </Button>
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void tryPip()}>
              <PictureInPicture2 className="mr-1 size-4" /> PiP
            </Button>
          </>
        ) : null}
        {view.externalUrl && embedSrc ? (
          <Button type="button" variant="outline" size="sm" className="min-h-11" asChild>
            <a href={view.externalUrl} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-1 size-4" /> Assistir fora do CUP360
            </a>
          </Button>
        ) : null}
        {onToggleExpand ? (
          <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onToggleExpand}>
            {expanded ? "Reduzir vídeo" : "Ampliar vídeo"}
          </Button>
        ) : null}
      </div>

      {quickObservation}

      {game.canCoordinate ? (
        <details className="rounded-lg border border-border p-3 text-sm">
          <summary className="min-h-11 cursor-pointer font-medium">Links autorizados da partida</summary>
          <div className="mt-2 space-y-2">
            <Input value={fields.broadcaster} disabled={saving} onChange={(e) => setEdit({ ...fields, broadcaster: e.target.value })} placeholder="Emissora (texto)" className="h-11 text-foreground" />
            <label>Transmissão ao vivo<Input type="url" value={fields.url} disabled={saving} onChange={(e) => setEdit({ ...fields, url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" className="h-11 text-foreground" />
            </label>
            {game.competition?.sourceKey === "fpf:copinha-sil:2027" && (
              <div>
                <label className="block">Gravação autorizada
                  <Input type="url" value={fields.recording} disabled={saving} className="h-11 text-foreground"
                    placeholder="Link individual verificado" onChange={e => setEdit({ ...fields, recording: e.target.value, unavailable: false })} />
                </label>
                <Button type="button" variant="ghost" disabled={saving || fields.unavailable}
                  onClick={() => setEdit({ ...fields, recording: "", unavailable: true })}>
                  {fields.unavailable ? "Gravação indisponível" : "Marcar gravação indisponível"}
                </Button>
              </div>
            )}
            {stale && <p role="alert">A transmissão mudou. <Button type="button" variant="outline" onClick={() => setEdit(null)}>Usar dados atualizados</Button></p>}
            <Button
              type="button"
              className="min-h-11"
              disabled={saving || stale || !edit}
              onClick={() => {
                setSaving(true);
                void api
                  .post(`/captacao/competitions/fixtures/${game.id}/transmission`, {
                    broadcastVersion: fields.version,
                    broadcaster: fields.broadcaster.trim() || undefined,
                    recordingUrl: fields.unavailable && !game.recordingUnavailable ? ""
                      : fields.recording.trim() === (game.recordingUrl ?? "") ? undefined : fields.recording.trim(),
                    transmissionUrl: fields.url.trim() === (game.transmissionUrl ?? "") ? undefined : fields.url.trim(),
                  })
                  .then(() => {
                    setEdit(null);
                    setFeedback({ open: true, title: "Transmissão", message: "Dados de reprodução atualizados." });
                    onTransmissionSaved?.();
                  })
                  .catch((reason: Error) => {
                    setFeedback({ open: true, title: "Não foi possível salvar", message: reason.message });
                    onTransmissionSaved?.();
                  })
                  .finally(() => setSaving(false));
              }}
            >
              Salvar alterações
            </Button>
          </div>
        </details>
      ) : null}

      <FeedbackModal open={feedback.open} onOpenChange={(open) => setFeedback((c) => ({ ...c, open }))} title={feedback.title} message={feedback.message} />
    </section>
  );
}

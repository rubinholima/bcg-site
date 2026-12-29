"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Expand, ExternalLink, PictureInPicture2, Radio, Shrink } from "lucide-react";
import { api } from "@/lib/api";
import { classifyMatchTransmission, youtubeEmbedSrc, type TransmissionView } from "@/lib/match-transmission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeedbackModal } from "@/components/ui/feedback-modal";
import { cn } from "@/lib/utils";

type GameBroadcast = {
  id: string;
  status: string;
  dateLabel: string | null;
  timeLabel: string | null;
  kickoffAt?: string | null;
  broadcaster?: string;
  transmissionUrl: string | null;
  correction?: string | null;
  liveExternalFeed: boolean;
  canCoordinate?: boolean;
  sourceUrl?: string | null;
};

type QuickNoteProps = {
  fixtureId: string;
  athleteId: string;
  athleteLabel: string;
  disabled?: boolean;
  onPosted: () => Promise<void>;
};

function MatchQuickObservation({ fixtureId, athleteId, athleteLabel, disabled, onPosted }: QuickNoteProps) {
  const [minute, setMinute] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-2 sm:flex-row sm:items-end"
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled || busy || !text.trim()) return;
        const m = Number(minute);
        if (!Number.isInteger(m) || m < 0 || m > 150) return;
        setBusy(true);
        setFailed(false);
        try {
          await api.post(`/captacao/competitions/fixtures/${fixtureId}/observations`, { athleteId, minute: m, text: text.trim() });
          setText("");
          await onPosted();
        } catch {
          setFailed(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="w-full text-xs text-muted-foreground sm:w-auto sm:flex-1">
        Observação rápida · {athleteLabel} · <span className="text-foreground">minuto do jogo</span> (não é o tempo do vídeo)
      </p>
      <Input type="number" min={0} max={150} value={minute} onChange={(e) => setMinute(e.target.value)} placeholder="Min." className="h-11 w-20 text-foreground" aria-label="Minuto oficial do jogo" />
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Anotação sem sair do vídeo" className="h-11 min-w-0 flex-1 text-foreground" />
      <Button type="submit" className="min-h-11 shrink-0" disabled={disabled || busy || !text.trim()}>Registrar</Button>
      {failed ? <p className="text-xs text-amber-200 sm:basis-full">Falha ao registrar. Tente de novo.</p> : null}
    </form>
  );
}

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
  quickObservation?: { athleteId: string; label: string; onPosted: () => Promise<void> } | null;
  onTransmissionSaved?: () => void;
}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [editUrl, setEditUrl] = useState(game.transmissionUrl ?? "");
  const [editBroadcaster, setEditBroadcaster] = useState(game.broadcaster ?? "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ open: false, title: "", message: "" });

  const view: TransmissionView = useMemo(
    () =>
      classifyMatchTransmission({
        transmissionUrl: game.transmissionUrl,
        broadcaster: game.broadcaster,
        correction: game.correction ?? null,
        status: game.status,
        kickoffAt: game.kickoffAt ?? null,
        dateLabel: game.dateLabel,
        timeLabel: game.timeLabel,
        liveExternalFeed: game.liveExternalFeed,
      }),
    [game],
  );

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

  useEffect(() => {
    setEditUrl(game.transmissionUrl ?? "");
    setEditBroadcaster(game.broadcaster ?? "");
  }, [game.transmissionUrl, game.broadcaster]);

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
            {view.officialChannelUrl ? (
              <Button type="button" variant="secondary" className="min-h-11" asChild>
                <a href={view.officialChannelUrl} target="_blank" rel="noreferrer noreferrer">
                  <ExternalLink className="mr-2 size-4" /> Abrir canal oficial
                </a>
              </Button>
            ) : null}
            {view.externalUrl && !embedSrc ? (
              <Button type="button" className="min-h-11" asChild>
                <a href={view.externalUrl} target="_blank" rel="noreferrer noreferrer">
                  Assistir fora do CUP360
                </a>
              </Button>
            ) : null}
            {game.sourceUrl ? (
              <Link className="text-xs underline" href={game.sourceUrl} target="_blank" rel="noreferrer">
                Fonte da partida
              </Link>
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
        {view.externalUrl ? (
          <Button type="button" variant="outline" size="sm" className="min-h-11" asChild>
            <a href={view.externalUrl} target="_blank" rel="noreferrer noreferrer">
              <ExternalLink className="mr-1 size-4" /> Link oficial
            </a>
          </Button>
        ) : null}
        {onToggleExpand ? (
          <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={onToggleExpand}>
            {expanded ? "Reduzir vídeo" : "Ampliar vídeo"}
          </Button>
        ) : null}
      </div>

      {quickObservation ? (
        <MatchQuickObservation
          fixtureId={game.id}
          athleteId={quickObservation.athleteId}
          athleteLabel={quickObservation.label}
          onPosted={quickObservation.onPosted}
        />
      ) : null}

      {game.canCoordinate ? (
        <details className="rounded-lg border border-border p-3 text-sm">
          <summary className="min-h-11 cursor-pointer font-medium">Link individual da transmissão</summary>
          <div className="mt-2 space-y-2">
            <Input value={editBroadcaster} onChange={(e) => setEditBroadcaster(e.target.value)} placeholder="Emissora (texto)" className="h-11 text-foreground" />
            <Input type="url" value={editUrl} onChange={(e) => setEditUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" className="h-11 text-foreground" />
            <Button
              type="button"
              className="min-h-11"
              disabled={saving}
              onClick={() => {
                setSaving(true);
                void api
                  .post(`/captacao/competitions/fixtures/${game.id}/transmission`, {
                    broadcaster: editBroadcaster || undefined,
                    transmissionUrl: editUrl,
                  })
                  .then(() => {
                    setFeedback({ open: true, title: "Transmissão", message: "Link registrado para este jogo." });
                    onTransmissionSaved?.();
                  })
                  .catch((reason: Error) => setFeedback({ open: true, title: "Não foi possível salvar", message: reason.message }))
                  .finally(() => setSaving(false));
              }}
            >
              Salvar link verificado
            </Button>
          </div>
        </details>
      ) : null}

      <FeedbackModal open={feedback.open} onOpenChange={(open) => setFeedback((c) => ({ ...c, open }))} title={feedback.title} message={feedback.message} />
    </section>
  );
}
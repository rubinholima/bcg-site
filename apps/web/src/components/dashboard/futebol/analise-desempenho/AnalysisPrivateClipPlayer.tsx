"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import type { AnalysisClipPlayback } from "@/lib/performance-analysis-types";
import { createYoutubePlayer, extractYoutubeVideoId } from "@/lib/youtube-iframe-player";

type Props = {
  clipId: string;
  compact?: boolean;
  autoPlay?: boolean;
};

export function AnalysisPrivateClipPlayer({ clipId, compact, autoPlay }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const youtubeRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<AnalysisClipPlayback | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api.get<AnalysisClipPlayback>(`/performance-analysis/clips/${clipId}/playback`)
      .then(({ data }) => {
        if (!cancelled) setPayload(data);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Não foi possível carregar o clipe.");
        setPayload(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [clipId]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !payload?.clip || loading) return;
    const onMeta = () => {
      el.currentTime = payload.clip.startMs / 1000;
      if (autoPlay) void el.play().catch(() => undefined);
    };
    const onTime = () => {
      const start = payload.clip.startMs / 1000;
      const end = payload.clip.endMs / 1000;
      if (el.currentTime < start) el.currentTime = start;
      if (el.currentTime >= end) {
        el.pause();
        if (el.currentTime > end) el.currentTime = end;
      }
    };
    if (el.readyState >= 1) onMeta();
    else el.addEventListener("loadedmetadata", onMeta);
    el.addEventListener("timeupdate", onTime);
    return () => {
      el.removeEventListener("loadedmetadata", onMeta);
      el.removeEventListener("timeupdate", onTime);
    };
  }, [payload, autoPlay, loading]);

  const youtubeId = extractYoutubeVideoId(payload?.videoSource.externalUrl);
  useEffect(() => {
    const host = youtubeRef.current;
    if (!host || !payload || !youtubeId || loading) return;
    const { startMs, endMs } = payload.clip;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void createYoutubePlayer(host, youtubeId).then((player) => {
      if (cancelled) {
        player.destroy();
        return;
      }
      player.loadSegment(startMs, endMs, Boolean(autoPlay));
      const timer = window.setInterval(() => {
        const ms = player.getCurrentTimeMs();
        if (ms == null || player.getPlayerState() !== "playing") return;
        if (ms < startMs) player.loadSegment(startMs, endMs, true);
        if (ms >= endMs) player.pause();
      }, 100);
      cleanup = () => {
        window.clearInterval(timer);
        player.destroy();
      };
    }).catch(() => {
      if (!cancelled) setError("Não foi possível carregar o clipe do YouTube.");
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [autoPlay, loading, payload, youtubeId]);



  if (loading) {
    return (
      <div className={compact ? "flex items-center gap-2 py-2 text-sm text-muted-foreground" : "py-8"}>
        <Loader2 className="h-5 w-5 animate-spin" />
        {!compact ? <span className="text-sm text-muted-foreground">Carregando vídeo…</span> : null}
      </div>
    );
  }

  if (error || !payload) {
    return <p className="text-sm text-destructive">{error ?? "Clip indisponível."}</p>;
  }

  const vs = payload.videoSource;
  const streamPath = vs.streamUrl ? `/api${vs.streamUrl}` : null;

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">{payload.clip.title}</p>
      {youtubeId ? (
        <div ref={youtubeRef} className="aspect-video w-full max-w-2xl overflow-hidden rounded-md border border-border bg-black" />
      ) : streamPath ? (
        <video
          ref={videoRef}
          src={streamPath}
          controls
          playsInline
          className="aspect-video w-full max-w-2xl rounded-md border border-border bg-black"
        />
      ) : vs.externalUrl ? (
        <a
          href={vs.externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-violet-300 underline"
        >
          Abrir fonte externa
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">Fonte de vídeo não disponível para reprodução inline.</p>
      )}
      {payload.clip.notes ? (
        <p className="text-xs text-muted-foreground whitespace-pre-wrap">{payload.clip.notes}</p>
      ) : null}
    </div>
  );
}

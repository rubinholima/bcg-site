"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isWithinContentWindow } from "@/lib/boston-tv-schedule";
import { BostonTvLiveLanRedirect } from "@/components/boston-tv/BostonTvLiveLanRedirect";
import { HlsStreamPlayer } from "@/components/boston-tv/HlsStreamPlayer";
import { getVmixLiveLanPageUrl } from "@/lib/vmix-stream-url";
import { YoutubeTvPlayer } from "@/components/boston-tv/YoutubeTvPlayer";
import { getPublicImageUrl } from "@/lib/media-url";
import {
  extrapolateHallPosition,
  type HallSyncSnapshot,
} from "@/lib/boston-tv-hall-sync";
import {
  advancePlaylistIndex,
  itemPlaybackSlotMs,
  playbackAdvancesOnMediaEnd,
  playbackLoopsMedia,
} from "@/lib/boston-tv-playback";
import {
  bostonTvMediaObjectClass,
  normalizeBostonTvDisplayOrientation,
} from "@/lib/boston-tv-display-orientation";
import { CompetitionDisplay } from "./CompetitionDisplay";
import { BostonTvPlayerShell } from "@/components/boston-tv/BostonTvPlayerShell";

export type BostonTvPlayerItem = {
  id: string;
  contentType: string;
  url: string;
  durationSeconds: number | null;
  playbackMode?: string | null;
  repeatCount?: number | null;
  repeatDurationSeconds?: number | null;
  sortOrder: number;
  channelName?: string;
};

export type BostonTvHallSync = {
  serverNow: string;
  paused: boolean;
  playlistVersion: number;
  itemIndex: number;
  offsetMs: number;
  itemDurationMs: number;
  loopDurationMs: number;
  loopIndex?: number;
};

export type BostonTvPlayerPayload = {
  screenName: string;
  tenantName: string;
  scheduleTimezone: string;
  weeklySchedule: unknown;
  playlistName: string | null;
  displayMode?: string;
  /** landscape = horizontal | portrait = vertical (TV em pé) */
  displayOrientation?: string;
  repeatContinuously?: boolean;
  items: BostonTvPlayerItem[];
  hallSync?: BostonTvHallSync;
};

function extractYoutubeId(url: string): string | null {
  const u = url.trim();
  const v = /[?&]v=([^&]+)/.exec(u);
  if (v?.[1]) return v[1];
  const be = /youtu\.be\/([^?]+)/.exec(u);
  if (be?.[1]) return be[1];
  const emb = /youtube\.com\/embed\/([^?]+)/.exec(u);
  if (emb?.[1]) return emb[1];
  const shorts = /youtube\.com\/shorts\/([^?]+)/.exec(u);
  if (shorts?.[1]) return shorts[1];
  return null;
}

function SyncedVideo({
  src,
  itemKey,
  startSeconds,
  paused,
  onEndedLocal,
  synced,
  loop = false,
  mediaClassName = "h-full w-full object-contain",
}: {
  src: string;
  itemKey: string;
  startSeconds: number;
  paused: boolean;
  onEndedLocal: () => void;
  synced: boolean;
  loop?: boolean;
  mediaClassName?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      if (startSeconds > 0.5 && Number.isFinite(el.duration)) {
        const target = Math.min(startSeconds, Math.max(0, el.duration - 0.5));
        if (Math.abs(el.currentTime - target) > 0.75) {
          el.currentTime = target;
        }
      }
    };
    el.addEventListener("loadedmetadata", apply);
    if (el.readyState >= 1) apply();
    return () => el.removeEventListener("loadedmetadata", apply);
  }, [itemKey, startSeconds]);

  useEffect(() => {
    if (!synced) return;
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      if (!Number.isFinite(el.duration)) return;
      const target = Math.min(startSeconds, Math.max(0, el.duration - 0.5));
      if (Math.abs(el.currentTime - target) > 0.75) {
        el.currentTime = target;
      }
    };
    const id = window.setInterval(apply, 2000);
    return () => window.clearInterval(id);
  }, [synced, startSeconds, itemKey]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (paused) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  }, [paused, itemKey]);

  return (
    <video
      ref={ref}
      key={itemKey}
      src={src}
      className={mediaClassName}
      autoPlay
      muted
      playsInline
      loop={loop}
      onEnded={synced || loop ? undefined : onEndedLocal}
    />
  );
}

export function BostonTvPlayerView({ token }: { token: string }) {
  const [payload, setPayload] = useState<BostonTvPlayerPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [videoPlays, setVideoPlays] = useState(0);
  const advancing = useRef(false);
  const [tick, setTick] = useState(0);
  const [hallNowMs, setHallNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/boston-tv/play/${encodeURIComponent(token)}?client=web`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || "Erro ao carregar Boston TV");
      }
      const data = (await res.json()) as BostonTvPlayerPayload;
      setPayload(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro");
    }
  }, [token]);

  const synced = Boolean(payload?.hallSync && (payload?.items.length ?? 0) > 0);

  useEffect(() => {
    void load();
    const ms = synced ? 5_000 : 60_000;
    const i = window.setInterval(() => void load(), ms);
    return () => window.clearInterval(i);
  }, [load, synced]);

  useEffect(() => {
    if (!synced) return;
    const t = window.setInterval(() => setHallNowMs(Date.now()), 400);
    return () => window.clearInterval(t);
  }, [synced]);

  useEffect(() => {
    const ping = () => {
      void fetch(`/api/public/boston-tv/play/${encodeURIComponent(token)}/ping`, {
        method: "POST",
        cache: "no-store",
      }).catch(() => {});
    };
    ping();
    const p = window.setInterval(ping, 120_000);
    return () => window.clearInterval(p);
  }, [token]);

  const inWindow = useMemo(() => {
    if (!payload) return true;
    return isWithinContentWindow(
      new Date(),
      payload.weeklySchedule,
      payload.scheduleTimezone || "America/Sao_Paulo",
    );
  }, [payload, tick]);

  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 15_000);
    return () => window.clearInterval(t);
  }, []);

  const items = payload?.items ?? [];
  const hallSync = payload?.hallSync;

  const hallPosition = useMemo(() => {
    if (!synced || !hallSync || items.length === 0) return null;
    return extrapolateHallPosition(
      hallSync as HallSyncSnapshot,
      items,
      hallNowMs,
      payload?.repeatContinuously !== false,
    );
  }, [synced, hallSync, items, hallNowMs]);

  const displayIdx =
    hallPosition?.itemIndex ??
    (synced && hallSync
      ? hallSync.itemIndex % Math.max(items.length, 1)
      : idx % Math.max(items.length, 1));
  const current = items[displayIdx];
  const syncOffsetMs = hallPosition?.offsetMs ?? (synced && hallSync ? hallSync.offsetMs : 0);
  const hallPaused = synced && hallSync ? hallSync.paused : false;

  const repeatPlaylist = payload?.repeatContinuously !== false;
  const itemSignature = items
    .map(
      (item) =>
        `${item.id}:${item.playbackMode ?? "once"}:${item.repeatCount ?? ""}:${item.repeatDurationSeconds ?? ""}:${item.durationSeconds ?? ""}`,
    )
    .join("|");

  useEffect(() => {
    setStopped(false);
    setIdx(0);
    setCycle(0);
    setVideoPlays(0);
    advancing.current = false;
  }, [itemSignature, repeatPlaylist, payload?.hallSync?.playlistVersion]);

  const advanceOnce = useCallback(() => {
    if (advancing.current || synced) return;
    advancing.current = true;
    setIdx((currentIndex) => {
      const step = advancePlaylistIndex(currentIndex, items.length, repeatPlaylist);
      if (step.stopped) {
        setStopped(true);
        advancing.current = false;
        return step.index;
      }
      if (step.wrapped) setCycle((value) => value + 1);
      return step.index;
    });
  }, [items.length, repeatPlaylist, synced]);

  useEffect(() => {
    advancing.current = false;
  }, [idx, cycle]);

  useEffect(() => {
    if (synced || stopped || !current || items.length === 0) return;
    if (playbackAdvancesOnMediaEnd(current)) return;
    const slot = itemPlaybackSlotMs(current);
    if (slot == null) return;
    const timer = window.setTimeout(() => advanceOnce(), slot);
    return () => window.clearTimeout(timer);
  }, [
    advanceOnce,
    current?.id,
    current?.playbackMode,
    current?.durationSeconds,
    current?.repeatCount,
    current?.repeatDurationSeconds,
    current?.contentType,
    cycle,
    idx,
    items.length,
    stopped,
    synced,
  ]);

  const onVideoEnded = useCallback(() => {
    if (!current || playbackLoopsMedia(current)) return;
    const mode = current.playbackMode ?? "once";
    if (mode === "count") {
      const target = Math.max(1, current.repeatCount ?? 1);
      if (videoPlays + 1 < target) {
        setVideoPlays((value) => value + 1);
        setCycle((value) => value + 1);
        return;
      }
    }
    setVideoPlays(0);
    advanceOnce();
  }, [advanceOnce, current, videoPlays]);

  const pauseOverlay = hallPaused ? (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-end justify-center pb-8">
      <span className="rounded-full bg-black/70 px-4 py-2 text-sm text-zinc-300">Pausado</span>
    </div>
  ) : null;

  if (error) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
        <p className="text-center px-4">{error}</p>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-zinc-300">
        <p>Carregando Boston TV…</p>
      </div>
    );
  }

  if (!inWindow) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-black text-zinc-500">
        <p className="text-2xl font-medium text-zinc-400">Boston TV</p>
        <p className="mt-4 text-sm">Fora do horário programado (blecaute)</p>
        <p className="mt-2 text-xs text-zinc-600">{payload.screenName}</p>
      </div>
    );
  }

  if (items.length === 0 || !current) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-black text-zinc-400">
        <p className="text-xl">Boston TV</p>
        <p className="mt-4 max-w-md text-center text-sm">
          Nenhum item na playlist. Configure conteúdo no dashboard (Marketing → Boston TV).
        </p>
        <p className="mt-2 text-xs text-zinc-600">{payload.screenName}</p>
      </div>
    );
  }

  const mediaKey = synced && hallSync
    ? `${current.id}-v${hallSync.playlistVersion}-i${displayIdx}`
    : `${current.id}-c${cycle}-p${videoPlays}`;

  const displayOrientation = normalizeBostonTvDisplayOrientation(payload.displayOrientation);
  const mediaClass = bostonTvMediaObjectClass(displayOrientation);

  if (current.contentType === "competition_center") {
    return (
      <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
        <CompetitionDisplay key={mediaKey} token={token} itemId={current.id}
          offset={synced ? syncOffsetMs : undefined} loop={synced ? hallSync?.loopIndex ?? 0 : cycle}
          slot={itemPlaybackSlotMs(current)} />
      </BostonTvPlayerShell>
    );
  }

  if (current.contentType === "image_url") {
    const src = getPublicImageUrl(current.url) || current.url;
    return (
      <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={mediaKey}
          src={src}
          alt=""
          className={mediaClass}
        />
      </BostonTvPlayerShell>
    );
  }

  if (current.contentType === "video_url") {
    const src = getPublicImageUrl(current.url) || current.url;
    return (
      <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
        <SyncedVideo
          src={src}
          itemKey={mediaKey}
          startSeconds={syncOffsetMs / 1000}
          paused={hallPaused}
          synced={synced}
          loop={playbackLoopsMedia(current)}
          mediaClassName={mediaClass}
          onEndedLocal={onVideoEnded}
        />
      </BostonTvPlayerShell>
    );
  }

  if (current.contentType === "ndi_stream") {
    return (
      <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
        <div className="flex h-full w-full flex-col items-center justify-center px-8 text-center text-zinc-300">
          <p className="text-xl font-medium text-white">Transmissão ao vivo (NDI)</p>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-zinc-400">
            Esta fonte usa NDI — só funciona no app BCG TV. No navegador, cadastre a mesma fonte vMix com
            URL LiveLAN (HLS) em Marketing → Boston TV → Fontes vMix.
          </p>
        </div>
      </BostonTvPlayerShell>
    );
  }

  if (current.contentType === "iptv_stream" || current.contentType === "vmix_stream") {
    const liveLanPage = getVmixLiveLanPageUrl(current.url);
    if (liveLanPage) {
      return (
        <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
          <BostonTvLiveLanRedirect url={liveLanPage} />
        </BostonTvPlayerShell>
      );
    }
    return (
      <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
        <HlsStreamPlayer
          key={mediaKey}
          url={current.url}
          className="h-full w-full"
          mediaClassName={mediaClass}
          label={current.channelName}
          withAudio
          paused={hallPaused}
        />
      </BostonTvPlayerShell>
    );
  }

  if (current.contentType === "youtube_video") {
    const yid = extractYoutubeId(current.url);
    if (!yid) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-black text-red-400">
          URL do YouTube inválida
        </div>
      );
    }
    return (
      <BostonTvPlayerShell displayOrientation={displayOrientation} pauseOverlay={pauseOverlay}>
        <YoutubeTvPlayer
          videoId={yid}
          itemKey={mediaKey}
          startSeconds={Math.floor(syncOffsetMs / 1000)}
          syncTargetSeconds={synced ? Math.floor(syncOffsetMs / 1000) : undefined}
          paused={hallPaused}
          fillParent
        />
      </BostonTvPlayerShell>
    );
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-black text-white">
      Tipo desconhecido: {current.contentType}
    </div>
  );
}

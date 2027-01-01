import { validateTransmissionUrl } from "../../../api/src/federation/transmission-url";
import { extractYoutubeVideoId } from "@/lib/youtube-iframe-player";

export type BroadcastInfo = {
  broadcaster?: string;
  recordingUrl?: string | null;
  recordingUnavailable?: boolean;
  myReplay?: boolean;
  manualLive?: { stage: string } | null;
  competition?: { sourceKey?: string };
  broadcastStatus?: "linked" | "missing" | "unavailable";
  transmissionUrl?: string | null;
  officialChannelUrl?: string | null;
};

export function broadcastLabel(input: BroadcastInfo) {
  const state = input.broadcastStatus === "unavailable" ? "Transmissão indisponível"
    : input.broadcastStatus === "linked" || input.transmissionUrl ? "Link individual" : "Aguardando link";
  return [input.broadcaster, state].filter(Boolean).join(" · ");
}

export function validLink(value?: string | null) {
  if (!value) return null;
  try { return validateTransmissionUrl(value); } catch { return null; }
}

export function recordingLink(game: BroadcastInfo) {
  return game.recordingUnavailable ? null : validLink(game.recordingUrl);
}

export function recordingLabel(game: BroadcastInfo) {
  return recordingLink(game) ? "Gravação disponível"
    : game.recordingUnavailable ? "Gravação indisponível" : "Aguardando gravação";
}

export function classifyMatchTransmission(game: BroadcastInfo & { status?: string }) {
  const copinha = game.competition?.sourceKey === "fpf:copinha-sil:2027";
  const recording = copinha && (game.myReplay || game.status === "finished" || game.manualLive?.stage === "finished");
  const externalUrl = recording ? recordingLink(game)
    : game.broadcastStatus === "unavailable" ? null : validLink(game.transmissionUrl);
  const embedYoutubeId = externalUrl?.startsWith("https://www.youtube.com/watch?v=")
    ? extractYoutubeVideoId(externalUrl) : null;
  const label = recording ? recordingLabel(game) : externalUrl
    ? game.status === "finished" ? "Link da partida encerrada" : "Link da transmissão"
    : game.broadcastStatus === "unavailable" ? "Transmissão indisponível" : "Aguardando link individual";
  return {
    label, recording, externalUrl, embedYoutubeId, officialChannelUrl: recording ? null : game.officialChannelUrl ?? null,
    detail: externalUrl && !embedYoutubeId ? "Reprodução externa na emissora" : game.broadcaster,
  };
}

export function youtubeEmbedSrc(videoId: string): string {
  const params = new URLSearchParams({
    rel: "0",
    modestbranding: "1",
    playsinline: "1",
    enablejsapi: "1",
    origin: typeof window !== "undefined" ? window.location.origin : "https://www.bostoncitygroup.biz",
  });
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
}

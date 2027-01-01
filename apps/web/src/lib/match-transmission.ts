import { validateTransmissionUrl } from "../../../api/src/federation/transmission-url";
import { extractYoutubeVideoId } from "@/lib/youtube-iframe-player";

export type BroadcastInfo = {
  id?: string;
  live?: boolean;
  broadcastVersion?: string;
  recordingState?: "available" | "limited" | "waiting" | "unavailable" | "internal";
  expiresAt?: string | null;
  requests?: { missing: boolean; broken: boolean } | null;
  archiveAvailable?: boolean;
  archiveVersion?: string | null;
  uploadedArchive?: boolean;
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

type Game = BroadcastInfo & { status?: string };

export function isLive(game: Game) {
  if (game.status === "finished" || game.manualLive?.stage === "finished") return false;
  return !!game.live || ["first", "interval", "second"].includes(game.manualLive?.stage ?? "");
}

export function expired(game: BroadcastInfo, now = Date.now()) {
  return !!game.expiresAt && !(Date.parse(game.expiresAt) > now);
}

export function recordingLink(game: BroadcastInfo, now = Date.now()) {
  if (expired(game, now) || game.recordingUnavailable || game.recordingState === "waiting" || game.recordingState === "unavailable") return null;
  if (game.recordingState === "internal") {
    return game.archiveAvailable && game.archiveVersion && game.id
      ? "/api/captacao/competitions/fixtures/" + encodeURIComponent(game.id) + "/archive?v=" + encodeURIComponent(game.archiveVersion)
      : null;
  }
  return validLink(game.recordingUrl);
}

export function limited(game: BroadcastInfo) {
  return !!recordingLink(game) && (!!game.expiresAt || game.recordingState === "limited");
}

export function recordingLabel(game: BroadcastInfo, now = Date.now()) {
  if (expired(game, now)) return "Gravação indisponível · prazo encerrado";
  if (!recordingLink(game, now)) return game.recordingUnavailable || game.recordingState === "unavailable" ?
    "Gravação indisponível" : "Aguardando gravação";
  const state = game.recordingState === "internal" ? "Arquivo interno autorizado" :
    game.recordingState === "limited" ? "Disponibilidade limitada" : "Reprise disponível";
  if (!game.expiresAt) return state;
  const min = Math.ceil((Date.parse(game.expiresAt) - now) / 60_000);
  return state + " · expira em " + Math.floor(min / 60) + "h " + (min % 60) + "min";
}

export function replayRisk(game: BroadcastInfo) {
  if (game.requests?.broken) return 4;
  if (!recordingLink(game)) return 3;
  return limited(game) ? 2 : 1;
}

export function classifyMatchTransmission(game: Game) {
  const copinha = game.competition?.sourceKey === "fpf:copinha-sil:2027";
  const recording = copinha && (game.myReplay || game.status === "finished" || game.manualLive?.stage === "finished" ||
    (!isLive(game) && !!recordingLink(game)));
  const externalUrl = recording ? recordingLink(game)
    : game.broadcastStatus === "unavailable" ? null : validLink(game.transmissionUrl);
  const internal = !!externalUrl && recording && game.recordingState === "internal";
  const embedYoutubeId = externalUrl?.startsWith("https://www.youtube.com/watch?v=")
    ? extractYoutubeVideoId(externalUrl) : null;
  const label = recording ? recordingLabel(game) : externalUrl
    ? game.status === "finished" ? "Link da partida encerrada" : "Link da transmissão"
    : game.broadcastStatus === "unavailable" ? "Transmissão indisponível" : "Aguardando link individual";
  return {
    label, recording, internal, externalUrl, embedYoutubeId, officialChannelUrl: recording ? null : game.officialChannelUrl ?? null,
    detail: internal ? "Biblioteca privada" : externalUrl && !embedYoutubeId ? "Reprodução externa na emissora" : game.broadcaster,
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

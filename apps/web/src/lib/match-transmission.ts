import { extractYoutubeVideoId } from "@/lib/youtube-iframe-player";

export type BroadcastInfo = {
  broadcaster?: string;
  broadcastStatus?: "linked" | "missing" | "unavailable";
  transmissionUrl?: string | null;
  officialChannelUrl?: string | null;
};

export function broadcastLabel(input: BroadcastInfo) {
  const state = input.broadcastStatus === "unavailable" ? "Transmissão indisponível"
    : input.broadcastStatus === "linked" || input.transmissionUrl ? "Link individual" : "Aguardando link";
  return [input.broadcaster, state].filter(Boolean).join(" · ");
}

// A API resolve as fontes autorizadas. O cliente escolhe somente a apresentação.
export function classifyMatchTransmission(game: BroadcastInfo & { status: string }) {
  const externalUrl = game.transmissionUrl ?? null;
  const embedYoutubeId = externalUrl?.startsWith("https://www.youtube.com/watch?v=")
    ? extractYoutubeVideoId(externalUrl) : null;
  const label = externalUrl
    ? game.status === "finished" ? "Link da partida encerrada" : "Link da transmissão"
    : game.broadcastStatus === "unavailable" ? "Transmissão indisponível" : "Aguardando link individual";
  return {
    label, externalUrl, embedYoutubeId, officialChannelUrl: game.officialChannelUrl ?? null,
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

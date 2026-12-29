import { extractYoutubeVideoId } from "@/lib/youtube-iframe-player";

export type TransmissionState =
  | "available"
  | "scheduled"
  | "awaiting_link"
  | "official_channel"
  | "unavailable"
  | "replay";

export type TransmissionView = {
  state: TransmissionState;
  label: string;
  detail?: string;
  embedYoutubeId: string | null;
  externalUrl: string | null;
  officialChannelUrl: string | null;
};

const OFFICIAL_CHANNELS: Array<{ match: RegExp; url: string }> = [
  { match: /paulist[aã]o|youtube paulist/i, url: "https://www.youtube.com/@paulistao" },
  { match: /caz[eé]tv/i, url: "https://www.youtube.com/@CazeTV" },
  { match: /record/i, url: "https://www.record.r7.com/" },
];

function youtubeId(url: string | null | undefined): string | null {
  if (!url?.trim()) return null;
  return extractYoutubeVideoId(url) ?? (/youtube\.com\/live\/([\w-]{11})/.exec(url)?.[1] ?? null);
}

function officialChannelFor(broadcaster?: string, correction?: string | null): string | null {
  if (correction?.startsWith("http")) return correction;
  if (!broadcaster?.trim()) return null;
  for (const row of OFFICIAL_CHANNELS) {
    if (row.match.test(broadcaster)) return row.url;
  }
  return null;
}

function parseKickoff(kickoffIso?: string | null, dateLabel?: string | null, timeLabel?: string | null): number | null {
  if (kickoffIso) {
    const ms = Date.parse(kickoffIso);
    if (Number.isFinite(ms)) return ms;
  }
  if (dateLabel && timeLabel) {
    const ms = Date.parse(`${dateLabel}T${timeLabel}:00-03:00`);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

export function classifyMatchTransmission(input: {
  transmissionUrl: string | null;
  broadcaster?: string;
  correction?: string | null;
  status?: string;
  kickoffAt?: string | null;
  dateLabel?: string | null;
  timeLabel?: string | null;
  liveExternalFeed?: boolean;
}): TransmissionView {
  const url = input.transmissionUrl?.trim() || null;
  const yt = youtubeId(url);
  const finished = input.status === "finished";
  const kickoff = parseKickoff(input.kickoffAt, input.dateLabel, input.timeLabel);
  const now = Date.now();
  const official = officialChannelFor(input.broadcaster, input.correction);

  if (url && yt) {
    const liveish = input.liveExternalFeed || /\/live\//.test(url);
    if (finished) {
      return {
        state: "replay",
        label: "Reprise disponível",
        embedYoutubeId: yt,
        externalUrl: url,
        officialChannelUrl: official,
      };
    }
    return {
      state: liveish ? "available" : "available",
      label: "Transmissão disponível",
      detail: liveish ? "Ao vivo no player autorizado" : "Reprodução autorizada no player",
      embedYoutubeId: yt,
      externalUrl: url,
      officialChannelUrl: official,
    };
  }

  if (url && !yt) {
    return {
      state: finished ? "replay" : "official_channel",
      label: finished ? "Reprise no canal oficial" : "Assistir no canal oficial",
      detail: "Link individual abre fora do embed por política da emissora.",
      embedYoutubeId: null,
      externalUrl: url,
      officialChannelUrl: official ?? url,
    };
  }

  if (kickoff != null && kickoff > now + 15 * 60 * 1000) {
    return {
      state: "scheduled",
      label: "Transmissão agendada",
      detail: input.broadcaster ? `Emissora: ${input.broadcaster}` : undefined,
      embedYoutubeId: null,
      externalUrl: null,
      officialChannelUrl: official,
    };
  }

  if (input.broadcaster?.trim()) {
    return {
      state: official ? "official_channel" : "awaiting_link",
      label: official ? "Assistir no canal oficial" : "Aguardando link oficial",
      detail: input.broadcaster,
      embedYoutubeId: null,
      externalUrl: null,
      officialChannelUrl: official,
    };
  }

  if (finished) {
    return {
      state: "unavailable",
      label: "Reprodução indisponível",
      embedYoutubeId: null,
      externalUrl: null,
      officialChannelUrl: official,
    };
  }

  return {
    state: "awaiting_link",
    label: "Aguardando link oficial",
    embedYoutubeId: null,
    externalUrl: null,
    officialChannelUrl: official,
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
import { copinhaMetadata } from './fpf/copinha-2027';

export type BroadcastOverride = {
  transmissionUrl: string | null;
  broadcaster?: string;
  updatedAt?: string;
  updatedBy?: string;
};

export function validateTransmissionUrl(link: string): string {
  const trimmed = link.trim();
  if (!trimmed) return '';
  const url = new URL(trimmed);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Informe um link HTTPS individual verificado.');
  }
  const youtube =
    (/^(www\.)?youtube\.com$/.test(url.hostname) &&
      ((url.pathname === '/watch' && !!url.searchParams.get('v')) || url.pathname.startsWith('/live/') || url.pathname.startsWith('/embed/'))) ||
    (url.hostname === 'youtu.be' && url.pathname.length > 1);
  const other =
    (/^(www\.)?(playplus\.com|r7\.com|record\.r7\.com)$/.test(url.hostname) && url.pathname.length > 1);
  if (!youtube && !other) throw new Error('Fonte não autorizada para embed ou link oficial.');
  return trimmed;
}

export function resolveFixtureBroadcast(provenance: unknown, sourceKey: string) {
  const copinha = copinhaMetadata(provenance, sourceKey);
  const overrides = (provenance as { broadcastLinks?: Record<string, BroadcastOverride> } | null)?.broadcastLinks?.[sourceKey];
  if (!copinha && !overrides) {
    return { broadcaster: undefined as string | undefined, transmissionUrl: null as string | null, correction: null as string | null, round: undefined as number | undefined, city: undefined as string | undefined };
  }
  return {
    round: copinha?.round,
    city: copinha?.city,
    correction: copinha?.correction ?? null,
    broadcaster: overrides?.broadcaster ?? copinha?.broadcaster,
    transmissionUrl: overrides?.transmissionUrl ?? copinha?.transmissionUrl ?? null,
  };
}

export function mergeBroadcastOverride(
  provenance: unknown,
  sourceKey: string,
  input: { transmissionUrl?: string; broadcaster?: string },
  actorId: string,
): { provenance: Record<string, unknown>; broadcast: ReturnType<typeof resolveFixtureBroadcast> } {
  const base = (provenance && typeof provenance === 'object' ? { ...(provenance as Record<string, unknown>) } : {}) as Record<string, unknown>;
  const links = { ...((base.broadcastLinks as Record<string, BroadcastOverride>) ?? {}) };
  const current = resolveFixtureBroadcast(provenance, sourceKey);
  const transmissionUrl =
    input.transmissionUrl === undefined
      ? current.transmissionUrl
      : input.transmissionUrl.trim()
        ? validateTransmissionUrl(input.transmissionUrl)
        : null;
  const broadcaster = input.broadcaster?.trim() || current.broadcaster;
  links[sourceKey] = { transmissionUrl, broadcaster, updatedAt: new Date().toISOString(), updatedBy: actorId };
  base.broadcastLinks = links;
  return { provenance: base, broadcast: resolveFixtureBroadcast(base, sourceKey) };
}

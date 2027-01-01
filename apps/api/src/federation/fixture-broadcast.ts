import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { metadataObject } from '../captacao/competition-metadata';
import { copinhaMetadata } from './fpf/copinha-2027';
import { validateTransmissionUrl } from './transmission-url';

export type BroadcastEdit = {
  transmissionUrl?: string;
  recordingUrl?: string;
  broadcaster?: string;
  broadcastVersion?: string;
};

const channels = new Map([
  ['youtube paulistão', 'https://www.youtube.com/@paulistao'],
  ['paulistão', 'https://www.youtube.com/@paulistao'],
  ['cazétv · youtube', 'https://www.youtube.com/@CazeTV'],
  ['cazétv', 'https://www.youtube.com/@CazeTV'],
]);

function playback(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try { return validateTransmissionUrl(value); } catch { return null; }
}

export function resolveFixtureBroadcast(provenance: Prisma.JsonValue, sourceKey: string) {
  const copinha = copinhaMetadata(provenance, sourceKey);
  const links = metadataObject(metadataObject(provenance).broadcastLinks);
  const override = metadataObject(links[sourceKey]);
  const broadcaster = typeof override.broadcaster === 'string' && override.broadcaster.trim()
    ? override.broadcaster.trim() : copinha?.broadcaster;
  // Remoção explícita não deve restaurar o mesmo link indisponível da tabela.
  const removed = override.transmissionUrl === null && override.unavailable === true;
  const transmissionUrl = removed ? null : playback(override.transmissionUrl) ?? playback(copinha?.transmissionUrl);
  const recordingUrl = playback(override.recordingUrl);
  const unavailable = removed || (!transmissionUrl && !!(override.transmissionUrl || copinha?.transmissionUrl));
  const officialChannelUrl = channels.get(broadcaster?.trim().toLowerCase() ?? '') ?? null;
  const broadcastVersion = createHash('sha256').update(JSON.stringify([
    sourceKey, override, copinha?.transmissionUrl, copinha?.broadcaster,
  ])).digest('hex');
  return {
    round: copinha?.round, city: copinha?.city, correction: copinha?.correction ?? null,
    broadcaster, transmissionUrl, officialChannelUrl, broadcastVersion,
    recordingUrl,
    recordingUnavailable: override.recordingUrl === null || (!!override.recordingUrl && !recordingUrl),
    broadcastStatus: transmissionUrl ? 'linked' : unavailable ? 'unavailable' : 'missing',
  };
}

export function mergeBroadcastOverride(
  provenance: Prisma.JsonValue, sourceKey: string, input: BroadcastEdit, actorId: string,
) {
  const base = metadataObject(provenance);
  const links = metadataObject(base.broadcastLinks);
  const current = metadataObject(links[sourceKey]);
  const entry = {
    ...current,
    ...(input.recordingUrl !== undefined ? {
      recordingUrl: input.recordingUrl.trim() ? validateTransmissionUrl(input.recordingUrl) : null,
      recordingUpdatedBy: actorId, recordingUpdatedAt: new Date().toISOString(),
    } : {}),
    ...(input.transmissionUrl !== undefined ? {
      transmissionUrl: input.transmissionUrl.trim() ? validateTransmissionUrl(input.transmissionUrl) : null,
      unavailable: !input.transmissionUrl.trim(),
    } : {}),
    ...(input.broadcaster?.trim() ? { broadcaster: input.broadcaster.trim() } : {}),
    updatedAt: new Date().toISOString(), updatedBy: actorId,
  };
  const merged = { ...base, broadcastLinks: { ...links, [sourceKey]: entry } };
  return { provenance: merged, broadcast: resolveFixtureBroadcast(merged, sourceKey) };
}

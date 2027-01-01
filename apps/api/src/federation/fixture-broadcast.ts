import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { metadataObject } from '../captacao/competition-metadata';
import { copinhaMetadata } from './fpf/copinha-2027';
import { validateTransmissionUrl } from './transmission-url';

export type RecordingState = 'available' | 'limited' | 'waiting' | 'unavailable' | 'internal';
export type Archive = { id: string; kind: 'upload' | 'analysis'; version: string };

export type BroadcastEdit = {
  live?: boolean;
  recordingState?: RecordingState;
  expiresAt?: string | null;
  analysisVideoId?: string;
  authorized?: boolean;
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

export function archiveOf(value: Prisma.JsonValue | undefined): Archive | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if ((value.kind !== 'upload' && value.kind !== 'analysis') || typeof value.id !== 'string' ||
      !/^[a-zA-Z0-9_-]+$/.test(value.id) || typeof value.version !== 'string') return null;
  return { id: value.id, version: value.version, kind: value.kind };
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
  const expiresAt = typeof override.expiresAt === 'string' ? override.expiresAt : null;
  const expired = expiresAt !== null && !(Date.parse(expiresAt) > Date.now());
  const archive = archiveOf(override.archive);
  const link = playback(override.recordingUrl);
  const state: RecordingState = expired || override.recordingState === 'unavailable' ? 'unavailable'
    : override.recordingState === 'waiting' ? 'waiting'
    : override.recordingState === 'internal' ? (archive ? 'internal' : 'unavailable')
    : link ? (override.recordingState === 'limited' || expiresAt ? 'limited' : 'available')
    : override.recordingUrl === null || override.recordingUrl || override.recordingState ? 'unavailable' : 'waiting';
  const requests = metadataObject(metadataObject(provenance).recordingRequests);
  const pending = metadataObject(requests[sourceKey]);
  const unavailable = removed || (!transmissionUrl && !!(override.transmissionUrl || copinha?.transmissionUrl));
  const officialChannelUrl = channels.get(broadcaster?.trim().toLowerCase() ?? '') ?? null;
  const broadcastVersion = createHash('sha256').update(JSON.stringify([
    sourceKey, override, copinha?.transmissionUrl, copinha?.broadcaster,
  ])).digest('hex');
  return {
    round: copinha?.round, city: copinha?.city, correction: copinha?.correction ?? null,
    broadcaster, transmissionUrl, officialChannelUrl, broadcastVersion,
    recordingUrl: state === 'limited' || state === 'available' ? link : null,
    recordingUnavailable: state === 'unavailable',
    recordingState: state, expiresAt, live: override.live === true,
    archiveAvailable: state === 'internal',
    archiveVersion: state === 'internal' && archive
      ? createHash('sha256').update(JSON.stringify([sourceKey, archive.kind, archive.id, archive.version])).digest('hex')
      : null,
    uploadedArchive: archive?.kind === 'upload',
    requests: pending.version === broadcastVersion ? { missing: !!pending.missing, broken: !!pending.broken } : null,
    broadcastStatus: transmissionUrl ? 'linked' : unavailable ? 'unavailable' : 'missing',
  };
}

export function validExpiration(until: unknown) {
  return typeof until === 'string' && /(Z|[+-]\d{2}:\d{2})$/.test(until) && Date.parse(until) > Date.now();
}

export function mergeBroadcastOverride(
  provenance: Prisma.JsonValue, sourceKey: string, input: BroadcastEdit, actorId: string, archive?: Archive,
) {
  const base = metadataObject(provenance);
  const links = metadataObject(base.broadcastLinks);
  const current = metadataObject(links[sourceKey]);
  const at = new Date().toISOString();
  const recording: Prisma.JsonObject = {};
  if (input.live !== undefined && typeof input.live !== 'boolean') throw new Error('Estado ao vivo inválido.');
  if (input.recordingState !== undefined || input.recordingUrl !== undefined || input.expiresAt !== undefined || archive) {
    const state = archive ? 'internal' : input.recordingState ?? (input.recordingUrl?.trim() ? 'available' : 'unavailable');
    if (!['available', 'limited', 'waiting', 'unavailable', 'internal'].includes(state)) throw new Error('Estado inválido.');
    const external = state === 'available' || state === 'limited';
    if (external) {
      const url = input.recordingUrl ?? current.recordingUrl;
      if (typeof url !== 'string' || !url.trim()) throw new Error('Informe o link verificado da gravação.');
      recording.recordingUrl = validateTransmissionUrl(url);
    } else recording.recordingUrl = null;
    if (state === 'internal' && !archive && !archiveOf(current.archive)) throw new Error('Selecione um arquivo autorizado.');
    const until = input.expiresAt;
    if (until != null && !validExpiration(until)) throw new Error('Informe uma validade futura com fuso horário.');
    recording.expiresAt = (external || state === 'internal') && until ? new Date(until).toISOString() : null;
    recording.recordingState = state;
    recording.recordingUpdatedAt = at;
    recording.recordingUpdatedBy = actorId;
    if (archive) recording.archive = archive;
  }
  const entry = {
    ...current, ...recording,
    ...(input.live !== undefined ? { live: input.live } : {}),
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

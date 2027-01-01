import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { validateTransmissionUrl } from '../federation/transmission-url';
import { metadataObject } from './competition-metadata';
import { COPINHA_KEY } from '../federation/fpf/copinha-2027';
import { mergeBroadcastOverride, type BroadcastEdit } from '../federation/fixture-broadcast';
import { scheduleIssues, type CoverageSlot } from '../federation/competition-monitor.logic';
import { blocksLive, type CoverageWindow } from '../federation/coverage-window';

export const MATCH_EDIT_STATUSES = ['scheduled', 'postponed', 'rescheduled', 'cancelled'] as const;
export type MatchEditStatus = (typeof MATCH_EDIT_STATUSES)[number];

export type SupervisorMatchRecord = {
  locked: boolean;
  version: number;
  dateLabel: string;
  timeLabel: string;
  venue: string;
  city: string;
  broadcaster: string;
  transmissionUrl: string | null;
  recordingUrl: string | null;
  status: MatchEditStatus;
  adminNotes: string | null;
  updatedAt: string;
  updatedBy: string;
  updatedByName?: string | null;
};

export type MatchEditInput = {
  broadcastVersion?: string;
  recordingAuthorized?: boolean;
  dateLabel: string;
  timeLabel: string;
  venue: string;
  city: string;
  broadcaster: string;
  transmissionUrl?: string | null;
  recordingUrl?: string | null;
  status: MatchEditStatus;
  adminNotes?: string | null;
};

export type MatchEditSnapshot = {
  dateLabel: string | null;
  timeLabel: string | null;
  kickoffAt: string | null;
  venue: string | null;
  city: string | null;
  broadcaster: string | null;
  transmissionUrl: string | null;
  recordingUrl: string | null;
  status: string;
  adminNotes: string | null;
};

const PROVENANCE_KEY = 'supervisorMatches';
const HISTORY_KEY = 'supervisorMatchHistory';

export function supervisorMatchFromProvenance(provenance: Prisma.JsonValue | undefined, sourceKey: string): SupervisorMatchRecord | null {
  const root = metadataObject(provenance);
  const bucket = metadataObject(root[PROVENANCE_KEY]);
  const raw = bucket[sourceKey];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.version !== 'number' || typeof row.updatedAt !== 'string' || typeof row.updatedBy !== 'string') return null;
  const status = String(row.status ?? 'scheduled');
  if (!(MATCH_EDIT_STATUSES as readonly string[]).includes(status)) return null;
  return {
    locked: row.locked === true,
    version: row.version,
    dateLabel: String(row.dateLabel ?? ''),
    timeLabel: String(row.timeLabel ?? ''),
    venue: String(row.venue ?? ''),
    city: String(row.city ?? ''),
    broadcaster: String(row.broadcaster ?? ''),
    transmissionUrl: typeof row.transmissionUrl === 'string' ? row.transmissionUrl : null,
    recordingUrl: typeof row.recordingUrl === 'string' ? row.recordingUrl : null,
    status: status as MatchEditStatus,
    adminNotes: typeof row.adminNotes === 'string' ? row.adminNotes : null,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    updatedByName: typeof row.updatedByName === 'string' ? row.updatedByName : null,
  };
}

export function isSupervisorMatchLocked(provenance: Prisma.JsonValue | undefined, sourceKey: string): boolean {
  return supervisorMatchFromProvenance(provenance, sourceKey)?.locked === true;
}

export function competitionTimeZone(sourceKey: string, provenance: Prisma.JsonValue | undefined): string {
  if (sourceKey === COPINHA_KEY) return 'America/Sao_Paulo';
  const tz = metadataObject(provenance).timeZone;
  return typeof tz === 'string' && tz.trim() ? tz.trim() : 'America/Sao_Paulo';
}

export function kickoffFromLabels(dateLabel: string, timeLabel: string, timeZone: string): Date {
  const date = dateLabel.trim();
  const time = timeLabel.trim();
  if (timeZone === 'America/Sao_Paulo') {
    return new Date(`${date}T${time}:00-03:00`);
  }
  const utc = new Date(`${date}T${time}:00Z`);
  if (!Number.isFinite(utc.getTime())) throw new BadRequestException('Data ou horário inválidos.');
  return utc;
}

function normalizeUrl(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  try { return validateTransmissionUrl(trimmed); }
  catch { throw new BadRequestException('Informe um link de transmissão autorizado.'); }
}

export function validateMatchEditInput(input: MatchEditInput): MatchEditInput {
  if (!input || [input.dateLabel, input.timeLabel, input.venue, input.city, input.broadcaster].some(v => typeof v !== 'string') ||
    [input.adminNotes, input.transmissionUrl, input.recordingUrl].some(v => v != null && typeof v !== 'string')) {
    throw new BadRequestException('Confira os campos da partida.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateLabel.trim())) throw new BadRequestException('Informe a data no formato AAAA-MM-DD.');
  const day = new Date(input.dateLabel.trim() + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== input.dateLabel.trim())
    throw new BadRequestException('Data inválida.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.timeLabel.trim())) throw new BadRequestException('Informe o horário no formato HH:MM.');
  if (!(MATCH_EDIT_STATUSES as readonly string[]).includes(input.status)) throw new BadRequestException('Status inválido.');
  for (const [label, value] of [
    ['estádio', input.venue],
    ['cidade', input.city],
    ['emissora', input.broadcaster],
  ] as const) {
    if (!value.trim() || value.length > 200) throw new BadRequestException(`Preencha o campo ${label}.`);
  }
  const transmissionUrl = normalizeUrl(input.transmissionUrl);
  const recordingUrl = normalizeUrl(input.recordingUrl);
  return {
    dateLabel: input.dateLabel.trim(),
    timeLabel: input.timeLabel.trim(),
    venue: input.venue.trim(),
    city: input.city.trim(),
    broadcaster: input.broadcaster.trim(),
    transmissionUrl: transmissionUrl ?? null,
    recordingUrl: recordingUrl ?? null,
    status: input.status,
    adminNotes: input.adminNotes?.trim() ? input.adminNotes.trim().slice(0, 4000) : null,
  };
}

export function snapshotFromFixture(
  fixture: {
    dateLabel: string | null;
    timeLabel: string | null;
    kickoffAt: Date | null;
    venue: string | null;
    status: string;
    sourceKey: string;
  },
  provenance: Prisma.JsonValue | undefined,
  resolveBroadcast: (sourceKey: string) => {
    city?: string;
    broadcaster?: string | null;
    transmissionUrl?: string | null;
    recordingUrl?: string | null;
  },
): MatchEditSnapshot {
  const broadcast = resolveBroadcast(fixture.sourceKey);
  const supervisor = supervisorMatchFromProvenance(provenance, fixture.sourceKey);
  return {
    dateLabel: fixture.dateLabel,
    timeLabel: fixture.timeLabel,
    kickoffAt: fixture.kickoffAt?.toISOString() ?? null,
    venue: fixture.venue,
    city: broadcast.city ?? supervisor?.city ?? null,
    broadcaster: broadcast.broadcaster ?? supervisor?.broadcaster ?? null,
    transmissionUrl: broadcast.transmissionUrl ?? null,
    recordingUrl: broadcast.recordingUrl ?? null,
    status: fixture.status,
    adminNotes: supervisor?.adminNotes ?? null,
  };
}

export function buildMatchEditPreview(
  before: MatchEditSnapshot,
  afterInput: MatchEditInput,
  sourceKey: string,
  provenance: Prisma.JsonValue | undefined,
): { after: MatchEditSnapshot; kickoffMs: number | null } {
  const tz = competitionTimeZone(sourceKey, provenance);
  const kickoffAt = kickoffFromLabels(afterInput.dateLabel, afterInput.timeLabel, tz);
  const after: MatchEditSnapshot = {
    dateLabel: afterInput.dateLabel,
    timeLabel: afterInput.timeLabel,
    kickoffAt: kickoffAt.toISOString(),
    venue: afterInput.venue,
    city: afterInput.city,
    broadcaster: afterInput.broadcaster,
    transmissionUrl: afterInput.transmissionUrl ?? null,
    recordingUrl: afterInput.recordingUrl ?? null,
    status: afterInput.status,
    adminNotes: afterInput.adminNotes ?? null,
  };
  return { after, kickoffMs: kickoffAt.getTime() };
}

export type MatchEditConflict = {
  userId: string;
  userName: string | null;
  kinds: string[];
  blocking: boolean;
};

export function conflictsForScheduleChange(
  slots: CoverageSlot[],
  fixtureId: string,
  userId: string,
  kickoffMs: number | null,
  copinha: boolean,
): MatchEditConflict | null {
  if (kickoffMs == null) return null;
  const issues = scheduleIssues(slots, { userId, fixtureId, kickoffMs, copinha });
  if (!issues.length) return null;
  const kinds = [...new Set(issues.map((i) => i.kind))];
  return {
    userId,
    userName: null,
    kinds,
    blocking: kinds.some((k) => blocksLive(k as CoverageWindow)),
  };
}

export function appendSupervisorHistory(
  provenance: Prisma.JsonValue | undefined,
  sourceKey: string,
  entry: { at: string; by: string; byName: string | null; before: MatchEditSnapshot; after: MatchEditSnapshot },
): Prisma.JsonObject {
  const root = metadataObject(provenance);
  const historyRoot = metadataObject(root[HISTORY_KEY]);
  const prior = historyRoot[sourceKey];
  const list = Array.isArray(prior) ? [...prior] : [];
  list.push(entry);

  return {
    ...root,
    [HISTORY_KEY]: { ...historyRoot, [sourceKey]: list },
  };
}

export function applySupervisorMatchToProvenance(
  provenance: Prisma.JsonValue | undefined,
  sourceKey: string,
  record: SupervisorMatchRecord,
  historyEntry: { at: string; by: string; byName: string | null; before: MatchEditSnapshot; after: MatchEditSnapshot },
): Prisma.JsonObject {
  let root = appendSupervisorHistory(provenance, sourceKey, historyEntry);
  const supervisorBucket = metadataObject(root[PROVENANCE_KEY]);
  root = {
    ...root,
    [PROVENANCE_KEY]: { ...supervisorBucket, [sourceKey]: record },
  };
  if (!root.copinha) return root;
  const copinha = metadataObject(root.copinha);
  const copinhaMatches = metadataObject(copinha.matches);
  const prev = metadataObject(copinhaMatches[sourceKey]);
  root = {
    ...root,
    copinha: {
      ...copinha,
      matches: {
        ...copinhaMatches,
        [sourceKey]: {
          ...prev,
          city: record.city,
          broadcaster: record.broadcaster,
          transmissionUrl: record.transmissionUrl,
          correction: prev.correction ?? `supervisor:${record.updatedAt}`,
        },
      },
    },
  };
  return root;
}

export function mergeMatchEditBroadcast(
  provenance: Prisma.JsonValue | undefined,
  sourceKey: string,
  input: MatchEditInput,
  actorId: string,
  before: MatchEditSnapshot,
): Prisma.JsonObject {
  const edit: BroadcastEdit = {};
  if (input.broadcaster !== before.broadcaster) edit.broadcaster = input.broadcaster;
  if (input.transmissionUrl !== before.transmissionUrl) edit.transmissionUrl = input.transmissionUrl ?? '';
  if (input.recordingUrl !== before.recordingUrl) {
    edit.recordingUrl = input.recordingUrl ?? '';
    edit.recordingState = input.recordingUrl ? 'available' : 'unavailable';
  }
  if (!Object.keys(edit).length) return metadataObject(provenance);
  return mergeBroadcastOverride(provenance ?? {}, sourceKey, edit, actorId).provenance as Prisma.JsonObject;
}

/** Overlay usado na sincronização Copinha — respeita correções travadas pelo supervisor. */
export function overlaySupervisorCopinhaFields<T extends {
  kickoffAt: Date;
  dateLabel: string;
  timeLabel: string;
  venue: string;
}, I extends { city: string; broadcaster: string; transmissionUrl: string | null }>(
  provenance: unknown,
  sourceKey: string,
  fields: T,
  info: I,
): { fields: T; info: I; status?: MatchEditStatus } {
  const record = supervisorMatchFromProvenance(provenance as Prisma.JsonValue, sourceKey);
  if (!record?.locked) return { fields, info };
  const tz = 'America/Sao_Paulo';
  const kickoffAt = kickoffFromLabels(record.dateLabel, record.timeLabel, tz);
  return {
    fields: {
      ...fields,
      kickoffAt,
      dateLabel: record.dateLabel,
      timeLabel: record.timeLabel,
      venue: record.venue,
    },
    info: {
      ...info,
      city: record.city,
      broadcaster: record.broadcaster,
      transmissionUrl: record.transmissionUrl,
    },
    status: record.status,
  };
}
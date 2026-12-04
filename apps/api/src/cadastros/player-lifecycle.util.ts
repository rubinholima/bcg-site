import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { normalizeSportsSituation } from '../common/sports-situation.util';

export const PLAYER_LIFECYCLE_ACTIONS = [
  'inactivation',
  'reactivation',
  'soft_deletion',
  'restoration',
] as const;

export type PlayerLifecycleAction = (typeof PLAYER_LIFECYCLE_ACTIONS)[number];

const REASON_MAX = 2000;

export function requireLifecycleReason(reason: string | undefined | null): string {
  const value = reason?.trim() ?? '';
  if (!value) {
    throw new BadRequestException('Informe o motivo.');
  }
  if (value.length > REASON_MAX) {
    throw new BadRequestException('O motivo é longo demais.');
  }
  return value;
}

export function requireInactivationDate(value: string | undefined | null): Date {
  const raw = value?.trim() ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new BadRequestException('Informe a data de inativação.');
  }
  const date = new Date(`${raw}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('Informe a data de inativação.');
  }
  return date;
}

export function readSportsSituation(profile: unknown): string {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return 'ativo';
  const sports = (profile as { sports?: { situation?: unknown } }).sports;
  const raw = sports && typeof sports === 'object' ? sports.situation : null;
  return normalizeSportsSituation(typeof raw === 'string' ? raw : null);
}

export function profileWithSituation(profile: unknown, situation: string): Prisma.InputJsonValue {
  const root =
    profile && typeof profile === 'object' && !Array.isArray(profile)
      ? { ...(profile as Record<string, unknown>) }
      : {};
  const sportsRaw = root.sports;
  const sports =
    sportsRaw && typeof sportsRaw === 'object' && !Array.isArray(sportsRaw)
      ? { ...(sportsRaw as Record<string, unknown>) }
      : {};
  return {
    ...root,
    sports: {
      ...sports,
      situation: normalizeSportsSituation(situation),
    },
  } as Prisma.InputJsonValue;
}

export function situationBeforeInactivation(current: string, stored: string | null | undefined): string {
  const normalized = normalizeSportsSituation(current);
  if (normalized !== 'desligado') return normalized;
  return normalizeSportsSituation(stored || 'ativo');
}

export function containsQueryKey(value: unknown, key: string): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => containsQueryKey(item, key));
  const record = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, key)) return true;
  return Object.values(record).some((item) => containsQueryKey(item, key));
}

/** Listas operacionais omitem a lixeira. Consulta por id continua vendo o histórico. */
export function withOperationalPlayerVisibility(
  where: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (containsQueryKey(where, 'deletedAt') || containsQueryKey(where, 'id')) {
    return where ?? {};
  }
  return { AND: [where ?? {}, { deletedAt: null }] };
}

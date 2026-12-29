import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, type ExternalCompetition } from '@prisma/client';

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

// Copia somente dados JSON. Campos opcionais ausentes não entram no objeto persistido.
function jsonValue(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(jsonValue);
  if (isObject(value)) return metadataJson(value);
  throw new BadRequestException('Valor inválido nos metadados da competição.');
}

export function metadataJson(value: unknown): Prisma.InputJsonObject {
  if (!isObject(value)) throw new BadRequestException('Metadados da competição inválidos.');
  return Object.fromEntries(Object.entries(value)
    .filter(([, field]) => field !== undefined)
    .map(([key, field]) => [key, jsonValue(field)]));
}

export function metadataObject(value: Prisma.JsonValue | undefined): Prisma.JsonObject {
  if (value == null) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value;
  throw new ConflictException('Confira o formato dos metadados antes de atualizar a competição.');
}

// A igualdade do JSON também protege duas gravações no mesmo milissegundo.
export function competitionVersion(row: ExternalCompetition): Prisma.ExternalCompetitionWhereUniqueInput {
  return {
    id: row.id, tenantId: row.tenantId, updatedAt: row.updatedAt,
    provenance: { equals: row.provenance ?? Prisma.AnyNull },
  };
}

export function metadataConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025', 'P2034'].includes(error.code)) {
    throw new ConflictException('A competição mudou. Atualize os dados e confira as alterações antes de salvar novamente.');
  }
  throw error;
}

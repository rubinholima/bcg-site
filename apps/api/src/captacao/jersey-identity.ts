import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ExternalCompetitionAthlete, ExternalCompetitionFixture, Prisma } from '@prisma/client';

export const jerseyKey = (fixtureId: string, clubId: string, number: number) =>
  ['jersey', fixtureId, clubId, number].join(':');

export const provisionalKey = (key: string) => key.startsWith('jersey:') || key.startsWith('src:provisional:');
export const validShirt = (number: number) => Number.isInteger(number) && number >= 1 && number <= 999;
export const jerseyLabel = (number: number) => 'Camisa ' + number + ' — Nome pendente';
export const sameName = (a: string, b: string) => {
  const normalize = (v: string) => v.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
  return normalize(a) === normalize(b);
};

type Identity = Pick<ExternalCompetitionAthlete, 'id' | 'sourceIdentity' | 'identityHistory'>;
export function identityEvent(athlete: Identity, fixtureId?: string) {
  const history = athlete.identityHistory;
  if (Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      if (entry && typeof entry === 'object' && !Array.isArray(entry) &&
          (!fixtureId || entry.fixtureId === fixtureId) &&
          (entry.action === 'shirt_identified' || entry.action === 'shirt_conflict')) return entry;
    }
  }
}

// A ficha e os rascunhos mantêm a chave original. Só a leitura consolidada usa o vínculo confirmado.
export function canonicalId(athlete: Identity, fixtureId?: string): string | null {
  const event = identityEvent(athlete, fixtureId);
  if (event?.action === 'shirt_conflict') return null;
  if (!provisionalKey(athlete.sourceIdentity)) return athlete.id;
  return event?.action === 'shirt_identified' && typeof event.canonicalId === 'string' ? event.canonicalId : null;
}

function historyTarget(athlete: Identity, fixtureId: string) {
  if (Array.isArray(athlete.identityHistory)) {
    for (const event of athlete.identityHistory) {
      if (event && typeof event === 'object' && !Array.isArray(event) && event.fixtureId === fixtureId &&
          event.action === 'shirt_identified') return event.canonicalId;
    }
  }
}

export async function linkedParticipants(db: Prisma.TransactionClient, tenantId: string, ids: string[]) {
  if (!ids.length) return [];
  const linked = await db.externalCompetitionAthlete.findMany({
    where: { tenantId, OR: [{ sourceIdentity: { startsWith: 'jersey:' } }, { sourceIdentity: { startsWith: 'src:provisional:' } }],
      identityHistory: { array_contains: [{ action: 'shirt_identified' }] } },
    select: { id: true, sourceIdentity: true, identityHistory: true },
  });
  const targets = new Set(ids);
  return linked.filter(item => targets.has(canonicalId(item) ?? ''));
}

// Projeta apenas o resultado da consulta. Nenhuma avaliação, autoria ou data é atualizada.
export async function projectIdentities(db: Prisma.TransactionClient, competitions: Array<{
  tenantId: string;
  fixtures: Array<{
    id: string;
    roster: Array<{ athleteId: string; athlete: ExternalCompetitionAthlete; clubId: string; shirtNumber: number | null }>;
    evaluations: Array<{ athleteId: string; athlete?: ExternalCompetitionAthlete; clubId: string }>;
  }>;
}>) {
  const targets = new Set<string>();
  for (const { fixtures } of competitions) for (const game of fixtures) for (const slot of game.roster) {
    const id = canonicalId(slot.athlete, game.id);
    if (id && id !== slot.athleteId) targets.add(id);
  }
  const records = targets.size ? await db.externalCompetitionAthlete.findMany({
    where: { id: { in: [...targets] }, tenantId: { in: competitions.map(c => c.tenantId) } },
  }) : [];
  const byId = new Map(records.map(item => [item.id, item]));
  for (const { tenantId, fixtures } of competitions) for (const game of fixtures) {
    const confirmed = new Map<string, (typeof game.roster)[number]>();
    game.roster = game.roster.filter(slot => {
      const id = canonicalId(slot.athlete, game.id);
      if (!id || slot.athlete.tenantId !== tenantId || (slot.shirtNumber != null &&
          game.roster.some(s => s !== slot && s.clubId === slot.clubId && s.shirtNumber === slot.shirtNumber))) return false;
      const athlete = id === slot.athleteId ? slot.athlete : byId.get(id);
      if (!athlete || athlete.tenantId !== tenantId || athlete.federation !== slot.athlete.federation ||
          provisionalKey(athlete.sourceIdentity)) return false;
      confirmed.set(slot.athleteId, slot);
      slot.athleteId = id;
      slot.athlete = athlete;
      return true;
    });
    game.evaluations = game.evaluations.filter(mark => {
      const slot = confirmed.get(mark.athleteId);
      if (!slot || slot.clubId !== mark.clubId) return false;
      mark.athleteId = slot.athleteId;
      if (mark.athlete) mark.athlete = slot.athlete;
      return true;
    });
  }
}

export async function lockFixture(tx: Prisma.TransactionClient, fixtureId: string) {
  await tx.$queryRaw`SELECT "id" FROM "ExternalCompetitionFixture" WHERE "id" = ${fixtureId} FOR UPDATE`;
}

type Fixture = ExternalCompetitionFixture & { competition: { tenantId: string; federation: string } };
export type Identification = {
  athleteId?: string;
  clubId: string;
  shirtNumber: number;
  targetId?: string;
  registrationId?: string;
  name?: string;
  role?: 'starter' | 'substitute';
  confirm?: boolean;
  resolveConflict?: boolean;
  evidence?: string;
};

export async function identifyShirt(
  tx: Prisma.TransactionClient, fixture: Fixture, input: Identification, actorId: string, report?: string,
) {
  const { tenantId, federation } = fixture.competition;
  const { clubId, shirtNumber, targetId, athleteId, role } = input;
  const registration = typeof input.registrationId === 'string' ? input.registrationId.trim() : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const evidence = report || (typeof input.evidence === 'string' ? input.evidence.trim() : '');
  if (!clubId || ![fixture.homeClubId, fixture.awayClubId].includes(clubId) || !validShirt(shirtNumber) ||
      (!targetId && !registration) || (targetId && typeof targetId !== 'string') || (athleteId && typeof athleteId !== 'string') ||
      registration.length > 120 || name.length > 180 || !evidence || evidence.length > 2048 ||
      (role != null && !['starter', 'substitute'].includes(role))) {
    throw new BadRequestException('Confira equipe, camisa, atleta e fonte da identificação.');
  }
  const fixtureId = fixture.id;
  const roster = await tx.externalCompetitionRosterEntry.findMany({
    where: { fixtureId }, include: { athlete: true, club: true },
  });
  const matches = roster.filter(s => s.clubId === clubId && s.shirtNumber === shirtNumber);
  const slot = athleteId ? roster.find(s => s.athleteId === athleteId) : matches.length === 1 ? matches[0] : null;
  if (!slot || slot.clubId !== clubId || slot.club.competitionId !== fixture.competitionId ||
      slot.athlete.tenantId !== tenantId || slot.athlete.federation !== federation) {
    throw new ConflictException('Confira a partida e a equipe. Selecione um único atleta da escalação.');
  }
  const source = slot.athlete;
  const sourceIdentity = 'reg:' + registration;
  const target = await tx.externalCompetitionAthlete.findFirst({
    where: { tenantId, federation, ...(targetId ? { id: targetId } : { sourceIdentity }) },
  });
  if ((targetId && !target) || (target && (provisionalKey(target.sourceIdentity) ||
      (registration && target.sourceIdentity !== sourceIdentity)))) {
    throw new BadRequestException('Selecione um cadastro verificado desta federação e empresa.');
  }
  const event = identityEvent(source, fixtureId);
  const canonical = target?.id ?? source.id;
  const confirmedName = target?.name || name || (!source.sourceIdentity.startsWith('jersey:') ? source.name : '');
  const approved = input.resolveConflict === true && !!athleteId && !report && slot.shirtNumber === shirtNumber;
  const same = !!target && (source.id === target.id || canonicalId(source, fixtureId) === target.id ||
    (event?.action === 'shirt_conflict' && historyTarget(source, fixtureId) === target.id));
  const duplicate = roster.some(other => other.id !== slot.id &&
    (matches.includes(other) || other.athleteId === canonical || canonicalId(other.athlete, fixtureId) === canonical || historyTarget(other.athlete, fixtureId) === canonical));
  const inconsistent = (name && target && !sameName(name, target.name)) ||
    (source.name !== jerseyLabel(shirtNumber) && confirmedName && !sameName(source.name, confirmedName)) ||
    (target?.currentClub && !sameName(target.currentClub, slot.club.name)) ||
    (role && slot.role !== 'unknown' && role !== slot.role && input.resolveConflict !== true);
  if (same && slot.shirtNumber === shirtNumber && !duplicate && event?.action !== 'shirt_conflict' && !slot.provisional && (!role || slot.role === role) && (!name || sameName(name, source.name))) {
    return { athleteId: source.id, unchanged: true, conflict: false };
  }
  const history = Array.isArray(source.identityHistory) ? source.identityHistory : [];
  const audit = { at: new Date().toISOString(), actorId, fixtureId, clubId, shirtNumber, evidence,
    previousName: source.name, previousKey: source.sourceIdentity, previousShirt: slot.shirtNumber,
    previousRole: slot.role, role: role ?? slot.role, requestedName: name, target: target?.sourceIdentity ?? sourceIdentity, name: confirmedName };
  const preliminary = await tx.talentMonitor.findUnique({ where: { tenantId_athleteId: { tenantId, athleteId: source.id } } });
  const existing = preliminary && canonical !== source.id
    ? await tx.talentMonitor.findUnique({ where: { tenantId_athleteId: { tenantId, athleteId: canonical } } }) : null;
  const incompatible = target && target.id !== source.id && !provisionalKey(source.sourceIdentity);
  const monitorConflict = existing && (!approved || existing.status !== 'active' || preliminary?.stage !== 'preliminar');
  const requiresReview = !approved && (inconsistent || event?.action === 'shirt_conflict' ||
    (slot.shirtNumber !== shirtNumber && !(report && input.resolveConflict === true && athleteId)));
  if (duplicate || incompatible || monitorConflict || requiresReview ||
      (!same && (!slot.provisional || (source.sourceIdentity.startsWith('reg:') && source.sourceIdentity !== sourceIdentity))) ||
      (source.sourceIdentity.startsWith('jersey:') && source.sourceIdentity !== jerseyKey(fixtureId, clubId, shirtNumber))) {
    if (event?.action !== 'shirt_conflict' || event.target !== audit.target || event.name !== confirmedName || event.requestedName !== name) {
      await tx.externalCompetitionAthlete.update({ where: { id: source.id, tenantId },
        data: { identityHistory: [...history, { ...audit, action: 'shirt_conflict' }] as Prisma.InputJsonValue } });
    }
    return { athleteId: source.id, unchanged: false, conflict: true };
  }
  if (!confirmedName.trim() || /^Camisa \d+ — Nome pendente$/i.test(confirmedName)) {
    throw new BadRequestException('Confirme o nome oficial ou selecione o cadastro existente.');
  }
  if (!same && ((target && (source.playerId || source.prospectId)) || await tx.externalCompetitionRosterEntry.count({
    where: { athleteId: source.id, fixtureId: { not: fixtureId } },
  }))) throw new ConflictException('Cadastro compartilhado. A coordenação precisa conferir os vínculos antes de prosseguir.');
  await tx.externalCompetitionAthlete.update({
    where: { id: source.id, tenantId },
    data: {
      ...(!target ? { sourceIdentity } : {}),
      name: confirmedName,
      identityHistory: [...history, { ...audit, action: 'shirt_identified', canonicalId: canonical, approved }] as Prisma.InputJsonValue,
    },
  });
  if (preliminary?.stage === 'preliminar') {
    const events = Array.isArray(preliminary.history) ? preliminary.history : [];
    const transfer = { action: 'shirt_identified', actorId, fixtureId, at: audit.at, canonicalId: canonical, monitorId: preliminary.id };
    if (existing) {
      const highlights = events.filter(e => e && typeof e === 'object' && !Array.isArray(e) && e.action === 'highlight');
      await tx.talentMonitor.update({ where: { id: existing.id, tenantId, updatedAt: existing.updatedAt },
        data: { history: [...(Array.isArray(existing.history) ? existing.history : []), transfer, ...highlights] as Prisma.InputJsonValue } });
    }
    await tx.talentMonitor.update({ where: { id: preliminary.id, tenantId, updatedAt: preliminary.updatedAt },
      data: { ...(existing ? { status: 'linked' } : { athleteId: canonical, stage: 'identificado', prospectId: target?.prospectId }),
        history: [...events, transfer] as Prisma.InputJsonValue } });
  }
  await tx.externalCompetitionRosterEntry.update({
    where: { id: slot.id }, data: { provisional: false, role: role ?? slot.role, shirtNumber },
  });
  return { athleteId: source.id, unchanged: false, conflict: false };
}

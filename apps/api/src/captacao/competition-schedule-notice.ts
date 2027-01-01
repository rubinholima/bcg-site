import { ConflictException } from '@nestjs/common';
import type { ExternalCompetitionFixture, Prisma } from '@prisma/client';
import { metadataJson, metadataObject } from './competition-metadata';

type Schedule = Pick<ExternalCompetitionFixture, 'dateLabel' | 'timeLabel' | 'kickoffAt' | 'status' | 'venue'>;
const statusLabels: Record<string, string> = {
  scheduled: 'Agendado', postponed: 'Adiado', rescheduled: 'Remarcado', cancelled: 'Cancelado', finished: 'Encerrado',
};
const brasilia = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function label(game: Schedule) {
  const when = game.kickoffAt ? brasilia.format(game.kickoffAt) + ' (Brasília)'
    : [game.dateLabel?.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1'), game.timeLabel].filter(Boolean).join(' ');
  return [when || 'Horário a definir', statusLabels[game.status] ?? game.status, game.venue?.trim()].filter(Boolean).join(' · ');
}

// Grava a alteração e o aviso do destinatário na mesma transação da partida.
export async function notifyScheduleChange(
  tx: Prisma.TransactionClient,
  previous: ExternalCompetitionFixture,
  current: ExternalCompetitionFixture,
  actorId: string | null,
) {
  const before = label(previous);
  const after = label(current);
  if (before === after) return;
  const assignments = await tx.externalMatchAssignment.findMany({ where: { fixtureId: current.id } });
  if (!assignments.length) return;
  if (!actorId) throw new ConflictException('Defina o responsável pela sincronização antes de alterar a escala.');
  const match = [current.matchNumber && '#' + current.matchNumber,
    (current.homeLabel || 'Mandante') + ' × ' + (current.awayLabel || 'Visitante')].filter(Boolean).join(' · ');
  const href = '/dashboard/futebol/captacao/competicoes/jogos/' + current.id;
  const title = 'Agenda da partida atualizada';
  const body = [match, 'Antes · ' + before, 'Agora · ' + after].join('\n');
  const at = new Date().toISOString();
  for (const assignment of assignments) {
    const history = Array.isArray(assignment.history) ? assignment.history : [];
    // Uma nova remarcação pode inclusive restaurar um horário anterior.
    const id = 'schedule_' + assignment.id + '_' + history.length;
    const prior = metadataObject(assignment.notice);
    const sent = Array.isArray(prior.sentKeys) ? prior.sentKeys : [];
    await tx.platformAnnouncement.create({
      data: {
        id, title, message: body + '\n' + href, type: 'warning', dismissible: true,
        targetMode: 'user', targetUserId: assignment.userId, createdByUserId: actorId,
      },
    });
    await tx.externalMatchAssignment.update({
      where: { id: assignment.id, userId: assignment.userId, fixtureId: current.id },
      data: {
        notice: metadataJson({ title, body, href, channel: 'in_app', key: id,
          scheduleChange: { before, after, announcementId: id }, sentKeys: [...sent, id] }),
        history: [...history,
          { at, actorId, action: 'schedule_changed', before, after, announcementId: id },
        ] as Prisma.InputJsonArray,
      },
    });
  }
}

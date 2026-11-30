import { Injectable, Logger } from '@nestjs/common';
import { MailService } from '../common/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolveCaptacaoManagerEmail } from '../captacao/captacao-notify.util';
import {
  parseEmailList,
  resolveHealthPerformanceRecipients,
} from './health-performance-notify.util';

export type HealthAttendanceNotifyInput = {
  tenantId: string;
  tenantName: string;
  playerName: string;
  category?: string | null;
  attendedAt: Date;
  areaLabel: string;
  availabilityNote?: string | null;
};

@Injectable()
export class HealthAttendanceFisiologiaNotifyService {
  private readonly log = new Logger(HealthAttendanceFisiologiaNotifyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  private configuredEmails(): string[] {
    return parseEmailList(
      process.env.HEALTH_FISIOLOGIA_NOTIFY_EMAIL ||
        process.env.FISIOLOGIA_NOTIFY_EMAIL ||
        process.env.TRYOUT_FISIOLOGIA_EMAIL,
    );
  }

  private async resolveRecipients(tenantId: string, category?: string | null) {
    const [technicalStaff, medicalStaff] = await Promise.all([
      this.prisma.technicalStaff.findMany({
        where: { tenantId },
        select: { role: true, email: true, categories: true, contractEnd: true },
      }),
      this.prisma.medicalStaff.findMany({
        where: { tenantId },
        select: { role: true, email: true },
      }),
    ]);
    return resolveHealthPerformanceRecipients({
      technicalStaff,
      medicalStaff,
      category,
      configuredEmails: this.configuredEmails(),
      managerEmail: resolveCaptacaoManagerEmail(),
    });
  }

  /** Avisa o fisiologista do clube quando um atleta entra em atendimento na Saúde. */
  async notifyNewAttendance(input: HealthAttendanceNotifyInput): Promise<void> {
    const resolved = await this.resolveRecipients(input.tenantId, input.category);
    if (!resolved.emails.length) {
      this.log.warn(`${resolved.configurationWarning} tenant=${input.tenantId}`);
      return;
    }

    const base = (process.env.PUBLIC_APP_URL || 'https://bostoncitygroup.biz').replace(
      /\/$/,
      '',
    );
    const when = input.attendedAt.toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
    });
    const text = [
      'Atleta em atendimento na Saúde — comunique a comissão se houver indisponibilidade para treino.',
      '',
      `Clube: ${input.tenantName}`,
      `Atleta: ${input.playerName}`,
      input.category ? `Categoria: ${input.category}` : null,
      `Setor: ${input.areaLabel}`,
      `Horário: ${when}`,
      input.availabilityNote ? `Observação: ${input.availabilityNote}` : null,
      '',
      `Fisiologia / performance: ${base}/dashboard/futebol/preparacao-fisica`,
    ]
      .filter(Boolean)
      .join('\n');

    for (const to of resolved.emails) {
      const result = await this.mail.sendMail({
        to,
        subject: `[Saúde → Fisiologia] ${input.playerName} em atendimento`,
        text,
      });
      if (!result.sent) {
        this.log.warn(`Falha e-mail fisiologia para ${to}: ${result.error ?? 'erro'}`);
      }
    }
  }
}

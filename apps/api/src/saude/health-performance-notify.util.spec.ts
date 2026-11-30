import { resolveCaptacaoManagerEmail } from '../captacao/captacao-notify.util';
import {
  resolveTryoutFisiologiaEmail,
  resolveTryoutSupervisionEmail,
} from '../tryout-workflow/tryout-workflow.notify.util';
import { resolveHealthPerformanceRecipients } from './health-performance-notify.util';
import { HealthAttendanceFisiologiaNotifyService } from './health-attendance-fisiologia-notify.service';

const MANAGER = 'gerente@bostoncityfc.com';

describe('roteamento Saúde e Performance', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('envia para o fisiologista da categoria e do clube', () => {
    const result = resolveHealthPerformanceRecipients({
      technicalStaff: [
        {
          role: 'FISIOLOGISTA',
          email: 'fisio.sub20@clube.test',
          categories: ['sub20'],
          contractEnd: null,
        },
        {
          role: 'FISIOLOGISTA',
          email: 'fisio.sub15@clube.test',
          categories: ['sub15'],
          contractEnd: null,
        },
      ],
      medicalStaff: [],
      category: 'Sub-20',
      managerEmail: MANAGER,
    });
    expect(result.emails).toEqual(['fisio.sub20@clube.test']);
    expect(result.configurationWarning).toBeNull();
  });

  it('não usa o gerente como destinatário nem como reserva', () => {
    const result = resolveHealthPerformanceRecipients({
      technicalStaff: [
        { role: 'gerente', email: MANAGER, categories: null, contractEnd: null },
      ],
      medicalStaff: [],
      category: 'sub20',
      configuredEmails: [MANAGER],
      managerEmail: MANAGER,
    });
    expect(result.emails).toEqual([]);
    expect(result.configurationWarning).toMatch(/não foi enviado/i);
  });

  it('isola outro clube pela consulta e não repete o mesmo e-mail', () => {
    const result = resolveHealthPerformanceRecipients({
      technicalStaff: [
        {
          role: 'Fisiologista',
          email: 'Fisio@clube.test',
          categories: [],
          contractEnd: null,
        },
      ],
      medicalStaff: [{ role: 'fisiologista', email: 'fisio@clube.test' }],
      category: 'sub17',
      managerEmail: MANAGER,
    });
    expect(result.emails).toEqual(['Fisio@clube.test']);
  });

  it('mantém os avisos gerenciais no gerente', () => {
    delete process.env.CAPTACAO_MANAGER_EMAIL;
    delete process.env.TRYOUT_SUPERVISION_EMAIL;
    delete process.env.CAPTACAO_SUPERVISION_EMAIL;
    delete process.env.FISIOLOGIA_NOTIFY_EMAIL;
    delete process.env.TRYOUT_FISIOLOGIA_EMAIL;
    expect(resolveCaptacaoManagerEmail()).toBe(MANAGER);
    expect(resolveTryoutSupervisionEmail()).toBe(MANAGER);
    expect(resolveTryoutFisiologiaEmail()).toBe('');
  });
});

describe('HealthAttendanceFisiologiaNotifyService', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  function build() {
    const prisma = {
      technicalStaff: { findMany: jest.fn() },
      medicalStaff: { findMany: jest.fn() },
    };
    const mail = { sendMail: jest.fn().mockResolvedValue({ sent: true }) };
    const service = new HealthAttendanceFisiologiaNotifyService(prisma as never, mail as never);
    return { service, prisma, mail };
  }

  const input = {
    tenantId: 'boston',
    tenantName: 'Boston',
    playerName: 'Atleta',
    category: 'sub20',
    attendedAt: new Date('2026-11-30T15:00:00Z'),
    areaLabel: 'Departamento médico',
    availabilityNote: 'Treino restrito',
  };

  it('não envia dado de saúde ao gerente quando falta fisiologista', async () => {
    delete process.env.CAPTACAO_MANAGER_EMAIL;
    delete process.env.FISIOLOGIA_NOTIFY_EMAIL;
    delete process.env.HEALTH_FISIOLOGIA_NOTIFY_EMAIL;
    delete process.env.TRYOUT_FISIOLOGIA_EMAIL;
    const { service, prisma, mail } = build();
    prisma.technicalStaff.findMany.mockResolvedValue([]);
    prisma.medicalStaff.findMany.mockResolvedValue([]);
    await service.notifyNewAttendance(input);
    expect(prisma.technicalStaff.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: 'boston' } }),
    );
    expect(mail.sendMail).not.toHaveBeenCalled();
  });

  it('envia uma vez só ao fisiologista autorizado', async () => {
    delete process.env.FISIOLOGIA_NOTIFY_EMAIL;
    delete process.env.HEALTH_FISIOLOGIA_NOTIFY_EMAIL;
    delete process.env.TRYOUT_FISIOLOGIA_EMAIL;
    const { service, prisma, mail } = build();
    prisma.technicalStaff.findMany.mockResolvedValue([
      {
        role: 'FISIOLOGISTA',
        email: 'fisio@clube.test',
        categories: ['sub20'],
        contractEnd: null,
      },
      {
        role: 'FISIOLOGISTA',
        email: 'fisio@clube.test',
        categories: ['sub20'],
        contractEnd: null,
      },
    ]);
    prisma.medicalStaff.findMany.mockResolvedValue([]);
    await service.notifyNewAttendance(input);
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    expect(mail.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'fisio@clube.test' }),
    );
    expect(mail.sendMail.mock.calls[0][0].to).not.toBe(MANAGER);
  });
});

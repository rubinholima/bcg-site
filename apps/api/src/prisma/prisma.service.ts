import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { withOperationalPlayerVisibility } from '../cadastros/player-lifecycle.util';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      log:
        process.env.NODE_ENV === 'production'
          ? ['error', 'warn']
          : ['query', 'error', 'warn'],
    });
  }

  async onModuleInit() {
    this.$use(async (params, next) => {
      if (params.model === 'Player' && (params.action === 'delete' || params.action === 'deleteMany')) {
        throw new BadRequestException('Exclusão permanente de atleta não é permitida.');
      }
      if (
        params.model === 'Player' &&
        (params.action === 'findMany' || params.action === 'findFirst' || params.action === 'count')
      ) {
        const args = (params.args ?? {}) as { where?: Record<string, unknown> };
        args.where = withOperationalPlayerVisibility(args.where);
        params.args = args;
      }
      return next(params);
    });
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CompetitionPlatformService } from './competition-platform.service';

/** A agenda só grava quando SCOUTING_SYNC_ENABLED=1. Sem essa variável, o ciclo não altera dados. */
@Injectable()
export class CompetitionSyncScheduler {
  constructor(private readonly platform: CompetitionPlatformService) {}

  @Cron(CronExpression.EVERY_HOUR)
  tick() {
    return this.platform.runScheduled();
  }
}

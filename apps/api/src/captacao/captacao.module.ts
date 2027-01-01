import { CopinhaLibraryService } from './copinha-library.service';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ModulesModule } from '../modules/modules.module';
import { FisioterapiaModule } from '../fisioterapia/fisioterapia.module';
import { TryoutWorkflowModule } from '../tryout-workflow/tryout-workflow.module';
import { S3Module } from '../s3/s3.module';
import { MailService } from '../common/mail.service';
import { CaptacaoController } from './captacao.controller';
import { CaptacaoService } from './captacao.service';
import { ExternalCompetitionService } from './external-competition.service';
import { TalentMonitorService } from './talent-monitor.service';
import { CompetitionPlatformService } from './competition-platform.service';
import { CompetitionSyncScheduler } from './competition-sync.scheduler';
import { CompetitionRankingService } from './competition-ranking.service';
import { ModuleAccessGuard } from '../auth/module-access.guard';
import { CompetitionMatchEditAccessService } from './competition-match-edit-access.service';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    ModulesModule,
    FisioterapiaModule,
    TryoutWorkflowModule,
    S3Module,
  ],
  controllers: [CaptacaoController],
  providers: [CopinhaLibraryService, CaptacaoService, ExternalCompetitionService, CompetitionRankingService, TalentMonitorService, CompetitionPlatformService, CompetitionMatchEditAccessService, CompetitionSyncScheduler, ModuleAccessGuard, MailService],
  exports: [CaptacaoService, ExternalCompetitionService],
})
export class CaptacaoModule {}

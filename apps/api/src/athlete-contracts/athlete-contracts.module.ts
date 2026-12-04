import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ModulesModule } from '../modules/modules.module';
import { PrismaModule } from '../prisma/prisma.module';
import { S3Module } from '../s3/s3.module';
import { FinanceiroModule } from '../financeiro/financeiro.module';
import { AthleteContractsController } from './athlete-contracts.controller';
import { AthleteContractsService } from './athlete-contracts.service';
import { AthleteContractNotificationService } from './athlete-contract-notification.service';
import { AthleteContractPdfService } from './athlete-contract-pdf.service';
import { AthleteContractWorkflowService } from './athlete-contract-workflow.service';
import { AthleteContractWorkflowController } from './athlete-contract-workflow.controller';
import { DocusignWebhookController } from './docusign-webhook.controller';
import { DocusignCallbackController } from './docusign-callback.controller';
import { DocusignAuthService } from './docusign-auth.service';
import { AthleteLegalTemplateService } from './athlete-legal-template.service';
import { AthleteLegalTemplateController } from './athlete-legal-template.controller';

@Module({
  imports: [AuthModule, ModulesModule, PrismaModule, S3Module, FinanceiroModule],
  controllers: [AthleteContractsController, AthleteContractWorkflowController, AthleteLegalTemplateController, DocusignWebhookController, DocusignCallbackController],
  providers: [AthleteContractsService, AthleteContractNotificationService, AthleteContractPdfService, AthleteContractWorkflowService, AthleteLegalTemplateService, DocusignAuthService],
  exports: [AthleteContractsService],
})
export class AthleteContractsModule {}

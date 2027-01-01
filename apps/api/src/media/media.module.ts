import { Module } from '@nestjs/common';
import { ModulesModule } from '../modules/modules.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { S3Module } from '../s3/s3.module';
import { MediaController } from './media.controller';
import { MediaMetaService } from './media-meta.service';
import { ExternalLogosMigrationService } from './external-logos-migration.service';
import { MediaUrlReplaceService } from './media-url-replace.service';
import { MediaStorageAuditService } from './media-storage-audit.service';
import { MediaAccessService } from './media-access.service';

@Module({
  imports: [PrismaModule, AuthModule, ModulesModule, S3Module],
  controllers: [MediaController],
  providers: [
    MediaMetaService,
    MediaAccessService,
    ExternalLogosMigrationService,
    MediaUrlReplaceService,
    MediaStorageAuditService,
  ],
  exports: [MediaMetaService, MediaAccessService],
})
export class MediaModule {}

import { Controller, Get, Param } from '@nestjs/common';
import { DesenvolvimentoService } from './desenvolvimento.service';

@Controller('public/learning-certificates')
export class LearningCertificatePublicController {
  constructor(private readonly service: DesenvolvimentoService) {}

  @Get(':token')
  verify(@Param('token') token: string) {
    return this.service.verifyCertificate(token);
  }
}

import { Body, Controller, Headers, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AthleteContractWorkflowService } from './athlete-contract-workflow.service';

@Controller('athlete-contracts/docusign')
export class DocusignWebhookController {
  constructor(private readonly workflow: AthleteContractWorkflowService) {}

  @Post('webhook')
  ingest(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-docusign-signature-1') signature: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    if (!req.rawBody) throw new UnauthorizedException('Assinatura DocuSign não verificada.');
    return this.workflow.ingestWebhook(req.rawBody, signature, body);
  }
}

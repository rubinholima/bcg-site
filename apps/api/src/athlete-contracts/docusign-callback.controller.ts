import { Controller, Get, Header, Query } from '@nestjs/common';

@Controller('docusign')
export class DocusignCallbackController {
  @Get('callback')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  callback(@Query('error') error?: string) {
    const denied = Boolean(error);
    const title = denied ? 'Consentimento não concluído' : 'Consentimento DocuSign registrado';
    const message = denied
      ? 'A DocuSign não confirmou o consentimento. Volte em Integrações e use Conceder consentimento de novo.'
      : 'O consentimento foi registrado. Volte em Configurações, Integrações, e use Testar conexão.';
    return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><body style="font-family:sans-serif;background:#0f0f12;color:#fff;padding:32px"><h1>${title}</h1><p>${message}</p></body></html>`;
  }
}

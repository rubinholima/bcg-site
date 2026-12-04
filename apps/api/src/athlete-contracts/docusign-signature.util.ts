import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException } from '@nestjs/common';

/** DocuSign eSignature REST v2.1. O envio real fica desligado até autorização explícita. */
export function docusignSendEnabled(): boolean {
  return false;
}

export function docusignConfigStatus() {
  const credentialsPresent = ['DOCUSIGN_INTEGRATION_KEY', 'DOCUSIGN_USER_ID', 'DOCUSIGN_ACCOUNT_ID', 'DOCUSIGN_RSA_PRIVATE_KEY', 'DOCUSIGN_CONNECT_HMAC_SECRET'].every(
    (name) => Boolean(process.env[name]?.trim()),
  );
  return {
    sendEnabled: false,
    credentialsPresent,
    sandboxOAuth: 'https://account-d.docusign.com/oauth/token',
    productionOAuth: 'https://account.docusign.com/oauth/token',
    apiVersion: 'eSignature REST v2.1',
    requiredEnv: [
      'DOCUSIGN_INTEGRATION_KEY',
      'DOCUSIGN_USER_ID',
      'DOCUSIGN_ACCOUNT_ID',
      'DOCUSIGN_OAUTH_BASE',
      'DOCUSIGN_BASE_URL',
      'DOCUSIGN_RSA_PRIVATE_KEY',
      'DOCUSIGN_CONNECT_HMAC_SECRET',
    ],
    entitlements: [
      'Conta DocuSign eSignature com acesso à API',
      'JWT Grant com consentimento do usuário impersonado',
      'Connect com HMAC (X-DocuSign-Signature-1)',
    ],
  };
}

export function verifyDocuSignSignature(rawBody: Buffer, secret: string, header: string | undefined): boolean {
  if (!secret || !header) return false;
  const digest = createHmac('sha256', secret).update(rawBody).digest('base64');
  const left = Buffer.from(digest);
  const right = Buffer.from(header.trim());
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function signatureEventId(provider: string, envelopeId: string, status: string, generatedAt: string): string {
  return createHash('sha256').update(`${provider}|${envelopeId}|${status}|${generatedAt}`).digest('hex');
}

export function refuseLiveEnvelope(): never {
  throw new BadRequestException('Nenhum envelope DocuSign foi enviado.');
}

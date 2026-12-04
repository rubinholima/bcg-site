import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { docusignCredentialsPresent, docusignEnabled, docusignEnvironment } from './docusign-config.util';

/** DocuSign eSignature REST v2.1. O envio real permanece desligado. */
export function docusignSendEnabled(): boolean {
  return false;
}

export function docusignConfigStatus() {
  return {
    sendEnabled: false,
    enabled: docusignEnabled(),
    environment: docusignEnvironment(),
    credentialsPresent: docusignCredentialsPresent(),
    apiVersion: 'eSignature REST v2.1',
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

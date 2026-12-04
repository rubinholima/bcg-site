import { createSign } from 'crypto';
import { readFileSync } from 'fs';

export type DocusignEnvironmentName = 'development' | 'production';

const DEMO_OAUTH = 'account-d.docusign.com';
const PROD_OAUTH = 'account.docusign.com';
const DEMO_BASE = 'https://demo.docusign.net/restapi';
const DEFAULT_REDIRECT = 'https://bostoncitygroup.biz/api/docusign/callback';

export function docusignEnabled(): boolean {
  return (process.env.DOCUSIGN_ENABLED || '').trim().toLowerCase() === 'true';
}

export function docusignEnvironment(): DocusignEnvironmentName {
  return (process.env.DOCUSIGN_ENVIRONMENT || '').trim().toLowerCase() === 'production' ? 'production' : 'development';
}

export function docusignOAuthHost(): string {
  const configured = (process.env.DOCUSIGN_OAUTH_BASE_PATH || process.env.DOCUSIGN_OAUTH_BASE || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (configured) return configured;
  return docusignEnvironment() === 'production' ? PROD_OAUTH : DEMO_OAUTH;
}

export function docusignBasePath(): string {
  const configured = (process.env.DOCUSIGN_BASE_PATH || process.env.DOCUSIGN_BASE_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  return docusignEnvironment() === 'development' ? DEMO_BASE : '';
}

export function docusignRedirectUri(): string {
  return (process.env.DOCUSIGN_REDIRECT_URI || DEFAULT_REDIRECT).trim();
}

export function docusignPrivateKeyStatus(): { configured: boolean; error: string | null } {
  const loaded = loadPrivateKey();
  return { configured: Boolean(loaded.pem), error: loaded.error };
}

export function docusignCredentialsPresent(): boolean {
  return Boolean(
    process.env.DOCUSIGN_INTEGRATION_KEY?.trim() &&
      process.env.DOCUSIGN_USER_ID?.trim() &&
      process.env.DOCUSIGN_ACCOUNT_ID?.trim() &&
      docusignPrivateKeyStatus().configured,
  );
}

export function docusignConnectConfigured(): boolean {
  return Boolean(process.env.DOCUSIGN_CONNECT_HMAC_SECRET?.trim());
}

export function docusignConsentUrl(): string | null {
  const clientId = process.env.DOCUSIGN_INTEGRATION_KEY?.trim();
  if (!clientId) return null;
  const params = new URLSearchParams({
    response_type: 'code',
    scope: 'signature impersonation',
    client_id: clientId,
    redirect_uri: docusignRedirectUri(),
  });
  return `https://${docusignOAuthHost()}/oauth/auth?${params.toString()}`;
}

export function docusignTokenEndpoint(): string {
  return `https://${docusignOAuthHost()}/oauth/token`;
}

export function docusignUserInfoEndpoint(): string {
  return `https://${docusignOAuthHost()}/oauth/userinfo`;
}

export function validateDiscoveredAccount(
  account: { account_id?: string; base_uri?: string },
  environment: DocusignEnvironmentName,
): string | null {
  const expected = process.env.DOCUSIGN_ACCOUNT_ID?.trim();
  if (!expected || account.account_id !== expected) return 'A conta retornada não é a conta configurada.';
  const base = account.base_uri ?? '';
  if (environment === 'development' && !base.includes('demo.docusign.net')) {
    return 'A conta não pertence ao ambiente de desenvolvimento.';
  }
  if (environment === 'production' && base.includes('demo.docusign.net')) {
    return 'A conta de demonstração não corresponde ao ambiente de produção.';
  }
  return null;
}

export function sanitizeDocusignError(error: string | undefined): string {
  if (error === 'consent_required') return 'O consentimento do usuário ainda não foi concedido.';
  if (error === 'invalid_grant') return 'A autenticação JWT foi recusada.';
  if (error === 'invalid_client') return 'A chave de integração não foi aceita.';
  return 'Falha ao conectar com a DocuSign.';
}

export function buildDocuSignAssertion(): string | null {
  const key = loadPrivateKey().pem;
  const integrationKey = process.env.DOCUSIGN_INTEGRATION_KEY?.trim();
  const userId = process.env.DOCUSIGN_USER_ID?.trim();
  if (!key || !integrationKey || !userId) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: integrationKey,
    sub: userId,
    aud: docusignOAuthHost(),
    iat: now,
    exp: now + 3600,
    scope: 'signature impersonation',
  };
  return signRs256(payload, key);
}

export function signRs256(payload: Record<string, unknown>, privateKey: string): string {
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = base64Url(JSON.stringify(payload));
  const signature = createSign('RSA-SHA256').update(`${header}.${body}`).sign(privateKey);
  return `${header}.${body}.${base64Url(signature)}`;
}

function loadPrivateKey(): { pem: string | null; error: string | null } {
  const path = process.env.DOCUSIGN_PRIVATE_KEY_PATH?.trim();
  if (path) {
    try {
      const pem = normalizePem(readFileSync(path, 'utf8'));
      if (!pem.includes('PRIVATE KEY')) return { pem: null, error: 'A chave privada não está em formato PEM.' };
      return { pem, error: null };
    } catch {
      return { pem: null, error: 'Arquivo da chave privada não encontrado.' };
    }
  }
  const inline = process.env.DOCUSIGN_RSA_PRIVATE_KEY?.trim();
  if (!inline) return { pem: null, error: 'A chave privada não está configurada.' };
  const pem = normalizePem(inline);
  if (!pem.includes('PRIVATE KEY')) return { pem: null, error: 'A chave privada não está em formato PEM.' };
  return { pem, error: null };
}

function normalizePem(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}

function base64Url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

export function accountIdSuffix(): string | null {
  const accountId = process.env.DOCUSIGN_ACCOUNT_ID?.trim();
  if (!accountId || accountId.length < 4) return null;
  return accountId.slice(-4);
}

import { Injectable } from '@nestjs/common';
import {
  accountIdSuffix,
  buildDocuSignAssertion,
  docusignBasePath,
  docusignConnectConfigured,
  docusignConsentUrl,
  docusignCredentialsPresent,
  docusignEnabled,
  docusignEnvironment,
  docusignPrivateKeyStatus,
  docusignTokenEndpoint,
  docusignUserInfoEndpoint,
  sanitizeDocusignError,
  validateDiscoveredAccount,
} from './docusign-config.util';

type ConnectionState = {
  accountName: string | null;
  consentGranted: boolean | null;
  lastSuccessAt: string | null;
  lastError: string | null;
};

type CachedToken = { token: string; expiresAt: number };

@Injectable()
export class DocusignAuthService {
  private state: ConnectionState = { accountName: null, consentGranted: null, lastSuccessAt: null, lastError: null };
  private cache: CachedToken | null = null;

  adminStatus() {
    const key = docusignPrivateKeyStatus();
    return {
      enabled: docusignEnabled(),
      environment: docusignEnvironment(),
      sendEnabled: false,
      credentialsPresent: docusignCredentialsPresent(),
      connectConfigured: docusignConnectConfigured(),
      privateKeyConfigured: key.configured,
      accountConfigured: Boolean(process.env.DOCUSIGN_ACCOUNT_ID?.trim()),
      accountIdSuffix: accountIdSuffix(),
      accountName: this.state.accountName,
      basePath: docusignBasePath() || null,
      consentUrl: docusignConsentUrl(),
      consentGranted: this.state.consentGranted,
      lastSuccessAt: this.state.lastSuccessAt,
      lastError: this.state.lastError ?? key.error,
      sharedWithTenants: false,
    };
  }

  async testConnection() {
    if (!docusignEnabled()) {
      this.state.lastError = 'A integração DocuSign está desligada.';
      return this.adminStatus();
    }
    if (docusignEnvironment() !== 'development') {
      this.state.lastError = 'A validação não usa a conta de produção.';
      return this.adminStatus();
    }
    try {
      const token = await this.requestToken(true);
      const info = await this.userInfo(token);
      const accounts = Array.isArray(info.accounts) ? info.accounts : [];
      const account = accounts.find((item) => item.account_id === process.env.DOCUSIGN_ACCOUNT_ID?.trim()) ?? accounts[0];
      const invalid = account ? validateDiscoveredAccount(account, 'development') : 'A conta retornada não é a conta configurada.';
      if (invalid || !account) {
        this.state.consentGranted = true;
        this.state.lastError = invalid;
        this.state.accountName = null;
        return this.adminStatus();
      }
      this.state = {
        accountName: account.account_name?.trim() || null,
        consentGranted: true,
        lastSuccessAt: new Date().toISOString(),
        lastError: null,
      };
    } catch (error) {
      const known = error instanceof Error ? error.message : '';
      this.state.lastError = /eyJ|BEGIN |access_token|PRIVATE KEY/i.test(known) || known.length > 180 || !known
        ? 'Falha ao conectar com a DocuSign.'
        : known;
      if (known.startsWith('O consentimento')) this.state.consentGranted = false;
    }
    return this.adminStatus();
  }

  private async requestToken(force: boolean): Promise<string> {
    if (!force && this.cache && this.cache.expiresAt > Date.now() + 120_000) return this.cache.token;
    const assertion = buildDocuSignAssertion();
    if (!assertion) throw new Error(docusignPrivateKeyStatus().error || 'A chave privada não está configurada.');
    const response = await fetch(docusignTokenEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (!response.ok || !body.access_token) {
      throw new Error(sanitizeDocusignError(body.error));
    }
    const expiresIn = Number(body.expires_in) || 3600;
    this.cache = { token: body.access_token, expiresAt: Date.now() + expiresIn * 1000 };
    return body.access_token;
  }

  private async userInfo(token: string): Promise<{ accounts?: Array<{ account_id?: string; account_name?: string; base_uri?: string }> }> {
    const response = await fetch(docusignUserInfoEndpoint(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error('Falha ao conectar com a DocuSign.');
    return (await response.json()) as { accounts?: Array<{ account_id?: string; account_name?: string; base_uri?: string }> };
  }
}

import { createVerify, generateKeyPairSync } from 'crypto';
import { readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { convertDocxToPdf, libreOfficeConvertArgs, libreOfficeInstallCommand } from './contract-pdf-convert.util';
import { writeZip } from './contract-docx.util';
import {
  buildDocuSignAssertion,
  docusignBasePath,
  docusignOAuthHost,
  docusignPrivateKeyStatus,
  docusignTokenEndpoint,
  sanitizeDocusignError,
  validateDiscoveredAccount,
} from './docusign-config.util';

describe('DocuSign', () => {
  const keys = [
    'DOCUSIGN_ENVIRONMENT',
    'DOCUSIGN_OAUTH_BASE_PATH',
    'DOCUSIGN_OAUTH_BASE',
    'DOCUSIGN_BASE_PATH',
    'DOCUSIGN_BASE_URL',
    'DOCUSIGN_RSA_PRIVATE_KEY',
    'DOCUSIGN_PRIVATE_KEY_PATH',
    'DOCUSIGN_INTEGRATION_KEY',
    'DOCUSIGN_USER_ID',
    'DOCUSIGN_ACCOUNT_ID',
  ];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

  afterEach(() => {
    for (const key of keys) {
      if (previous[key] == null) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it('resolve o ambiente de demonstração e os nomes antigos', () => {
    for (const key of keys) delete process.env[key];
    expect(docusignOAuthHost()).toBe('account-d.docusign.com');
    expect(docusignBasePath()).toBe('https://demo.docusign.net/restapi');
    expect(docusignTokenEndpoint()).toBe('https://account-d.docusign.com/oauth/token');
    process.env.DOCUSIGN_OAUTH_BASE = 'account-d.docusign.com';
    process.env.DOCUSIGN_BASE_URL = 'https://demo.docusign.net/restapi';
    expect(docusignOAuthHost()).toBe('account-d.docusign.com');
    expect(docusignBasePath()).toBe('https://demo.docusign.net/restapi');
  });

  it('assina o JWT de consentimento sem devolver a chave', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.DOCUSIGN_RSA_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    process.env.DOCUSIGN_INTEGRATION_KEY = 'integration-test';
    process.env.DOCUSIGN_USER_ID = 'user-test';
    delete process.env.DOCUSIGN_PRIVATE_KEY_PATH;
    const assertion = buildDocuSignAssertion();
    expect(assertion).toBeTruthy();
    expect(assertion).not.toContain('PRIVATE');
    const [header, body, signature] = assertion!.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as { iss: string; sub: string; aud: string; scope: string };
    expect(claims).toMatchObject({
      iss: 'integration-test',
      sub: 'user-test',
      aud: 'account-d.docusign.com',
      scope: 'signature impersonation',
    });
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toMatchObject({ alg: 'RS256' });
    expect(createVerify('RSA-SHA256').update(`${header}.${body}`).verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('valida a conta descoberta e esconde o caminho da chave', () => {
    process.env.DOCUSIGN_ACCOUNT_ID = 'account-1';
    expect(validateDiscoveredAccount({ account_id: 'account-1', base_uri: 'https://www.docusign.net' }, 'development')).toMatch(/desenvolvimento/);
    expect(validateDiscoveredAccount({ account_id: 'other', base_uri: 'https://demo.docusign.net' }, 'development')).toMatch(/configurada/);
    expect(sanitizeDocusignError('consent_required')).toMatch(/consentimento/);
    process.env.DOCUSIGN_PRIVATE_KEY_PATH = join(tmpdir(), 'bcg-chave-inexistente.pem');
    delete process.env.DOCUSIGN_RSA_PRIVATE_KEY;
    const status = docusignPrivateKeyStatus();
    expect(status.configured).toBe(false);
    expect(status.error).toBe('Arquivo da chave privada não encontrado.');
    expect(status.error).not.toContain('bcg-chave');
  });
});

describe('DOCX para PDF', () => {
  it('isola a conversão e informa o pacote de produção', () => {
    const args = libreOfficeConvertArgs('file:///tmp/bcg-profile', '/tmp/bcg-out', '/tmp/bcg-out/contrato.docx');
    expect(args).toEqual(expect.arrayContaining(['--headless', '--convert-to', 'pdf', '--outdir', '/tmp/bcg-out']));
    expect(libreOfficeInstallCommand()).toContain('libreoffice-writer');
  });

  it('remove o temporário quando o conversor não existe', async () => {
    const before = readdirSync(tmpdir()).filter((name) => name.startsWith('bcg-contract-'));
    process.env.SOFFICE_PATH = join(tmpdir(), 'soffice-inexistente.exe');
    const docx = writeZip([{ name: 'word/document.xml', data: Buffer.from('<w:document><w:t>Contrato</w:t></w:document>') }]);
    try {
      await expect(convertDocxToPdf(docx)).rejects.toThrow(/indisponível/);
      const after = readdirSync(tmpdir()).filter((name) => name.startsWith('bcg-contract-'));
      expect(after).toEqual(before);
    } finally {
      delete process.env.SOFFICE_PATH;
    }
  });
});

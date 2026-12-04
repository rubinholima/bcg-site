import { createHash } from 'crypto';
import { spawn } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

const CONVERT_TIMEOUT_MS = 60_000;

export function libreOfficeInstallCommand(): string {
  return 'sudo apt-get update && sudo apt-get install -y libreoffice-writer';
}

export function libreOfficeConvertArgs(profileUri: string, outdir: string, input: string): string[] {
  return [
    `--env:UserInstallation=${profileUri}`,
    '--headless',
    '--nologo',
    '--nofirststartwizard',
    '--convert-to',
    'pdf',
    '--outdir',
    outdir,
    input,
  ];
}

export function sofficeBinary(): string {
  return process.env.SOFFICE_PATH?.trim() || 'soffice';
}

export async function convertDocxToPdf(docx: Buffer): Promise<{ pdf: Buffer; hash: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'bcg-contract-'));
  const input = join(dir, 'contrato.docx');
  const profile = join(dir, 'profile');
  try {
    await writeFile(input, docx, { mode: 0o600 });
    await runSoffice(dir, profile, input);
    const pdf = await readFile(join(dir, 'contrato.pdf'));
    if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      throw new Error('A conversão não gerou um PDF.');
    }
    return { pdf, hash: createHash('sha256').update(pdf).digest('hex') };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'A conversão não gerou um PDF.' || message.startsWith('Conversão DOCX')) throw error;
    throw new Error('Conversão DOCX para PDF indisponível.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function runSoffice(dir: string, profile: string, input: string): Promise<void> {
  const profileUri = profile.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:');
  return new Promise((resolve, reject) => {
    const child = spawn(sofficeBinary(), libreOfficeConvertArgs(`file://${profileUri}`, dir, input), {
      cwd: dir,
      windowsHide: true,
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Conversão DOCX para PDF excedeu o tempo limite.'));
    }, CONVERT_TIMEOUT_MS);
    child.on('error', () => {
      clearTimeout(timer);
      reject(new Error('Conversão DOCX para PDF indisponível.'));
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error('Conversão DOCX para PDF falhou.'));
    });
  });
}

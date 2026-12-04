/** Nome original do arquivo no upload. A chave interna continua sendo UUID. */

const UUID_FILE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i;

export function isOpaqueStorageFilename(name: string | null | undefined): boolean {
  if (!name) return false;
  const base = name.trim().split(/[/\\]/).pop() ?? '';
  return UUID_FILE.test(base);
}

/** Busboy/multer entrega o nome em latin1. Repara só quando o resultado é UTF-8 válido. */
export function repairUploadFilename(originalname: string): string {
  const trimmed = originalname.trim();
  if (!/[\u0080-\u00ff]/.test(trimmed)) return trimmed;
  const repaired = Buffer.from(trimmed, 'latin1').toString('utf8');
  if (!repaired || repaired.includes('\uFFFD')) return trimmed;
  return repaired;
}

/**
 * Nome para exibir e gravar. Mantém espaços, acentos e a extensão.
 * Não inventa nome quando o original não veio.
 */
export function displayNameFromUploadFilename(
  originalname: string | undefined,
): string | null {
  if (!originalname || typeof originalname !== 'string') return null;
  const repaired = repairUploadFilename(originalname);
  const last = repaired.split(/[/\\]/).pop() ?? '';
  const cleaned = last.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return null;
  return cleaned.slice(0, 180);
}

export function contentDispositionAttachment(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '') || 'arquivo';
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Nome original do arquivo no upload. A chave interna continua sendo UUID. */

const UUID_FILE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\.[a-z0-9]+)?$/i;

export function isOpaqueStorageFilename(name: string | null | undefined): boolean {
  if (!name) return false;
  const base = name.trim().split(/[/\\]/).pop() ?? "";
  return UUID_FILE.test(base);
}

export function repairUploadFilename(originalname: string): string {
  const trimmed = originalname.trim();
  if (!/[\u0080-\u00ff]/.test(trimmed)) return trimmed;
  try {
    const bytes = Uint8Array.from(trimmed, (ch) => ch.charCodeAt(0) & 0xff);
    const repaired = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return repaired || trimmed;
  } catch {
    return trimmed;
  }
}

export function displayNameFromUploadFilename(originalname: string | undefined): string | null {
  if (!originalname || typeof originalname !== "string") return null;
  const repaired = repairUploadFilename(originalname);
  const last = repaired.split(/[/\\]/).pop() ?? "";
  const cleaned = last.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return null;
  return cleaned.slice(0, 180);
}

/** Pastas em media/{folder}/ — biblioteca compartilhada (site, BCG TV, editor). */
export const SHARED_MEDIA_FOLDER_SEGMENTS = new Set([
  'hero',
  'hero_compact',
  'section_bg',
  'backgrounds',
  'card',
  'cta',
  'gallery',
  'custom',
  'bcg_tv',
  'hino',
  'patrocinadores',
  'competitions',
  'escudos_competicoes',
]);

/** Pastas sensíveis — exigem tenant (meta, path ou relação no banco); sem classificação = negado. */
export const PRIVATE_MEDIA_FOLDER_SEGMENTS = new Set([
  'rh',
  'rh_documentos',
  'patrimonio',
  'logistica_comprovantes',
  'futebol_treinadores',
  'jogadores',
  'jogadores_apoio',
  'jogadores-documentos',
  'cadastro-convite',
  'psicologia_apoio',
  'comissao',
  'medico',
  'psicologia',
  'imprensa_docs',
  'imprensa',
]);

/** sizeKey do POST /media que grava tenantId em MediaMeta (quando aplicável). */
export const TENANT_SCOPED_UPLOAD_SIZE_KEYS = PRIVATE_MEDIA_FOLDER_SEGMENTS;

const SHARED_LOGO_PREFIXES = [
  'logos/group/',
  'logos/clubes-adv/',
  'logos/external/',
  'logos/competitions/',
];

export function normalizeStorageKey(key: string): string {
  return key
    .trim()
    .replace(/^\/+/, '')
    .replace(/\\/g, '/')
    .replace(/\.\./g, '');
}

export function mediaFolderSegment(key: string): string | null {
  const k = normalizeStorageKey(key);
  if (!k.startsWith('media/')) return null;
  const parts = k.split('/');
  return parts[1]?.toLowerCase() ?? null;
}

export function isSharedLogoKey(key: string): boolean {
  const k = normalizeStorageKey(key).toLowerCase();
  return SHARED_LOGO_PREFIXES.some((p) => k.startsWith(p));
}

export function isSharedMediaFolderKey(key: string): boolean {
  const seg = mediaFolderSegment(key);
  return seg !== null && SHARED_MEDIA_FOLDER_SEGMENTS.has(seg);
}

export function isPrivateMediaFolderKey(key: string): boolean {
  const seg = mediaFolderSegment(key);
  return seg !== null && PRIVATE_MEDIA_FOLDER_SEGMENTS.has(seg);
}

/** O serviço S3 também atende outros domínios privados. A biblioteca nunca os gerencia. */
export function isLibraryKey(key: string): boolean {
  return /^(media|logos)\/[\s\S]+$/.test(key) && key === normalizeStorageKey(key)
    && !key.split('/').some(part => !part || part === '.' || /[\x00-\x1f%?#]/.test(part));
}

/** Chaves que o site público pode streamar em GET /public/media (sem auth). */
export function isPublicWebsiteStreamKey(key: string): boolean {
  const k = normalizeStorageKey(key);
  if (!isLibraryKey(k)) return false;
  if (isPrivateMediaFolderKey(k)) return false;
  return true;
}

export function requiresTenantIdOnUpload(sizeKey: string): boolean {
  return TENANT_SCOPED_UPLOAD_SIZE_KEYS.has(sizeKey.toLowerCase());
}
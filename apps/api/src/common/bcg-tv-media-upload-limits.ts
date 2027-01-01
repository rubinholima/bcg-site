/** Vídeo individual BCG TV — 30 MiB (mebibytes, 1024²). */
export const BCG_TV_VIDEO_MAX_BYTES = 30 * 1024 * 1024;

/** Teto do multipart na rota /media (arquivo + campos) — alinhado ao proxy Next/Nginx. */
export const BCG_TV_MEDIA_MULTIPART_MAX_BYTES = 35 * 1024 * 1024;

export const BCG_TV_VIDEO_MAX_MESSAGE =
  'O vídeo excede o limite de 30 MiB por arquivo.';

/** O upload de treinadores também aceita outros tipos MIME de vídeo. */
export function isDashboardVideoUpload(
  mimetype: string,
  originalname?: string,
): boolean {
  const mime = (mimetype ?? '').toLowerCase();
  return mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|avi|wmv|mpeg|mpg|ogv|3gp|ts)$/i.test(originalname?.trim() ?? '');
}

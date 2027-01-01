/** Vídeo individual BCG TV — 30 MiB (mebibytes, 1024²). */
export const BCG_TV_VIDEO_MAX_BYTES = 30 * 1024 * 1024;

/** Teto do multipart na rota /media (arquivo + campos) — alinhado ao proxy Next/Nginx. */
export const BCG_TV_MEDIA_MULTIPART_MAX_BYTES = 35 * 1024 * 1024;

export const BCG_TV_VIDEO_MAX_MESSAGE =
  'O vídeo excede o limite de 30 MB por arquivo.';

/** Vídeo MP4/WebM/MOV — qualquer pasta do /media (BCG TV, treinadores, etc.). */
export function isDashboardVideoUpload(
  mimetype: string,
  originalname?: string,
): boolean {
  const mime = (mimetype ?? '').toLowerCase();
  if (mime === 'video/mp4' || mime === 'video/webm' || mime === 'video/quicktime') {
    return true;
  }
  return /\.(mp4|webm|mov)$/i.test(originalname ?? '');
}

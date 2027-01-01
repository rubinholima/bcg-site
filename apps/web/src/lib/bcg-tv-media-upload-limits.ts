/** Vídeo individual BCG TV — 30 MiB. */
export const BCG_TV_VIDEO_MAX_BYTES = 30 * 1024 * 1024;

export const BCG_TV_VIDEO_MAX_HINT = "Tamanho máximo permitido: 30 MiB por vídeo.";

export const BCG_TV_VIDEO_MAX_MESSAGE =
  "O vídeo excede o limite de 30 MiB por arquivo.";

/** Só afeta o POST /media. Documentos e imagens conservam o limite do formulário. */
export function exceedsMediaVideoLimit(file: File): boolean {
  return file.size > BCG_TV_VIDEO_MAX_BYTES &&
    (file.type.toLowerCase().startsWith("video/") || /\.(mp4|webm|mov|m4v|mkv|avi|wmv|mpeg|mpg|ogv|3gp|ts)$/i.test(file.name.trim()));
}

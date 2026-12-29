const BCG_GROUP_LOGO_PATH = "/bcg-logo.png";
const DEFAULT_ORIGIN = "https://www.bostoncitygroup.biz";

function mediaOrigin(fallback: string): string {
  if (typeof process !== "undefined") {
    const fromEnv =
      process.env.PUBLIC_MEDIA_ORIGIN?.trim() ||
      process.env.NEXT_PUBLIC_MEDIA_ORIGIN?.trim();
    if (fromEnv) return fromEnv.replace(/\/$/, "");
  }
  return fallback.replace(/\/$/, "");
}

function isAllowedPublicMediaKey(key: string): boolean {
  const k = key.trim().toLowerCase();
  return k.startsWith("logos/") || k.startsWith("media/");
}

/** Alinhado a `mediaKeyFromStoredUrl` / `resolvePublicMediaUrl` da API. */
function publicMediaKeyFromStored(url: string): string | null {
  const t = url.trim();
  if (!t) return null;
  if (t.includes("media-asset") && t.includes("key=")) {
    try {
      const qIdx = t.indexOf("?");
      const query = qIdx >= 0 ? t.slice(qIdx) : "";
      const params = new URLSearchParams(query.startsWith("?") ? query : `?${query}`);
      const key = params.get("key");
      if (key) {
        const decoded = decodeURIComponent(key).trim();
        if (isAllowedPublicMediaKey(decoded)) return decoded;
      }
    } catch {
      /* continua */
    }
  }
  if (/amazonaws\.com/i.test(t)) {
    const lower = t.toLowerCase();
    const logosIdx = lower.indexOf("logos/");
    if (logosIdx >= 0) return t.slice(logosIdx).split(/[?#]/)[0] ?? null;
    const mediaIdx = lower.indexOf("media/");
    if (mediaIdx >= 0) return t.slice(mediaIdx).split(/[?#]/)[0] ?? null;
  }
  if (/^https?:\/\//i.test(t)) {
    try {
      const u = new URL(t);
      const host = u.hostname.toLowerCase();
      if (host === "www.bostoncitygroup.biz" || host === "bostoncitygroup.biz") {
        const k = u.pathname.replace(/^\/+/, "");
        return k && isAllowedPublicMediaKey(k) ? k : null;
      }
      const mo = mediaOrigin(DEFAULT_ORIGIN);
      if (mo.startsWith("http")) {
        try {
          const oh = new URL(mo).hostname.toLowerCase();
          if (oh && host === oh) {
            const k = u.pathname.replace(/^\/+/, "");
            return k && isAllowedPublicMediaKey(k) ? k : null;
          }
        } catch {
          /* continua */
        }
      }
    } catch {
      /* continua */
    }
  }
  if (t.startsWith("/")) {
    const k = t.replace(/^\/+/, "");
    return k && isAllowedPublicMediaKey(k) ? k : null;
  }
  if (!t.includes("://")) {
    const k = t.replace(/^\/+/, "");
    if (isAllowedPublicMediaKey(k)) return k;
  }
  return null;
}

export function reportLogoUrlForPrint(
  tenantLogo: string | null | undefined,
  allClubs: boolean,
): string | null | undefined {
  if (allClubs) return BCG_GROUP_LOGO_PATH;
  return tenantLogo ?? null;
}

/** URL absoluta para iframe / PDF (sem depender de window). */
export function resolveLogoUrlForPrint(
  logoUrl: string | null | undefined,
  origin = DEFAULT_ORIGIN,
): string {
  if (!logoUrl) return "";
  const raw = logoUrl.trim();
  if (raw.startsWith("data:") || raw.startsWith("blob:")) return raw;

  const base = mediaOrigin(origin);
  const key = publicMediaKeyFromStored(raw);
  if (key) return `${base}/${key}`;

  if (/^https?:\/\//i.test(raw)) return raw;

  if (raw.startsWith("/")) return `${base}${raw}`;

  const pathish = raw.replace(/^\/+/, "");
  if (isAllowedPublicMediaKey(pathish)) return `${base}/${pathish}`;

  return "";
}

/** Logo institucional padrão (mesma origem absoluta usada quando o clube não tem URL). */
export function institutionalFallbackLogoUrl(origin = DEFAULT_ORIGIN): string {
  return resolveLogoUrlForPrint(BCG_GROUP_LOGO_PATH, origin);
}
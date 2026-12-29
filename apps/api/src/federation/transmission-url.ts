// Critério único para links cadastrados, importados e registros antigos.
export function validateTransmissionUrl(link: string): string {
  const invalid = new Error('Informe um link HTTPS individual de reprodução autorizado.');
  if (typeof link !== 'string') throw invalid;
  let url: URL;
  try { url = new URL(link.trim()); } catch { throw invalid; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw invalid;
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1]
      : url.pathname === '/watch' ? url.searchParams.get('v')
      : /^\/(?:embed|live)\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id)) throw invalid;
    return 'https://www.youtube.com/watch?v=' + id;
  }
  if (['playplus.com', 'record.r7.com', 'r7.com'].includes(host) &&
      /^\/(?:play|player|watch|live|ao-vivo|videos?)\/[\w-]+(?:\/[\w-]+)*\/?$/i.test(url.pathname)) {
    return url.href;
  }
  throw invalid;
}

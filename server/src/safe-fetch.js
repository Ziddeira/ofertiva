// Baixa a imagem de uma oferta com proteções: só https, sem endereços internos, até 5 MB, só imagens.
import {lookup} from 'node:dns/promises';
import net from 'node:net';

const MAX_BYTES = 5 * 1024 * 1024;

export function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') ||
    (v6.startsWith('::ffff:') && isPrivate(v6.slice(7)));
}

export async function fetchImage(rawUrl, redirects = 0) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('Link da imagem inválido.');
  }
  if (url.protocol !== 'https:') throw new Error('A imagem precisa usar https.');

  const addresses = await lookup(url.hostname, {all: true});
  if (!addresses.length || addresses.some(a => isPrivate(a.address))) {
    throw new Error('Endereço da imagem não permitido.');
  }

  const response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(10000)});
  if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
    if (redirects >= 3) throw new Error('Redirecionamentos demais na imagem.');
    return fetchImage(new URL(response.headers.get('location'), url).href, redirects + 1);
  }
  if (!response.ok) throw new Error(`Imagem indisponível (HTTP ${response.status}).`);

  const type = response.headers.get('content-type') || '';
  if (!type.startsWith('image/')) throw new Error('O link não aponta para uma imagem.');
  if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('Imagem maior que 5 MB.');

  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > MAX_BYTES) throw new Error('Imagem maior que 5 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

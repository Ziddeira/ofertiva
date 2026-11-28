// Troca links de marketplace em um texto pelos links de afiliado do usuário.
// Abre links encurtados (amzn.to, s.shopee…) para descobrir o produto, com as mesmas proteções do download de imagem.
import {lookup} from 'node:dns/promises';
import {isPrivate} from './safe-fetch.js';
import * as shopee from './shopee.js';

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+|\b(?:amzn\.to|a\.co|s\.shopee\.com\.br|shp\.ee|shope\.ee|mercadolivre\.com\/sec|magalu\.com)\/[^\s<>"'`]+/gi;
const INVITE_RE = /(chat\.whatsapp\.com|wa\.me\/|whatsapp\.com\/channel|t\.me\/|telegram\.me\/)/i;

export const HOSTS = {
  amazon: /(^|\.)(amazon\.com\.br|amzn\.to|a\.co|amzn\.com)$/,
  magalu: /(^|\.)(magazineluiza\.com\.br|magazinevoce\.com\.br|magalu\.com)$/,
  shopee: /(^|\.)(shopee\.com\.br|shp\.ee|shope\.ee)$/,
  mercadolivre: /(^|\.)(mercadolivre\.com\.br|mercadolivre\.com|mercadolibre\.com|meli\.la)$/
};
// Domínios que só redirecionam (precisam ser abertos para achar o produto)
const LABELS = {amazon: 'Amazon', magalu: 'Magalu', shopee: 'Shopee', mercadolivre: 'Mercado Livre'};
const SHORT = /^(amzn\.to|a\.co|s\.shopee\.com\.br|shp\.ee|shope\.ee|mercadolivre\.com|meli\.la|magalu\.com|divulgador\.magalu\.com)$/;

export function marketplaceOf(url) {
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  return Object.keys(HOSTS).find(k => HOSTS[k].test(host)) || null;
}

const trimUrl = raw => raw.replace(/[)\].,;:!?*_~'"]+$/, '');

export function findUrls(text) {
  return [...new Set((String(text).match(URL_RE) || []).map(trimUrl))];
}

// Segue redirecionamentos com segurança (sem endereços internos, até 6 saltos)
export async function resolveUrl(raw) {
  let url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
  for (let hop = 0; hop < 6; hop += 1) {
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (!SHORT.test(host) || (host === 'mercadolivre.com' && !url.pathname.startsWith('/sec/'))) return url;
    const addresses = await lookup(url.hostname, {all: true});
    if (!addresses.length || addresses.some(a => isPrivate(a.address))) throw new Error('Endereço não permitido.');
    const response = await fetch(url, {
      redirect: 'manual',
      headers: {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36'},
      signal: AbortSignal.timeout(8000)
    });
    const location = response.headers.get('location');
    response.body?.cancel().catch(() => {});
    if (!location) return url;
    url = new URL(location, url);
  }
  return url;
}

// Converte uma URL já resolvida em link de afiliado do usuário (null = não dá para converter)
export async function convertUrl(url, {accounts, shopeeCred}) {
  const mk = marketplaceOf(url);
  if (mk === 'amazon') {
    if (!accounts.amazon) return null;
    const asin = (url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|d)\/([A-Z0-9]{10})(?:[/?]|$)/i) || [])[1];
    if (asin) return `https://www.amazon.com.br/dp/${asin.toUpperCase()}?tag=${encodeURIComponent(accounts.amazon)}`;
    if (/amazon\.com\.br$/.test(url.hostname)) {
      const clean = new URL(url.href);
      clean.searchParams.delete('tag');
      clean.searchParams.delete('linkCode');
      clean.searchParams.delete('linkId');
      clean.searchParams.set('tag', accounts.amazon);
      return clean.href;
    }
    return null;
  }
  if (mk === 'magalu') {
    if (!accounts.magalu) return null;
    const path = url.pathname.replace(/^\/magazine[^/]+/, '');
    if (/\/p\/[a-z0-9]+/i.test(path)) return `https://www.magazinevoce.com.br/magazine${encodeURIComponent(accounts.magalu)}${path}`;
    return null;
  }
  if (mk === 'shopee') {
    if (!shopeeCred || !/shopee\.com\.br$/.test(url.hostname)) return null;
    return shopee.shortLink(shopeeCred, `${url.origin}${url.pathname}`, 'espelho').catch(() => null);
  }
  return null; // Mercado Livre e outros: sem conversão automática
}

// Reescreve o texto. Regras:
// - remove linhas com convite de grupo/canal
// - todo link de loja precisa ser convertido; se algum não puder, a mensagem é descartada
// - precisa ter ao menos um link convertido
export async function rewriteOffer(text, {accounts, shopeeCred, allowed}) {
  const lines = String(text || '').split('\n').filter(line => !INVITE_RE.test(line));
  let out = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  let converted = 0;
  for (const raw of findUrls(out)) {
    let resolved;
    try {
      resolved = await resolveUrl(raw);
    } catch {
      return {ok: false, reason: `Não consegui abrir o link ${raw.slice(0, 60)}`};
    }
    const mk = marketplaceOf(resolved);
    if (!mk) continue; // link que não é de loja (ex.: site informativo) fica como está
    if (!allowed.includes(mk)) return {ok: false, reason: `Link da loja ${LABELS[mk]} (não marcada neste espelhamento)`};
    const mine = await convertUrl(resolved, {accounts, shopeeCred});
    if (!mine) return {ok: false, reason: mk === 'mercadolivre' ? 'Link do Mercado Livre não pode ser convertido' : `Link da loja ${LABELS[mk]} sem conta de afiliado conectada`};
    out = out.split(raw).join(mine);
    converted += 1;
  }
  if (!converted) return {ok: false, reason: 'Mensagem sem link de loja'};
  return {ok: true, text: out, converted};
}

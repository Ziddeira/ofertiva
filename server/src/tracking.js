// Links curtos para os Relatórios: cada link de loja numa mensagem vira um link da Ofertiva
// (por grupo/canal), que conta o clique e redireciona para o link de afiliado.
import crypto from 'node:crypto';
import {db, must} from './db.js';
import {findUrls, marketplaceOf} from './links.js';

const LINK_BASE = (process.env.LINK_BASE || 'https://ofertiva-wine.vercel.app/r/').replace(/\/?$/, '/');
const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/l/I
// A Amazon Associados não permite esconder o link de associado atrás de outro domínio
const NOT_TRACKED = new Set(['amazon']);
export const BOT_UA = /bot|crawl|spider|preview|whatsapp|telegram|facebookexternalhit|slack|discord|twitter|skype|curl|wget|python|node-fetch|axios|go-http|headless/i;

const storeCache = new Map(); // storeId → {at, track}
const linkCache = new Map(); // code → link (só os mais recentes)
const recentClicks = new Map(); // code|ip → hora (ignora o mesmo clique repetido em 1 min)

function newCode(size = 7) {
  const bytes = crypto.randomBytes(size);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

async function tracksClicks(storeId) {
  const hit = storeCache.get(storeId);
  if (hit && Date.now() - hit.at < 60000) return hit.track;
  const [store] = must(await db.from('stores').select('track_clicks').eq('id', storeId).limit(1));
  const track = !!(store && store.track_clicks);
  storeCache.set(storeId, {at: Date.now(), track});
  return track;
}

export function forgetStore(storeId) {
  storeCache.delete(storeId);
}

// Troca os links de loja do texto por links curtos atribuídos a este destino.
// ctx: {userId, storeId, destinationId, productId, campaignId, mirrorId}
export async function trackText(text, ctx) {
  if (!text || !ctx.storeId || !(await tracksClicks(ctx.storeId))) return text;
  const targets = [];
  for (const raw of findUrls(text)) {
    let url;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    const mk = marketplaceOf(url);
    if (!mk || NOT_TRACKED.has(mk)) continue;
    targets.push({raw, mk});
  }
  if (!targets.length) return text;

  const source = ctx.campaignId ? 'campanha' : ctx.mirrorId ? 'espelho' : 'manual';
  let out = text;
  for (const {raw, mk} of targets) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = newCode();
      const {error} = await db.from('short_links').insert({
        code, user_id: ctx.userId, store_id: ctx.storeId, target_url: raw, marketplace: mk,
        product_id: ctx.productId || null, destination_id: ctx.destinationId || null,
        campaign_id: ctx.campaignId || null, mirror_id: ctx.mirrorId || null, source
      });
      if (!error) {
        out = out.split(raw).join(LINK_BASE + code);
        break;
      }
      if (error.code !== '23505') throw new Error(error.message); // 23505 = código repetido: sorteia outro
    }
  }
  return out;
}

async function findLink(code) {
  if (linkCache.has(code)) return linkCache.get(code);
  const [link] = must(await db.from('short_links')
    .select('id, target_url, store_id, destination_id').eq('code', code).limit(1));
  if (link) {
    if (linkCache.size > 5000) linkCache.delete(linkCache.keys().next().value);
    linkCache.set(code, link);
  }
  return link || null;
}

export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
}

// GET /r/:code → conta o clique (se for uma pessoa) e manda para o link de afiliado
export async function redirect(req, res, code) {
  const link = await findLink(code).catch(() => null);
  let target = null;
  try {
    target = link && /^https?:$/.test(new URL(link.target_url).protocol) ? link.target_url : null;
  } catch {
    target = null;
  }
  if (!target) {
    res.writeHead(404, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
    res.end('<!doctype html><meta charset="utf-8"><title>Link não encontrado</title><p style="font-family:sans-serif">Este link de oferta não existe ou expirou.</p>');
    return;
  }
  res.writeHead(302, {Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
  res.end();

  const ua = String(req.headers['user-agent'] || '');
  if (req.method !== 'GET' || !ua || BOT_UA.test(ua)) return;
  const key = code + '|' + crypto.createHash('sha256').update(clientIp(req)).digest('base64').slice(0, 16);
  const last = recentClicks.get(key);
  if (last && Date.now() - last < 60000) return;
  recentClicks.set(key, Date.now());
  if (recentClicks.size > 20000) recentClicks.clear();
  const {error} = await db.from('clicks').insert({
    short_link_id: link.id, store_id: link.store_id, destination_id: link.destination_id
  });
  if (error) console.error('[clique]', error.message);
}

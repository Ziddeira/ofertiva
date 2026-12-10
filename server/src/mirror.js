// Espelhamento: escuta as mensagens dos grupos de origem e repassa as ofertas com os links do usuário.
import {downloadMediaMessage} from 'baileys';
import {db, must} from './db.js';
import {loadCredential} from './vault.js';
import {rewriteOffer} from './links.js';

const CACHE_MS = 60000;
let cache = {at: 0, byInstance: new Map()};
const chains = new Map(); // mirrorId → fila de processamento (uma mensagem por vez)

async function mirrorsFor(instanceId) {
  if (Date.now() - cache.at > CACHE_MS) {
    const rows = must(await db.from('mirrors').select('*').eq('active', true));
    const byInstance = new Map();
    for (const m of rows) {
      if (!byInstance.has(m.instance_id)) byInstance.set(m.instance_id, []);
      byInstance.get(m.instance_id).push(m);
    }
    cache = {at: Date.now(), byInstance};
  }
  return cache.byInstance.get(instanceId) || [];
}

export function invalidateMirrors() {
  cache.at = 0;
}

// Texto e imagem de uma mensagem do WhatsApp (ignora o resto)
function unwrap(message) {
  let m = message || {};
  // mensagens "efêmeras"/"visualização única" vêm embrulhadas
  for (let i = 0; i < 3; i += 1) {
    const inner = m.ephemeralMessage || m.viewOnceMessage || m.viewOnceMessageV2 || m.documentWithCaptionMessage;
    if (!inner) break;
    m = inner.message || {};
  }
  if (m.conversation) return {text: m.conversation, image: false};
  if (m.extendedTextMessage) return {text: m.extendedTextMessage.text || '', image: false};
  if (m.imageMessage) return {text: m.imageMessage.caption || '', image: true, inner: m};
  return null;
}

async function log(mirror, messageId, status, reason, preview) {
  await db.from('mirror_log').upsert(
    {mirror_id: mirror.id, message_id: messageId, status, reason: reason || null, preview: (preview || '').slice(0, 200)},
    {onConflict: 'mirror_id,message_id', ignoreDuplicates: true});
  const patch = {last_event_at: new Date().toISOString(), last_result: (status === 'forwarded' ? 'Repassada' : reason || status).slice(0, 200)};
  if (status === 'forwarded') patch.forwarded_count = (mirror.forwarded_count || 0) + 1;
  mirror.forwarded_count = patch.forwarded_count ?? mirror.forwarded_count;
  await db.from('mirrors').update(patch).eq('id', mirror.id);
}

async function handleOne(mirror, msg, content, sock, send) {
  const messageId = msg.key.id;
  const already = must(await db.from('mirror_log').select('id').eq('mirror_id', mirror.id).eq('message_id', messageId).limit(1));
  if (already.length) return;

  const accounts = Object.fromEntries(must(await db.from('affiliate_accounts').select('marketplace, identifier')
    .eq('store_id', mirror.store_id)).map(a => [a.marketplace, a.identifier]));
  const shopeeCred = await loadCredential(mirror.store_id, 'shopee').catch(() => null);
  const aliexpressCred = await loadCredential(mirror.store_id, 'aliexpress').catch(() => null);

  const rewritten = await rewriteOffer(content.text, {accounts, shopeeCred, aliexpressCred, allowed: mirror.marketplaces});
  if (!rewritten.ok) {
    await log(mirror, messageId, 'skipped', rewritten.reason, content.text);
    return;
  }

  let imageBuffer = null;
  if (content.image) {
    try {
      imageBuffer = await downloadMediaMessage({key: msg.key, message: content.inner}, 'buffer', {});
    } catch {
      imageBuffer = null; // repassa só o texto
    }
  }

  // Destinos: nunca o próprio grupo de origem (evita loop)
  const destinations = must(await db.from('destinations').select('id, external_id')
    .in('id', mirror.destination_ids).eq('user_id', mirror.user_id));
  const ids = destinations.filter(d => d.external_id !== mirror.source_jid).map(d => d.id);
  if (!ids.length) {
    await log(mirror, messageId, 'skipped', 'Nenhum grupo de destino válido', content.text);
    return;
  }

  try {
    const out = await send(mirror.user_id, {destinationIds: ids, text: rewritten.text, imageBuffer, mirrorId: mirror.id});
    const sent = out.results.filter(r => r.status === 'sent').length;
    await log(mirror, messageId, sent ? 'forwarded' : 'failed', sent ? null : (out.results[0] && out.results[0].error) || 'Falha no envio', rewritten.text);
  } catch (err) {
    await log(mirror, messageId, 'failed', err.message, rewritten.text);
  }
}

// Chamado pelo whatsapp.js a cada mensagem nova recebida
export async function onIncoming(instanceId, sock, msg, send) {
  if (!msg || !msg.key || msg.key.fromMe) return;
  const jid = msg.key.remoteJid || '';
  if (!jid.endsWith('@g.us')) return;
  const mirrors = (await mirrorsFor(instanceId)).filter(m => m.source_jid === jid);
  if (!mirrors.length) return;
  const content = unwrap(msg.message);
  if (!content || !content.text.trim()) return;

  for (const mirror of mirrors) {
    const prev = chains.get(mirror.id) || Promise.resolve();
    const next = prev
      .then(() => handleOne(mirror, msg, content, sock, send))
      .catch(err => console.error('[espelho]', mirror.id, err.message));
    chains.set(mirror.id, next);
  }
}

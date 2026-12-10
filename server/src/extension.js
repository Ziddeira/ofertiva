// API da extensão do Chrome. A extensão usa um token próprio (não a sessão do painel),
// emitido pelo painel logado e guardado aqui só como hash. Cada token vale para uma loja.
import crypto from 'node:crypto';
import {db, must} from './db.js';
import {loadCredential} from './vault.js';
import * as shopee from './shopee.js';
import {convertUrl} from './links.js';

const hash = token => crypto.createHash('sha256').update(token).digest('hex');
const HOSTS = {
  amazon: /(^|\.)amazon\.com\.br$/,
  magalu: /(^|\.)(magazineluiza|magazinevoce)\.com\.br$/,
  shopee: /(^|\.)shopee\.com\.br$/,
  mercadolivre: /(^|\.)(mercadolivre\.com\.br|mercadolivre\.com|mercadolibre\.com)$/,
  aliexpress: /(^|\.)aliexpress\.(com|us)$/,
  kabum: /(^|\.)kabum\.com\.br$/,
  terabyte: /(^|\.)terabyteshop\.com\.br$/
};
const PATTERNS = {amazon: /^[a-z0-9-]{3,}-2\d$/i, magalu: /^[a-z0-9_-]{2,}$/i};

export async function issueToken(userId, storeId) {
  // Um token ativo por loja: o anterior é revogado
  must(await db.from('extension_tokens').update({revoked_at: new Date().toISOString()})
    .eq('user_id', userId).eq('store_id', storeId).is('revoked_at', null));
  const token = 'ofx_' + crypto.randomBytes(32).toString('base64url');
  must(await db.from('extension_tokens').insert({user_id: userId, store_id: storeId, token_hash: hash(token)}));
  return token;
}

export async function revokeTokens(userId) {
  must(await db.from('extension_tokens').update({revoked_at: new Date().toISOString()})
    .eq('user_id', userId).is('revoked_at', null));
}

export async function tokenOwner(header) {
  const token = header && header.startsWith('Extension ') ? header.slice(10).trim() : '';
  if (!/^ofx_[\w-]{40,}$/.test(token)) return null;
  const [row] = must(await db.from('extension_tokens').select('id, user_id, store_id')
    .eq('token_hash', hash(token)).is('revoked_at', null).limit(1));
  if (!row) return null;
  db.from('extension_tokens').update({last_used_at: new Date().toISOString()}).eq('id', row.id).then(() => {});
  const {data: user} = await db.auth.admin.getUserById(row.user_id);
  return {userId: row.user_id, storeId: row.store_id, email: user && user.user ? user.user.email : null};
}

export async function context({userId, storeId, email}) {
  const today = new Date().toISOString().slice(0, 10);
  const [stores, accounts, campaigns, coupons] = await Promise.all([
    db.from('stores').select('id, name').eq('id', storeId).eq('user_id', userId).limit(1),
    db.from('affiliate_accounts').select('marketplace, identifier').eq('store_id', storeId),
    db.from('campaigns').select('id, name, active').eq('store_id', storeId).order('created_at'),
    db.from('coupons').select('marketplace, code, discount, expires_at').eq('store_id', storeId).eq('active', true)
      .or(`expires_at.is.null,expires_at.gte.${today}`).order('created_at', {ascending: false})
  ]);
  return {
    email,
    store: must(stores)[0] || null,
    accounts: Object.fromEntries(must(accounts).map(a => [a.marketplace, a.identifier])),
    campaigns: must(campaigns),
    coupons: must(coupons)
  };
}

export async function saveAccount({userId, storeId}, marketplace, identifier) {
  const value = String(identifier || '').trim().toLowerCase().replace(/^magazine/, '');
  if (!PATTERNS[marketplace] || !PATTERNS[marketplace].test(value)) {
    throw Object.assign(new Error('Conta inválida.'), {status: 400});
  }
  must(await db.from('affiliate_accounts').upsert(
    {user_id: userId, store_id: storeId, marketplace, identifier: value},
    {onConflict: 'store_id,marketplace'}));
  return value;
}

async function affiliateLink(item, accounts, storeId) {
  const url = new URL(item.original_url);
  if (item.marketplace === 'amazon') {
    const asin = (item.external_id || (url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i) || [])[1] || '').toUpperCase();
    return accounts.amazon && /^[A-Z0-9]{10}$/.test(asin) ? `https://www.amazon.com.br/dp/${asin}?tag=${encodeURIComponent(accounts.amazon)}` : null;
  }
  if (item.marketplace === 'magalu') {
    const path = url.pathname.replace(/^\/magazine[^/]+/, '');
    return accounts.magalu && /\/p\/[a-z0-9]+/i.test(path)
      ? `https://www.magazinevoce.com.br/magazine${encodeURIComponent(accounts.magalu)}${path}` : null;
  }
  if (item.marketplace === 'shopee') {
    const cred = await loadCredential(storeId, 'shopee').catch(() => null);
    if (!cred) return null;
    return shopee.shortLink(cred, url.href, 'ofertiva-ext').catch(() => null);
  }
  if (['kabum', 'terabyte', 'aliexpress'].includes(item.marketplace)) {
    const aliexpressCred = item.marketplace === 'aliexpress' ? await loadCredential(storeId, 'aliexpress').catch(() => null) : null;
    return convertUrl(url, {accounts, aliexpressCred});
  }
  // Mercado Livre: só aceita link curto/oficial do ML colado pelo usuário
  if (item.affiliate_url) {
    try {
      const aff = new URL(item.affiliate_url);
      if (aff.protocol === 'https:' && HOSTS.mercadolivre.test(aff.hostname.replace(/^www\./, ''))) return aff.href;
    } catch {
      return null;
    }
  }
  return null;
}

const num = v => (v == null || v === '' || !isFinite(Number(v)) || Number(v) <= 0 ? null : Math.round(Number(v) * 100) / 100);

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object' || !HOSTS[raw.marketplace]) return null;
  let url;
  try {
    url = new URL(String(raw.original_url));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !HOSTS[raw.marketplace].test(url.hostname.replace(/^www\./, ''))) return null;
  let image = null;
  try {
    image = raw.image_url ? new URL(String(raw.image_url)) : null;
  } catch {
    image = null;
  }
  return {
    marketplace: raw.marketplace,
    original_url: url.href.slice(0, 2000),
    external_id: raw.external_id ? String(raw.external_id).slice(0, 60) : null,
    title: String(raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    image_url: image && image.protocol === 'https:' ? image.href.slice(0, 2000) : null,
    price: num(raw.price),
    old_price: num(raw.old_price),
    affiliate_url: raw.affiliate_url ? String(raw.affiliate_url).slice(0, 2000) : null,
    coupon: raw.coupon ? String(raw.coupon).replace(/\s+/g, '').toUpperCase().slice(0, 60) : null,
    free_shipping: raw.free_shipping === true
  };
}

export async function addProducts({userId, storeId}, rawItems, campaignId) {
  if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > 60) {
    throw Object.assign(new Error('Envie de 1 a 60 produtos por vez.'), {status: 400});
  }
  if (campaignId) {
    const owns = must(await db.from('campaigns').select('id').eq('id', campaignId).eq('store_id', storeId).limit(1));
    if (!owns.length) throw Object.assign(new Error('Campanha não encontrada.'), {status: 404});
  }
  const accounts = Object.fromEntries(must(await db.from('affiliate_accounts').select('marketplace, identifier')
    .eq('store_id', storeId)).map(a => [a.marketplace, a.identifier]));

  const results = [];
  for (const raw of rawItems) {
    const item = cleanItem(raw);
    if (!item || !item.title) {
      results.push({title: raw && raw.title, ok: false, error: 'Produto inválido.'});
      continue;
    }
    try {
      const affiliate = await affiliateLink(item, accounts, storeId);
      const row = {
        user_id: userId,
        store_id: storeId,
        marketplace: item.marketplace,
        source: 'extensao',
        external_id: item.external_id,
        original_url: item.original_url,
        affiliate_url: affiliate,
        title: item.title,
        image_url: item.image_url,
        price: item.price,
        old_price: item.old_price,
        coupon: item.coupon,
        free_shipping: item.free_shipping,
        discount_pct: item.price && item.old_price && item.old_price > item.price ? Math.round((1 - item.price / item.old_price) * 100) : null
      };
      let productId = null;
      if (item.external_id) {
        const [found] = must(await db.from('products').select('id').eq('store_id', storeId)
          .eq('marketplace', item.marketplace).eq('external_id', item.external_id).limit(1));
        if (found) productId = found.id;
      }
      if (productId) {
        must(await db.from('products').update(row).eq('id', productId));
      } else {
        productId = must(await db.from('products').insert(row).select('id').single()).id;
      }
      // Sem link de afiliado não entra na fila: publicaria um link que não paga comissão
      let queued = false;
      if (campaignId && affiliate) {
        must(await db.from('campaign_queue').upsert(
          {user_id: userId, campaign_id: campaignId, product_id: productId, status: 'pending', position: Date.now() / 1000},
          {onConflict: 'campaign_id,product_id', ignoreDuplicates: true}));
        queued = true;
      }
      results.push({title: item.title, ok: true, affiliate: Boolean(affiliate), queued});
    } catch (err) {
      results.push({title: item.title, ok: false, error: err.message});
    }
  }
  return {results};
}

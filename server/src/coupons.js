// Cupons captados: roda os leitores das lojas, mantém o catálogo (coupon_catalog) e cuida da
// aprovação de cada loja do usuário (coupon_reviews → coupons → fila da campanha).
import {db, must} from './db.js';
import {SITE_LABELS, SOURCES} from './coupon-sources.js';

export const CAPTURE_EVERY_MS = 3 * 3600000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const status = {}; // site → {ok, count, error, at} da última captura (memória do processo)
let capturing = false;

const fail = (message, code = 400) => Object.assign(new Error(message), {status: code});

// Data (sem hora) no fuso de Brasília, para a coluna coupons.expires_at (date)
const spDate = iso => (iso ? new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Sao_Paulo'}).format(new Date(iso)) : null);
export const todaySp = () => spDate(new Date().toISOString());

async function saveSite(site, items) {
  const now = new Date().toISOString();
  if (items.length) {
    must(await db.from('coupon_catalog').upsert(
      items.map(i => ({...i, source: 'loja', active: true, last_seen_at: now})),
      {onConflict: 'site,code'}));
  }
  // O que sumiu da página da loja deixa de valer (no catálogo e nos cupons aprovados)
  let gone = db.from('coupon_catalog').select('id').eq('site', site).eq('active', true);
  if (items.length) gone = gone.not('code', 'in', `(${items.map(i => `"${i.code.replace(/"/g, '')}"`).join(',')})`);
  const ids = must(await gone).map(r => r.id);
  if (ids.length) await deactivate(ids);
}

async function deactivate(ids) {
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    must(await db.from('coupon_catalog').update({active: false}).in('id', chunk));
    must(await db.from('coupons').update({active: false}).in('catalog_id', chunk));
  }
}

// Roda todos os leitores. Uma loja com erro não apaga os cupons que ela já tinha.
export async function captureAll() {
  if (capturing) return status;
  capturing = true;
  try {
    for (const [site, read] of Object.entries(SOURCES)) {
      try {
        const items = await read();
        // Página respondeu mas sem nenhum cupom: provavelmente mudou de formato. Não desliga nada.
        if (!items.length) throw new Error('Nenhum cupom encontrado na página (o site pode ter mudado).');
        await saveSite(site, items);
        status[site] = {ok: true, count: items.length, error: null, at: new Date().toISOString()};
        console.log(`[cupons] ${site}: ${items.length} cupons`);
      } catch (err) {
        status[site] = {ok: false, count: status[site] ? status[site].count : 0, error: err.message, at: new Date().toISOString()};
        console.error(`[cupons] ${site}:`, err.message);
      }
    }
    // Vencidos saem do ar
    const expired = must(await db.from('coupon_catalog').select('id').eq('active', true).lt('expires_at', new Date().toISOString()));
    if (expired.length) await deactivate(expired.map(r => r.id));
  } finally {
    capturing = false;
  }
  return status;
}

export const captureStatus = () => Object.keys(SOURCES).map(site => ({site, label: SITE_LABELS[site], ...(status[site] || {ok: null, count: 0})}));

const CATALOG_FIELDS = 'id, site, code, title, discount, conditions, url, image_url, starts_at, expires_at, first_seen_at';

// Cupons captados que esta loja do usuário ainda não aprovou nem ignorou
export async function pending(storeId) {
  const [catalog, reviews] = await Promise.all([
    db.from('coupon_catalog').select(CATALOG_FIELDS).eq('active', true).order('first_seen_at', {ascending: false}).limit(500),
    db.from('coupon_reviews').select('catalog_id').eq('store_id', storeId)
  ]);
  const done = new Set(must(reviews).map(r => r.catalog_id));
  return must(catalog).filter(c => !done.has(c.id));
}

// Cupons de um site: os captados (públicos) + os cadastrados pelo usuário naquela loja
const publicCache = new Map(); // site → {at, items}
export async function forSite(site, owner) {
  if (!SITE_LABELS[site]) throw fail('Site sem cupons.');
  let cached = publicCache.get(site);
  if (!cached || Date.now() - cached.at > 5 * 60000) {
    const items = must(await db.from('coupon_catalog').select(CATALOG_FIELDS).eq('site', site).eq('active', true)
      .order('first_seen_at', {ascending: false}).limit(100));
    cached = {at: Date.now(), items};
    publicCache.set(site, cached);
  }
  const now = Date.now();
  let items = cached.items.filter(c => !c.expires_at || new Date(c.expires_at).getTime() > now)
    .map(c => ({...c, catalog_id: c.id, origin: 'loja'}));
  if (!owner) return {site, label: SITE_LABELS[site], items};

  const [mine, reviews] = await Promise.all([
    db.from('coupons').select('id, code, title, discount, url, expires_at, catalog_id').eq('store_id', owner.storeId)
      .eq('marketplace', site).eq('active', true).or(`expires_at.is.null,expires_at.gte.${todaySp()}`),
    db.from('coupon_reviews').select('catalog_id, status').eq('store_id', owner.storeId)
  ]);
  const review = new Map(must(reviews).map(r => [r.catalog_id, r.status]));
  items = items.map(c => ({...c, review: review.get(c.id) || null}));
  const known = new Set(items.map(c => c.code));
  for (const c of must(mine)) {
    if (c.catalog_id || known.has(c.code)) continue;
    items.push({...c, coupon_id: c.id, id: c.id, catalog_id: null, origin: 'meu'});
  }
  return {site, label: SITE_LABELS[site], items};
}

async function couponFromCatalog(userId, storeId, row) {
  const [existing] = must(await db.from('coupons').select('id').eq('store_id', storeId).eq('catalog_id', row.id).limit(1));
  const data = {
    user_id: userId,
    store_id: storeId,
    marketplace: row.site,
    code: row.code,
    title: row.title ? row.title.slice(0, 120) : null,
    discount: row.discount,
    url: row.url,
    expires_at: spDate(row.expires_at),
    conditions: row.conditions,
    catalog_id: row.id,
    active: row.active
  };
  if (existing) {
    must(await db.from('coupons').update(data).eq('id', existing.id));
    return existing.id;
  }
  return must(await db.from('coupons').insert(data).select('id').single()).id;
}

// Aprovar (vira cupom da loja e, se escolher, entra na fila da campanha) ou ignorar.
// Também aceita coupon_ids (cupons já cadastrados) para só colocar na fila.
export async function review({userId, storeId}, {catalogIds = [], couponIds = [], action, campaignId = null}) {
  catalogIds = [...new Set((Array.isArray(catalogIds) ? catalogIds : []).filter(id => UUID.test(id)))];
  couponIds = [...new Set((Array.isArray(couponIds) ? couponIds : []).filter(id => UUID.test(id)))];
  if (!catalogIds.length && !couponIds.length) throw fail('Escolha pelo menos um cupom.');
  if (catalogIds.length + couponIds.length > 100) throw fail('Máximo de 100 cupons por vez.');
  if (!['approve', 'dismiss'].includes(action)) throw fail('Ação inválida.');
  if (campaignId) {
    if (!UUID.test(campaignId)) throw fail('Campanha inválida.');
    const owns = must(await db.from('campaigns').select('id').eq('id', campaignId).eq('store_id', storeId).eq('user_id', userId).limit(1));
    if (!owns.length) throw fail('Campanha não encontrada.', 404);
  }

  const results = [];
  const rows = catalogIds.length ? must(await db.from('coupon_catalog').select('*').in('id', catalogIds)) : [];
  for (const row of rows) {
    try {
      if (action === 'dismiss') {
        must(await db.from('coupon_reviews').upsert(
          {store_id: storeId, catalog_id: row.id, user_id: userId, status: 'dismissed', coupon_id: null, decided_at: new Date().toISOString()},
          {onConflict: 'store_id,catalog_id'}));
        results.push({catalog_id: row.id, code: row.code, ok: true});
        continue;
      }
      if (!row.active) throw new Error('A loja já tirou este cupom do ar.');
      const couponId = await couponFromCatalog(userId, storeId, row);
      must(await db.from('coupon_reviews').upsert(
        {store_id: storeId, catalog_id: row.id, user_id: userId, status: 'approved', coupon_id: couponId, decided_at: new Date().toISOString()},
        {onConflict: 'store_id,catalog_id'}));
      couponIds.push(couponId);
      results.push({catalog_id: row.id, coupon_id: couponId, code: row.code, ok: true});
    } catch (err) {
      results.push({catalog_id: row.id, code: row.code, ok: false, error: err.message});
    }
  }
  for (const id of catalogIds.filter(id => !rows.some(r => r.id === id))) {
    results.push({catalog_id: id, ok: false, error: 'Cupom não encontrado.'});
  }

  if (action === 'approve' && campaignId && couponIds.length) {
    const mine = must(await db.from('coupons').select('id, code, active, expires_at').in('id', [...new Set(couponIds)])
      .eq('store_id', storeId).eq('user_id', userId));
    const today = todaySp();
    for (const c of mine) {
      const r = results.find(x => x.coupon_id === c.id) || results[results.push({coupon_id: c.id, code: c.code, ok: true}) - 1];
      if (!c.active || (c.expires_at && c.expires_at < today)) {
        r.queued = false;
        r.error = 'Cupom vencido ou desativado: não entrou na fila.';
        continue;
      }
      // Reenviar um cupom que já saiu: volta para o fim da fila
      must(await db.from('campaign_queue').upsert(
        {user_id: userId, campaign_id: campaignId, coupon_id: c.id, status: 'pending', error: null, sent_at: null, position: Date.now() / 1000},
        {onConflict: 'campaign_id,coupon_id'}));
      r.queued = true;
    }
  }
  return {results};
}

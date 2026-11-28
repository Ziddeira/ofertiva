// Bot por nicho: busca ofertas na Shopee pelas palavras-chave, aplica os filtros e coloca
// na fila da campanha só produtos que ainda não passaram por ela.
import {db, must} from './db.js';
import {loadCredential} from './vault.js';
import * as shopee from './shopee.js';

const QUEUE_LIMIT = 500;
const PAGES_PER_KEYWORD = 3;

const commissionPct = rate => (rate == null ? 0 : Number(rate) <= 1 ? Number(rate) * 100 : Number(rate));

// Filtros do bot (exportado para testes)
export function passes(item, bot) {
  if (!item.price) return false;
  if (commissionPct(item.commission_rate) < Number(bot.min_commission || 0)) return false;
  if ((item.discount_pct || 0) < Number(bot.min_discount || 0)) return false;
  if (bot.min_price != null && item.price < Number(bot.min_price)) return false;
  if (bot.max_price != null && item.price > Number(bot.max_price)) return false;
  if ((item.sales || 0) < Number(bot.min_sales || 0)) return false;
  return true;
}

async function collect(cred, bot, needed, skip) {
  const found = [];
  const seen = new Set(skip);
  let scanned = 0;
  // Começa por uma palavra-chave diferente a cada rodada, para variar as ofertas
  const start = bot.last_run_at ? Math.floor(new Date(bot.last_run_at).getTime() / 3600000) % bot.keywords.length : 0;
  const keywords = bot.keywords.slice(start).concat(bot.keywords.slice(0, start));
  for (const keyword of keywords) {
    for (let page = 1; page <= PAGES_PER_KEYWORD; page += 1) {
      const out = await shopee.searchProducts(cred, {keyword, sort: bot.sort, page, limit: 24});
      scanned += out.items.length;
      for (const item of out.items) {
        if (seen.has(item.external_id)) continue;
        seen.add(item.external_id);
        if (passes(item, bot)) found.push({...item, keyword});
        if (found.length >= needed) return {found, scanned};
      }
      if (!out.hasNextPage) break;
    }
  }
  return {found, scanned};
}

async function finish(bot, result) {
  if (bot.id) {
    must(await db.from('niche_bots').update({last_run_at: new Date().toISOString(), last_result: result.slice(0, 300)}).eq('id', bot.id));
  }
}

// dryRun = só mostra o que entraria (botão "Testar filtros")
export async function runBot(bot, {dryRun = false} = {}) {
  const cred = await loadCredential(bot.store_id, 'shopee').catch(() => null);
  if (!cred) {
    const msg = 'Conta Shopee não conectada (Contas de afiliado).';
    if (!dryRun) await finish(bot, msg);
    return {ok: false, error: msg, items: []};
  }

  let known = [];
  let capacity = bot.per_run;
  if (bot.campaign_id) {
    const queue = must(await db.from('campaign_queue').select('status, products (external_id)').eq('campaign_id', bot.campaign_id));
    known = queue.map(q => q.products && q.products.external_id).filter(Boolean);
    const pending = queue.filter(q => q.status === 'pending' || q.status === 'sending').length;
    capacity = Math.min(bot.per_run, QUEUE_LIMIT - pending);
  } else if (!dryRun) {
    const msg = 'Escolha a campanha que o bot deve abastecer.';
    await finish(bot, msg);
    return {ok: false, error: msg, items: []};
  }

  if (capacity <= 0) {
    const msg = 'Fila da campanha cheia (500). Nada adicionado.';
    if (!dryRun) await finish(bot, msg);
    return {ok: true, added: 0, items: [], message: msg};
  }

  let found;
  let scanned;
  try {
    ({found, scanned} = await collect(cred, bot, capacity, known));
  } catch (err) {
    if (!dryRun) await finish(bot, 'Erro na Shopee: ' + err.message);
    throw err;
  }

  if (dryRun) {
    return {ok: true, items: found, scanned, message: `${found.length} de ${scanned} produtos analisados passam nos filtros.`};
  }

  let added = 0;
  for (const item of found) {
    const row = {
      user_id: bot.user_id,
      store_id: bot.store_id,
      marketplace: 'shopee',
      source: 'bot',
      external_id: item.external_id,
      original_url: item.original_url,
      affiliate_url: item.affiliate_url,
      title: item.title,
      image_url: item.image_url,
      price: item.price,
      old_price: item.old_price,
      discount_pct: item.discount_pct,
      commission_rate: item.commission_rate != null ? commissionPct(item.commission_rate) / 100 : null,
      sales: item.sales,
      shop_name: item.shop_name
    };
    const [existing] = must(await db.from('products').select('id').eq('store_id', bot.store_id)
      .eq('marketplace', 'shopee').eq('external_id', item.external_id).limit(1));
    let productId = existing && existing.id;
    if (productId) {
      must(await db.from('products').update(row).eq('id', productId));
    } else {
      productId = must(await db.from('products').insert(row).select('id').single()).id;
    }
    must(await db.from('campaign_queue').upsert(
      {user_id: bot.user_id, campaign_id: bot.campaign_id, product_id: productId, status: 'pending', position: Date.now() / 1000},
      {onConflict: 'campaign_id,product_id', ignoreDuplicates: true}));
    added += 1;
  }

  const msg = `${added} produto${added === 1 ? '' : 's'} na fila (${scanned} analisados).`;
  await finish(bot, msg);
  return {ok: true, added, items: found, message: msg};
}

// Chamado pelo agendador: roda os bots ativos cujo intervalo já passou
export async function runDueBots() {
  const bots = must(await db.from('niche_bots').select('*').eq('active', true));
  const now = Date.now();
  for (const bot of bots) {
    const due = !bot.last_run_at || now - new Date(bot.last_run_at).getTime() >= bot.every_hours * 3600000;
    if (!due) continue;
    try {
      const out = await runBot(bot);
      console.log(`[bot] ${bot.id} → ${out.message || out.error}`);
    } catch (err) {
      console.error('[bot]', bot.id, err.message);
    }
  }
}

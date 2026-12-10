// API HTTP do servidor da Ofertiva. Toda rota (exceto /health) exige o token de login do painel.
import http from 'node:http';
import {db, must, userFromToken} from './db.js';
import {
  activeSessions, closeAll, restoreSessions, sendToDestinations, sessionStatus,
  startSession, stopSession, syncGroups
} from './whatsapp.js';
import {credentialStatus, deleteCredential, loadCredential, saveCredential} from './vault.js';
import * as shopee from './shopee.js';
import * as aliexpress from './aliexpress.js';
import {startScheduler} from './scheduler.js';
import * as ext from './extension.js';
import {runBot} from './bots.js';
import * as coupons from './coupons.js';
import * as telegram from './telegram.js';
import * as tracking from './tracking.js';
import * as landing from './landing.js';

const PORT = Number(process.env.PORT || 8080);
const PAGE_BASE = (process.env.PAGE_BASE || 'https://ofertiva-wine.vercel.app/p/').replace(/\/?$/, '/');
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const MAX_BODY = 100 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function send(res, status, body) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Requisição grande demais.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

async function requireUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const user = await userFromToken(token);
  if (!user) throw new HttpError(401, 'Sessão expirada. Entre de novo.');
  return user;
}

async function ownedInstance(user, id) {
  if (!UUID.test(id)) throw new HttpError(400, 'Instância inválida.');
  const rows = must(await db.from('whatsapp_instances').select('*').eq('id', id).eq('user_id', user.id).limit(1));
  if (!rows.length) throw new HttpError(404, 'Conexão não encontrada.');
  return rows[0];
}

async function ownedStore(user, id) {
  if (!UUID.test(id || '')) throw new HttpError(400, 'Loja inválida.');
  const rows = must(await db.from('stores').select('id').eq('id', id).eq('user_id', user.id).limit(1));
  if (!rows.length) throw new HttpError(404, 'Loja não encontrada.');
  return id;
}

async function shopeeCred(storeId) {
  const cred = await loadCredential(storeId, 'shopee');
  if (!cred) throw new HttpError(409, 'Conecte sua conta Shopee (App ID e Secret) em Contas de afiliado.');
  return cred;
}

// AliExpress: App Key + Secret (cofre) e Tracking ID (contas de afiliado)
async function aliexpressCred(storeId) {
  const cred = await loadCredential(storeId, 'aliexpress');
  const [acc] = must(await db.from('affiliate_accounts').select('identifier').eq('store_id', storeId).eq('marketplace', 'aliexpress').limit(1));
  if (!cred || !acc) throw new HttpError(409, 'Conecte sua conta AliExpress (App Key, App Secret e Tracking ID) em Contas de afiliado.');
  return {cred, trackingId: acc.identifier};
}

const asHttp = err => (err instanceof HttpError ? err : new HttpError(err.status || 502, err.message));

async function requireExt(req) {
  const owner = await ext.tokenOwner(req.headers.authorization || '');
  if (!owner) throw new HttpError(401, 'Extensão desconectada. Conecte de novo pelo painel.');
  return owner;
}

// Valida os filtros de um bot vindos do painel (para o "Testar filtros")
function botFromBody(body) {
  const keywords = (Array.isArray(body.keywords) ? body.keywords : String(body.keywords || '').split(','))
    .map(k => String(k).trim().slice(0, 60)).filter(Boolean).slice(0, 20);
  if (!keywords.length) throw new HttpError(400, 'Informe pelo menos uma palavra-chave.');
  const n = (v, d = null) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));
  return {
    keywords,
    sort: ['vendidos', 'comissao', 'relevancia', 'menor_preco', 'maior_preco'].includes(body.sort) ? body.sort : 'vendidos',
    min_commission: Math.max(0, n(body.min_commission, 0)),
    min_discount: Math.max(0, n(body.min_discount, 0)),
    min_price: n(body.min_price),
    max_price: n(body.max_price),
    min_sales: Math.max(0, n(body.min_sales, 0)),
    per_run: Math.min(50, Math.max(1, n(body.per_run, 10)))
  };
}

const routes = [
  // ── Landing pages: confere os grupos (membros, convite, vaga) ──
  ['POST', /^\/landing\/([^/]+)\/check$/, async ({user, params}) => {
    if (!UUID.test(params[0])) throw new HttpError(400, 'Página inválida.');
    try {
      return await landing.checkGroups(params[0], user.id);
    } catch (err) {
      throw asHttp(err);
    }
  }],

  // ── Telegram (o token fica só no servidor, criptografado) ──
  ['GET', /^\/telegram$/, async ({user, query}) => {
    const storeId = await ownedStore(user, query.get('store_id'));
    return {bot: await telegram.botStatus(storeId)};
  }],

  ['POST', /^\/telegram\/connect$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    try {
      return await telegram.connectBot(user.id, storeId, body.token);
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['POST', /^\/telegram\/disconnect$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    await telegram.disconnectBot(storeId);
    return {ok: true};
  }],

  ['POST', /^\/telegram\/sync$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    try {
      return await telegram.syncChats(storeId);
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['POST', /^\/telegram\/add-chat$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    try {
      return await telegram.addChat(storeId, String(body.chat || '').slice(0, 120));
    } catch (err) {
      throw asHttp(err);
    }
  }],

  // ── Bot por nicho ──
  ['POST', /^\/bots\/preview$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    try {
      return await runBot({...botFromBody(body), store_id: storeId, user_id: user.id, campaign_id: null}, {dryRun: true});
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['POST', /^\/bots\/([^/]+)\/run$/, async ({user, params}) => {
    if (!UUID.test(params[0])) throw new HttpError(400, 'Bot inválido.');
    const [bot] = must(await db.from('niche_bots').select('*').eq('id', params[0]).eq('user_id', user.id).limit(1));
    if (!bot) throw new HttpError(404, 'Bot não encontrado.');
    try {
      return await runBot(bot);
    } catch (err) {
      throw asHttp(err);
    }
  }],

  // ── Cupons captados nas lojas ──
  ['GET', /^\/coupons\/pending$/, async ({user, query}) => {
    const storeId = await ownedStore(user, query.get('store_id'));
    return {items: await coupons.pending(storeId), sources: coupons.captureStatus()};
  }],

  ['POST', /^\/coupons\/review$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    try {
      return await coupons.review({userId: user.id, storeId}, {
        catalogIds: body.catalog_ids, couponIds: body.coupon_ids, action: body.action, campaignId: body.campaign_id || null
      });
    } catch (err) {
      throw asHttp(err);
    }
  }],

  // Lista pública (sem login) dos cupons captados de um site: base da versão para consumidor
  ['GET', /^\/public\/coupons$/, async ({query}) => {
    try {
      return await coupons.forSite(String(query.get('site') || ''), null);
    } catch (err) {
      throw asHttp(err);
    }
  }, {public: true}],

  ['GET', /^\/ext\/coupons$/, async ({user, query}) => {
    try {
      return await coupons.forSite(String(query.get('site') || ''), user);
    } catch (err) {
      throw asHttp(err);
    }
  }, {ext: true}],

  ['POST', /^\/ext\/coupons\/review$/, async ({user, body}) => {
    try {
      return await coupons.review(user, {
        catalogIds: body.catalog_ids, couponIds: body.coupon_ids, action: body.action, campaignId: body.campaign_id || null
      });
    } catch (err) {
      throw asHttp(err);
    }
  }, {ext: true}],

  // ── Extensão do Chrome ──
  ['POST', /^\/extension\/token$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    return {token: await ext.issueToken(user.id, storeId), email: user.email};
  }],

  ['POST', /^\/extension\/revoke$/, async ({user}) => {
    await ext.revokeTokens(user.id);
    return {ok: true};
  }],

  ['GET', /^\/ext\/context$/, async ({user}) => ext.context(user), {ext: true}],

  ['POST', /^\/ext\/account$/, async ({user, body}) => {
    try {
      return {identifier: await ext.saveAccount(user, body.marketplace, body.identifier)};
    } catch (err) {
      throw asHttp(err);
    }
  }, {ext: true}],

  ['POST', /^\/ext\/products$/, async ({user, body}) => {
    const campaignId = UUID.test(body.campaign_id || '') ? body.campaign_id : null;
    try {
      return await ext.addProducts(user, body.items, campaignId);
    } catch (err) {
      throw asHttp(err);
    }
  }, {ext: true}],

  // ── Credenciais das APIs de afiliado (os segredos nunca voltam para o navegador) ──
  ['GET', /^\/credentials$/, async ({user, query}) => {
    const storeId = await ownedStore(user, query.get('store_id'));
    return {credentials: await credentialStatus(storeId)};
  }],

  ['POST', /^\/credentials\/shopee$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    const appId = String(body.app_id || '').replace(/\D/g, '');
    const secret = String(body.secret || '').trim();
    if (appId.length < 5 || secret.length < 8 || secret.length > 200) {
      throw new HttpError(400, 'Informe o App ID (números) e o Secret da Shopee.');
    }
    try {
      await shopee.verify({appId, secret});
    } catch (err) {
      throw asHttp(err);
    }
    await saveCredential({userId: user.id, storeId, marketplace: 'shopee', appId, secret});
    must(await db.from('affiliate_accounts').upsert(
      {user_id: user.id, store_id: storeId, marketplace: 'shopee', identifier: appId},
      {onConflict: 'store_id,marketplace'}));
    return {ok: true, appId};
  }],

  ['POST', /^\/credentials\/shopee\/delete$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    await deleteCredential(storeId, 'shopee');
    must(await db.from('affiliate_accounts').delete().eq('store_id', storeId).eq('marketplace', 'shopee'));
    return {ok: true};
  }],

  // ── Shopee ──
  // ── AliExpress ──
  ['POST', /^\/credentials\/aliexpress$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    const appId = String(body.app_id || '').replace(/\D/g, '');
    const secret = String(body.secret || '').trim();
    const trackingId = String(body.tracking_id || '').trim();
    if (appId.length < 5 || secret.length < 8 || secret.length > 200) {
      throw new HttpError(400, 'Informe o App Key (números) e o App Secret do AliExpress.');
    }
    if (!/^[\w-]{2,64}$/.test(trackingId)) throw new HttpError(400, 'Informe o Tracking ID do AliExpress (letras, números, - ou _).');
    try {
      await aliexpress.verify({appId, secret}, trackingId);
    } catch (err) {
      throw asHttp(err);
    }
    await saveCredential({userId: user.id, storeId, marketplace: 'aliexpress', appId, secret});
    must(await db.from('affiliate_accounts').upsert(
      {user_id: user.id, store_id: storeId, marketplace: 'aliexpress', identifier: trackingId},
      {onConflict: 'store_id,marketplace'}));
    return {ok: true, appId};
  }],

  ['POST', /^\/credentials\/aliexpress\/delete$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    await deleteCredential(storeId, 'aliexpress');
    must(await db.from('affiliate_accounts').delete().eq('store_id', storeId).eq('marketplace', 'aliexpress'));
    return {ok: true};
  }],

  ['POST', /^\/aliexpress\/search$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    const keyword = String(body.keyword || '').trim().slice(0, 100);
    if (!keyword) throw new HttpError(400, 'Digite o que você quer buscar.');
    const page = Math.min(Math.max(parseInt(body.page, 10) || 1, 1), 50);
    const sort = Object.hasOwn(aliexpress.SORTS, body.sort) ? body.sort : 'relevancia';
    const {cred, trackingId} = await aliexpressCred(storeId);
    try {
      return await aliexpress.searchProducts(cred, trackingId, {keyword, sort, page, limit: 24});
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['POST', /^\/aliexpress\/convert$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    let url;
    try {
      url = new URL(String(body.url || ''));
    } catch {
      throw new HttpError(400, 'Link inválido.');
    }
    if (url.protocol !== 'https:' || !/(^|\.)aliexpress\.(com|us)$/.test(url.hostname)) {
      throw new HttpError(400, 'Esse link não é do AliExpress.');
    }
    const {cred, trackingId} = await aliexpressCred(storeId);
    try {
      return {url: await aliexpress.shortLink(cred, trackingId, url.href)};
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['POST', /^\/shopee\/search$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    const keyword = String(body.keyword || '').trim().slice(0, 100);
    if (!keyword) throw new HttpError(400, 'Digite o que você quer buscar.');
    const page = Math.min(Math.max(parseInt(body.page, 10) || 1, 1), 50);
    const sort = Object.hasOwn(shopee.SORTS, body.sort) ? body.sort : 'relevancia';
    try {
      return await shopee.searchProducts(await shopeeCred(storeId), {keyword, sort, page, limit: 24});
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['POST', /^\/shopee\/convert$/, async ({user, body}) => {
    const storeId = await ownedStore(user, body.store_id);
    let url;
    try {
      url = new URL(String(body.url || ''));
    } catch {
      throw new HttpError(400, 'Link inválido.');
    }
    if (!/(^|\.)shopee\.com\.br$|^shp\.ee$|^s\.shopee\.com\.br$/.test(url.hostname.replace(/^www\./, ''))) {
      throw new HttpError(400, 'Esse link não é da Shopee.');
    }
    try {
      return {url: await shopee.shortLink(await shopeeCred(storeId), url.href, 'ofertiva')};
    } catch (err) {
      throw asHttp(err);
    }
  }],

  ['GET', /^\/health$/, async () => ({ok: true, sessions: activeSessions()}), {public: true}],

  ['POST', /^\/instances\/([^/]+)\/connect$/, async ({user, params}) => {
    const instance = await ownedInstance(user, params[0]);
    return {status: await startSession(instance)};
  }],

  ['POST', /^\/instances\/([^/]+)\/disconnect$/, async ({user, params}) => {
    const instance = await ownedInstance(user, params[0]);
    await stopSession(instance.id, {logout: true});
    return {status: 'disconnected'};
  }],

  ['GET', /^\/instances\/([^/]+)\/status$/, async ({user, params}) => {
    const instance = await ownedInstance(user, params[0]);
    return {status: sessionStatus(instance.id)};
  }],

  ['POST', /^\/instances\/([^/]+)\/sync-groups$/, async ({user, params}) => {
    const instance = await ownedInstance(user, params[0]);
    try {
      return {count: await syncGroups(instance.id)};
    } catch (err) {
      throw new HttpError(err.status || 500, err.message);
    }
  }],

  ['POST', /^\/send$/, async ({user, body}) => {
    const ids = Array.isArray(body.destination_ids) ? body.destination_ids.filter(id => UUID.test(id)) : [];
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!ids.length) throw new HttpError(400, 'Escolha pelo menos um grupo.');
    if (ids.length > 50) throw new HttpError(400, 'Máximo de 50 grupos por envio.');
    if (!text || text.length > 4000) throw new HttpError(400, 'Mensagem vazia ou longa demais.');
    const productId = UUID.test(body.product_id || '') ? body.product_id : null;
    if (productId) {
      const owns = must(await db.from('products').select('id').eq('id', productId).eq('user_id', user.id).limit(1));
      if (!owns.length) throw new HttpError(404, 'Oferta não encontrada.');
    }
    return sendToDestinations(user.id, {
      destinationIds: ids,
      text,
      imageUrl: typeof body.image_url === 'string' && body.image_url ? body.image_url : null,
      productId
    });
  }]
];

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsed = new URL(req.url, 'http://localhost');
  const path = parsed.pathname;

  // Landing pages (públicas): página e botão "Entrar no grupo"
  const lp = (req.method === 'GET' || req.method === 'HEAD') && path.match(/^\/p\/([a-z0-9-]{3,40})(\/entrar)?\/?$/);
  if (lp) {
    (lp[2] ? landing.join(req, res, lp[1]) : landing.renderPage(req, res, lp[1], PAGE_BASE)).catch(err => {
      console.error('[landing]', err.message);
      if (!res.headersSent) send(res, 500, {error: 'Erro interno no servidor.'});
    });
    return;
  }

  // Link curto das ofertas (público): conta o clique e redireciona
  const short = (req.method === 'GET' || req.method === 'HEAD') && path.match(/^\/r\/([A-Za-z0-9]{4,12})$/);
  if (short) {
    tracking.redirect(req, res, short[1]).catch(err => {
      console.error('[link]', err.message);
      if (!res.headersSent) send(res, 500, {error: 'Erro interno no servidor.'});
    });
    return;
  }

  try {
    for (const [method, pattern, handler, opts = {}] of routes) {
      const match = path.match(pattern);
      if (!match || method !== req.method) continue;
      const user = opts.public ? null : opts.ext ? await requireExt(req) : await requireUser(req);
      const body = req.method === 'POST' ? await readJson(req) : {};
      send(res, 200, await handler({user, body, params: match.slice(1), query: parsed.searchParams}));
      return;
    }
    throw new HttpError(404, 'Rota não encontrada.');
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[api]', req.method, path, err);
    send(res, status, {error: status >= 500 ? 'Erro interno no servidor.' : err.message});
  }
});

server.listen(PORT, () => {
  console.log(`Ofertiva server ouvindo na porta ${PORT}. Origens permitidas: ${ALLOWED.join(', ') || '(nenhuma)'}`);
  // RESTORE_SESSIONS=false: útil para rodar uma cópia local sem disputar o WhatsApp com a de produção
  if (process.env.RESTORE_SESSIONS === 'false') {
    console.log('Restauração de sessões e agendador desativados (RESTORE_SESSIONS=false).');
    return;
  }
  startScheduler();
  restoreSessions()
    .then(n => console.log(`Sessões de WhatsApp restauradas: ${n}`))
    .catch(err => console.error('[restaurar]', err.message));
});

function shutdown() {
  console.log('Encerrando…');
  closeAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

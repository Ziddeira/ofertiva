// Service worker da extensão:
// - clicar no ícone abre o painel lateral
// - guarda a lista de produtos capturados (botões nas páginas das lojas)
// - recebe a conexão vinda do painel da Ofertiva (só das origens permitidas)
import {CONFIG} from './config.js';
import {getSession, loadCoupons} from './lib.js';
import {linksML, searchML} from './meli.js';
import {searchMagalu} from './magalu.js';
import {searchStore} from './stores.js';

// Uma tarefa do Mercado Livre por vez (cada uma abre uma aba em segundo plano)
let meliQueue = Promise.resolve();
function meliTask(fn) {
  const run = meliQueue.then(fn, fn);
  meliQueue = run.catch(() => {});
  return run.catch(error => ({ok: false, error: error.message || 'Erro no Mercado Livre.'}));
}

const MAX_CAPTURED = 500;

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(() => {});
});

async function getCaptured() {
  const {captured} = await chrome.storage.local.get('captured');
  return Array.isArray(captured) ? captured : [];
}

async function updateBadge(list) {
  const n = (list || await getCaptured()).length;
  await chrome.action.setBadgeBackgroundColor({color: '#ffc727'});
  await chrome.action.setBadgeTextColor?.({color: '#1d1400'});
  await chrome.action.setBadgeText({text: n ? String(n) : ''});
}

// Cache curto dos cupons por site, para não chamar o servidor a cada página aberta
const couponCache = new Map(); // site → {at, data}
async function couponsFor(site, fresh) {
  const session = await getSession();
  const key = `${session ? session.store_id : '-'}:${site}`;
  const hit = couponCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 10 * 60000) return hit.data;
  const data = await loadCoupons(session, site);
  couponCache.set(key, {at: Date.now(), data});
  return data;
}
chrome.storage.onChanged.addListener(changes => {
  if (changes.session) couponCache.clear();
});

// Mensagens internas (content script e painel lateral)
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message.type === 'toggleCapture') {
      const list = await getCaptured();
      const i = list.findIndex(x => x.key === message.item.key);
      let captured;
      if (i >= 0) {
        list.splice(i, 1);
        captured = false;
      } else {
        list.unshift({...message.item, capturedAt: Date.now(), coupon: ''});
        list.length = Math.min(list.length, MAX_CAPTURED);
        captured = true;
      }
      await chrome.storage.local.set({captured: list});
      await updateBadge(list);
      sendResponse({captured});
      return;
    }
    // Cupons do site aberto (pedido pelo aviso que aparece nas páginas das lojas)
    if (message.type === 'getCoupons') {
      try {
        sendResponse({ok: true, ...(await couponsFor(String(message.site || ''), Boolean(message.fresh)))});
      } catch (error) {
        sendResponse({ok: false, error: error.message, items: []});
      }
      return;
    }
    if (message.type === 'openPanel') {
      if (_sender.tab) await chrome.sidePanel.open({tabId: _sender.tab.id}).catch(() => {});
      sendResponse({ok: true});
      return;
    }
    // Links de afiliado do Mercado Livre pedidos pelo painel lateral
    if (message.type === 'mlLinks') {
      sendResponse(await meliTask(() => linksML(message.urls)));
      return;
    }
    if (message.type === 'addMany') {
      const list = await getCaptured();
      let added = 0;
      for (const item of message.items.slice().reverse()) {
        if (list.some(x => x.key === item.key)) continue;
        list.unshift({...item, capturedAt: Date.now(), coupon: ''});
        added += 1;
      }
      list.length = Math.min(list.length, MAX_CAPTURED);
      await chrome.storage.local.set({captured: list});
      await updateBadge(list);
      sendResponse({added});
      return;
    }
    sendResponse(null);
  })();
  return true;
});

chrome.storage.onChanged.addListener(changes => {
  if (changes.captured) updateBadge(changes.captured.newValue || []);
});

// Conexão vinda do painel web
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
  if (!CONFIG.allowedOrigins.includes(origin)) {
    sendResponse({ok: false, error: 'Origem não permitida.'});
    return false;
  }

  if (message && message.type === 'ping') {
    chrome.storage.local.get('session').then(({session}) => {
      sendResponse({ok: true, version: chrome.runtime.getManifest().version, paired: Boolean(session), email: session ? session.email : null});
    });
    return true;
  }

  if (message && message.type === 'pair') {
    const {token, email, store_id, server_url} = message;
    if (!/^ofx_[\w-]{40,}$/.test(token || '') || !store_id) {
      sendResponse({ok: false, error: 'Dados de conexão incompletos.'});
      return false;
    }
    // Em desenvolvimento (painel local) a extensão fala com o servidor local
    const serverUrl = origin === 'http://localhost:5187' && server_url === 'http://localhost:8090' ? server_url : null;
    chrome.storage.local.set({session: {token, email, store_id, serverUrl}})
      .then(() => sendResponse({ok: true}));
    return true;
  }

  // Busca e links do Mercado Livre pedidos pelo painel web (rodam no Chrome do usuário)
  if (message && message.type === 'mlSearch') {
    meliTask(() => searchML({q: message.q, url: message.url})).then(sendResponse);
    return true;
  }
  if (message && message.type === 'mlLinks') {
    meliTask(() => linksML(message.urls)).then(sendResponse);
    return true;
  }
  if (message && message.type === 'magaluSearch') {
    meliTask(() => searchMagalu({q: message.q, url: message.url})).then(sendResponse);
    return true;
  }
  if (message && message.type === 'storeSearch') {
    meliTask(() => searchStore({store: message.store, q: message.q, url: message.url})).then(sendResponse);
    return true;
  }

  if (message && message.type === 'unpair') {
    chrome.storage.local.remove('session').then(() => sendResponse({ok: true}));
    return true;
  }

  sendResponse({ok: false, error: 'Mensagem desconhecida.'});
  return false;
});

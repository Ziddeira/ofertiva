// Acesso à Ofertiva a partir da extensão. Usa um token próprio da extensão (emitido pelo painel),
// separado da sessão do site: dá para revogar a qualquer momento e só vale para uma loja.
import {CONFIG} from './config.js';

export async function getSession() {
  const {session} = await chrome.storage.local.get('session');
  return session && session.token ? session : null;
}

export async function logout() {
  await chrome.storage.local.remove('session');
}

export async function call(session, path, {method = 'GET', body} = {}) {
  const response = await fetch((session.serverUrl || CONFIG.serverUrl) + path, {
    method,
    headers: {'Content-Type': 'application/json', Authorization: `Extension ${session.token}`},
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    await logout();
    throw new Error('A extensão foi desconectada. Conecte de novo pelo painel.');
  }
  if (!response.ok) throw new Error(data.error || `Erro ${response.status}`);
  return data;
}

export const loadContext = session => call(session, '/ext/context');

export const saveAccount = (session, marketplace, identifier) =>
  call(session, '/ext/account', {method: 'POST', body: {marketplace, identifier}});

// O servidor converte os links (Amazon, Magalu, Shopee) e salva/enfileira os produtos
export async function addProducts(session, items, {campaignId}) {
  const results = [];
  for (let i = 0; i < items.length; i += 60) {
    const out = await call(session, '/ext/products', {
      method: 'POST',
      body: {items: items.slice(i, i + 60), campaign_id: campaignId || null}
    });
    results.push(...out.results);
  }
  return results;
}

// Cupons de um site: com a extensão conectada vêm também os cupons da sua loja e o que você já aprovou
export async function loadCoupons(session, site) {
  const path = `/${session ? 'ext' : 'public'}/coupons?site=${encodeURIComponent(site)}`;
  if (session) return call(session, path);
  const response = await fetch(CONFIG.serverUrl + path);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Erro ${response.status}`);
  return data;
}

export const reviewCoupons = (session, body) => call(session, '/ext/coupons/review', {method: 'POST', body});

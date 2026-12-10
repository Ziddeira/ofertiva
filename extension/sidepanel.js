// Painel lateral da Ofertiva: produtos capturados nas lojas, cupom por oferta e envio para campanhas.
import {CONFIG} from './config.js';
import {addProducts, getSession, loadContext, logout, reviewCoupons, saveAccount} from './lib.js';
import {COUPON_SITES, siteOf} from './sites.js';
import {findAmazonTags} from './extractors.js';

const $ = id => document.getElementById(id);
const main = $('main');
const LABELS = {amazon: 'Amazon', magalu: 'Magalu', shopee: 'Shopee', mercadolivre: 'Mercado Livre', kabum: 'KaBuM!', pichau: 'Pichau', aliexpress: 'AliExpress', terabyte: 'Terabyte'};
const COLORS = {amazon: '#ff9900', magalu: '#0086ff', shopee: '#ee4d2d', mercadolivre: '#ffe600', aliexpress: '#e62e04', kabum: '#ff6500', terabyte: '#f37021'};
const LOGOS = {amazon: 'amazon-mark.svg', magalu: 'magalu-mark.webp', shopee: 'shopee-mark.svg', mercadolivre: 'mercadolivre-mark.svg',
  aliexpress: 'aliexpress-mark.webp', kabum: 'kabum-mark.webp', terabyte: 'terabyte-mark.webp'};
const logo = (mk, cls) => LOGOS[mk] ? `<img class="${cls}${mk === 'amazon' ? ' on-white' : ''}" src="brands/${LOGOS[mk]}" alt="">` : '';
const SITE_TESTS = {
  amazon: /(^|\.)amazon\.com\.br$/,
  magalu: /(^|\.)(magazineluiza|magazinevoce)\.com\.br$/,
  shopee: /(^|\.)shopee\.com\.br$/,
  mercadolivre: /(^|\.)mercadolivre\.com\.br$/,
  aliexpress: /(^|\.)aliexpress\.(com|us)$/,
  kabum: /(^|\.)kabum\.com\.br$/,
  terabyte: /(^|\.)terabyteshop\.com\.br$/
};

const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const brl = v => (v == null ? '' : Number(v).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'}));

const state = {session: null, ctx: null, captured: [], tab: null, sending: false, coupons: null, couponCampaign: ''};

$('version').textContent = 'v' + chrome.runtime.getManifest().version;
$('open-panel').addEventListener('click', () => chrome.tabs.create({url: CONFIG.appUrl + '#/buscar'}));

async function saveCaptured(list) {
  await chrome.storage.local.set({captured: list});
}

function marketplaceOf(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return Object.keys(SITE_TESTS).find(k => SITE_TESTS[k].test(host)) || null;
  } catch {
    return null;
  }
}

// ── Seções ──
function pairSection() {
  if (state.session) return '';
  return `
    <div class="section highlight">
      <h2>Conecte a extensão à sua conta</h2>
      <p class="muted" style="margin:.35rem 0 .6rem">Você já pode capturar produtos. Para enviar à Ofertiva, conecte a extensão no painel:
        <strong>Configurações → Extensão do Chrome → Conectar extensão</strong>.</p>
      <button class="btn block" type="button" data-act="pair">Abrir o painel e conectar</button>
    </div>`;
}

async function detectionSection() {
  const tab = state.tab;
  if (!state.session || !tab || !tab.url) return '';
  let url;
  try {
    url = new URL(tab.url);
  } catch {
    return '';
  }
  const accounts = state.ctx ? state.ctx.accounts : {};

  const magalu = url.hostname.endsWith('magazinevoce.com.br') && (url.pathname.match(/^\/magazine([a-z0-9_-]+)/i) || [])[1];
  if (magalu) {
    const name = magalu.toLowerCase();
    if (accounts.magalu === name) return `<div class="section"><div class="msg ok">Loja Magalu <strong>${esc(name)}</strong> conectada.</div></div>`;
    return `<div class="section highlight"><h2>Loja do Influenciador Magalu encontrada</h2>
      <p class="muted" style="margin:.3rem 0 .5rem">Nome da loja: <strong>${esc(name)}</strong></p>
      <button class="btn block" type="button" data-act="save-magalu" data-name="${esc(name)}">Usar esta loja na Ofertiva</button></div>`;
  }

  if (url.hostname === 'associados.amazon.com.br') {
    let tags = [];
    try {
      const [res] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: findAmazonTags});
      tags = (res && res.result) || [];
    } catch {
      tags = [];
    }
    if (!tags.length) {
      return `<div class="section"><div class="msg warn">Abra <a href="https://associados.amazon.com.br/home/account/tag/manage" target="_blank">Gerenciar IDs de rastreamento</a> para conectar a sua tag da Amazon.</div></div>`;
    }
    return `<div class="section highlight"><h2>Tags da Amazon encontradas</h2>
      <p class="muted" style="margin-top:.3rem">Clique na tag que a Ofertiva deve usar${accounts.amazon ? ` (atual: <strong>${esc(accounts.amazon)}</strong>)` : ''}:</p>
      <div class="tag-list">${tags.map(t => `<button type="button" data-act="save-amazon" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  }
  return '';
}

// Cupons do site aberto: copiar ou mandar para a fila de uma campanha
function couponsSection() {
  const data = state.coupons;
  if (!data) return '';
  const items = data.items || [];
  const label = data.label || '';
  if (!items.length) {
    return `<div class="section"><h2>Cupons ${esc(label)}</h2>
      <p class="muted" style="margin-top:.3rem">Nenhum cupom ativo encontrado agora. A Ofertiva confere as páginas das lojas a cada 3 horas.</p></div>`;
  }
  const campaigns = state.ctx ? state.ctx.campaigns : [];
  const canQueue = Boolean(state.session && campaigns.length);
  return `
    <div class="section">
      <h2>Cupons ${esc(label)} (${items.length})</h2>
      ${canQueue ? `<label class="lbl" for="cp-camp" style="margin-top:.5rem">Mandar para a fila de</label>
        <select id="cp-camp">${campaigns.map(c => `<option value="${esc(c.id)}"${state.couponCampaign === c.id ? ' selected' : ''}>${esc(c.name)}${c.active ? '' : ' (pausada)'}</option>`).join('')}</select>` : ''}
      ${state.session ? '' : '<p class="muted" style="margin:.35rem 0 0">Conecte a extensão para mandar cupons para os grupos.</p>'}
      <div class="coupons">${items.map((c, n) => `
        <div class="coupon">
          <div style="min-width:0;flex:1">
            <code>${esc(c.code)}</code>${c.review === 'approved' || c.origin === 'meu' ? ' <span class="badge off" title="Já está nos seus cupons">✓ seu</span>' : ''}
            <div class="muted small" title="${esc(c.conditions || '')}">${esc([c.discount, c.title].filter(Boolean).join(' ') || 'Cupom da loja')}</div>
          </div>
          <button class="icon" type="button" data-cpcopy="${n}" title="Copiar código">⧉</button>
          ${canQueue ? `<button class="btn small" type="button" data-cpq="${n}">Na fila</button>` : ''}
        </div>`).join('')}</div>
    </div>`;
}

async function loadSiteCoupons(fresh) {
  const site = state.tab && state.tab.url ? siteOf(state.tab.url) : null;
  if (!site) {
    state.coupons = null;
    return;
  }
  const res = await chrome.runtime.sendMessage({type: 'getCoupons', site, fresh}).catch(() => null);
  state.coupons = res && res.ok ? res : {label: COUPON_SITES[site].label, items: []};
}

function siteSection() {
  const tab = state.tab;
  const mk = tab && tab.url ? marketplaceOf(tab.url) : null;
  if (!mk && tab && tab.url && siteOf(tab.url)) return couponsSection(); // Kabum, Pichau: só cupons
  if (!mk) {
    return `<div class="section"><h2>Abra uma loja para capturar</h2>
      <p class="muted" style="margin-top:.3rem">Na Amazon, Magalu, Shopee ou Mercado Livre aparece o botão da Ofertiva em cada produto. Clique nele para capturar.
        Na KaBuM! e na Pichau aparecem os cupons do site.</p></div>`;
  }
  const warn = accountWarning(mk);
  return `
    <div class="section">
      <div class="site-row">
        ${logo(mk, 'site-logo')}
        <strong>${esc(LABELS[mk])}</strong>
        <button class="btn small" type="button" data-act="capture-all">+ Capturar todos da página</button>
      </div>
      ${warn ? `<div class="msg warn" style="margin-top:.55rem">${warn}</div>` : ''}
    </div>${couponsSection()}`;
}

function accountWarning(mk) {
  if (!state.ctx) return '';
  const acc = state.ctx.accounts;
  if (mk === 'mercadolivre') return 'Mercado Livre: capture os produtos e clique em <strong>Gerar links do ML</strong> na lista. A extensão usa o Gerador de Links da sua conta de afiliado.';
  if (mk === 'shopee' && !acc.shopee) return 'Conecte a Shopee (App ID e Secret) no painel para gerar os links de afiliado.';
  if (mk === 'amazon' && !acc.amazon) return 'Sua tag da Amazon não está conectada. Abra <a href="https://associados.amazon.com.br/home/account/tag/manage" target="_blank">IDs de rastreamento</a> com este painel aberto.';
  if (mk === 'aliexpress' && !acc.aliexpress) return 'Conecte o AliExpress (App Key, App Secret e Tracking ID) em Contas de afiliado, no painel, para gerar os links.';
  if (mk === 'kabum' && !acc.kabum) return 'Cadastre o seu ID de publisher da Awin (KaBuM!) em Contas de afiliado, no painel, para gerar os links.';
  if (mk === 'terabyte' && !acc.terabyte) return 'Cadastre o seu código de parceiro da Terabyte (p=) em Contas de afiliado, no painel, para gerar os links.';
  if (mk === 'magalu' && !acc.magalu) return 'Sua loja do Magalu não está conectada. Abra a sua loja em magazinevoce.com.br com este painel aberto.';
  return '';
}

function couponSelect(item) {
  const coupons = state.ctx ? state.ctx.coupons.filter(c => c.marketplace === item.marketplace) : [];
  if (!coupons.length) return '';
  return `
    <div>
      <label class="lbl" for="cp-${esc(item.key)}">Cupom da oferta</label>
      <select id="cp-${esc(item.key)}" data-coupon="${esc(item.key)}">
        <option value="">Sem cupom</option>
        ${coupons.map(c => `<option value="${esc(c.code)}"${item.coupon === c.code ? ' selected' : ''}>${esc(c.code)}${c.discount ? ' · ' + esc(c.discount) : ''}</option>`).join('')}
      </select>
    </div>`;
}

function itemCard(item) {
  const on = item.selected !== false;
  const off = item.price && item.old_price && item.old_price > item.price ? Math.round((1 - item.price / item.old_price) * 100) : null;
  return `
    <article class="item${on ? ' is-on' : ''}">
      <div class="item-main">
        ${item.image_url ? `<img src="${esc(item.image_url)}" alt="" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
        <div style="min-width:0">
          <span class="t" title="${esc(item.title)}">${esc(item.title)}</span>
          <div class="p">${item.old_price ? `<s>${esc(brl(item.old_price))}</s>` : ''}${esc(brl(item.price))}</div>
          <div class="badges">
            <span class="badge mk" style="color:${COLORS[item.marketplace]}">${logo(item.marketplace, 'badge-logo')}${esc(LABELS[item.marketplace])}</span>
            ${off ? `<span class="badge off">-${off}%</span>` : ''}
          </div>
        </div>
        <div class="side">
          <input class="check" type="checkbox" data-sel="${esc(item.key)}"${on ? ' checked' : ''} aria-label="Selecionar">
          <a class="icon" href="${esc(item.original_url)}" target="_blank" title="Abrir produto">↗</a>
          <button class="icon danger" type="button" data-del="${esc(item.key)}" title="Remover">✕</button>
        </div>
      </div>
      <div class="extra">
        ${item.marketplace === 'mercadolivre' ? `<div><label class="lbl">Link de afiliado do ML</label>
          <input type="url" data-link="${esc(item.key)}" placeholder="https://meli.la/…" value="${esc(item.affiliate_url || '')}"></div>` : ''}
        ${couponSelect(item)}
        <label class="muted" style="display:flex;align-items:center;gap:.35rem;font-size:12px">
          <input class="check" type="checkbox" data-free="${esc(item.key)}"${item.free_shipping ? ' checked' : ''}> 🚚 Frete grátis</label>
      </div>
    </article>`;
}

function listSection() {
  const list = state.captured;
  if (!list.length) {
    return `<div class="empty"><img src="icons/icon48.png" alt="" width="40" height="40">
      Nenhum produto capturado ainda.<br>Clique no botão da Ofertiva nos produtos das lojas.</div>`;
  }
  const selected = list.filter(i => i.selected !== false).length;
  const mlPending = list.filter(i => i.marketplace === 'mercadolivre' && !i.affiliate_url).length;
  return `
    ${mlPending ? `<div class="ml-links">
      <button class="btn small" type="button" data-act="ml-links">Gerar links do ML (${mlPending})</button>
      <span class="muted">Usa o Gerador de Links da sua conta de afiliado do Mercado Livre.</span>
      <div id="ml-links-msg" class="muted"></div></div>` : ''}
    <div class="list-head">
      <h2>Produtos capturados</h2>
      <label class="muted" style="display:flex;align-items:center;gap:.35rem;font-size:12px">
        <input class="check" type="checkbox" id="sel-all"${selected === list.length ? ' checked' : ''}> Todos</label>
      <span class="count">${selected}/${list.length}</span>
      <button class="icon danger" type="button" data-act="clear" title="Limpar lista">🗑</button>
    </div>
    <div class="items">${list.map(itemCard).join('')}</div>`;
}

function renderFooter() {
  const bottom = $('bottom');
  const selected = state.captured.filter(i => i.selected !== false);
  bottom.hidden = !state.captured.length;
  if (bottom.hidden) return;
  const dest = $('dest');
  const current = dest.value;
  const campaigns = state.ctx ? state.ctx.campaigns : [];
  dest.innerHTML = `${campaigns.length ? `<optgroup label="Fila da campanha">${campaigns.map(c =>
    `<option value="${esc(c.id)}">${esc(c.name)}${c.active ? '' : ' (pausada)'}</option>`).join('')}</optgroup>` : ''}
    <option value="">Só salvar nas ofertas</option>`;
  if ([...dest.options].some(o => o.value === current)) dest.value = current;
  const send = $('send');
  send.disabled = !state.session || !selected.length || state.sending;
  send.textContent = !state.session ? 'Conecte a extensão para enviar'
    : state.sending ? 'Enviando…'
      : `${dest.value ? 'Colocar na fila' : 'Salvar nas ofertas'} (${selected.length})`;
}

async function render() {
  const scroll = main.scrollTop;
  main.innerHTML = pairSection() + await detectionSection() + siteSection() + listSection();
  main.scrollTop = scroll;
  renderFooter();
}

// ── Eventos ──
main.addEventListener('click', async event => {
  const cp = event.target.closest('[data-cpcopy], [data-cpq]');
  if (cp && state.coupons) {
    const c = state.coupons.items[Number(cp.dataset.cpcopy ?? cp.dataset.cpq)];
    if (!c) return;
    if (cp.dataset.cpcopy != null) {
      await navigator.clipboard.writeText(c.code).catch(() => {});
      cp.textContent = '✓';
      setTimeout(() => { cp.textContent = '⧉'; }, 1400);
      return;
    }
    const campaignId = $('cp-camp') ? $('cp-camp').value : '';
    cp.disabled = true;
    cp.textContent = '…';
    try {
      const out = await reviewCoupons(state.session, {
        catalog_ids: c.catalog_id ? [c.catalog_id] : [], coupon_ids: c.catalog_id ? [] : [c.coupon_id || c.id],
        action: 'approve', campaign_id: campaignId || null
      });
      const r = out.results.find(x => x.queued) || out.results[0] || {};
      cp.textContent = r.queued ? '✓ Na fila' : 'Erro';
      if (!r.queued) cp.title = r.error || 'Não entrou na fila.';
      c.review = 'approved';
    } catch (error) {
      cp.textContent = 'Erro';
      cp.title = error.message;
    }
    return;
  }
  const el = event.target.closest('[data-act], [data-del]');
  if (!el) return;
  if (el.dataset.del) {
    await saveCaptured(state.captured.filter(i => i.key !== el.dataset.del));
    return;
  }
  const act = el.dataset.act;
  if (act === 'pair') chrome.tabs.create({url: CONFIG.appUrl + '#/extensao'});
  if (act === 'clear' && confirm('Limpar todos os produtos capturados?')) await saveCaptured([]);
  if (act === 'save-magalu') {
    el.disabled = true;
    try {
      await saveAccount(state.session, 'magalu', el.dataset.name);
      state.ctx = await loadContext(state.session);
    } catch (error) {
      alert(error.message);
    }
    render();
  }
  if (act === 'save-amazon') {
    try {
      await saveAccount(state.session, 'amazon', el.dataset.tag);
      state.ctx = await loadContext(state.session);
    } catch (error) {
      alert(error.message);
    }
    render();
  }
  if (act === 'ml-links') {
    const pending = state.captured.filter(i => i.marketplace === 'mercadolivre' && !i.affiliate_url).slice(0, 30);
    el.disabled = true;
    el.textContent = `Gerando ${pending.length} link${pending.length === 1 ? '' : 's'}…`;
    const out = await chrome.runtime.sendMessage({type: 'mlLinks', urls: pending.map(i => i.original_url)}).catch(() => null);
    if (!out || !out.ok) {
      el.disabled = false;
      el.textContent = 'Tentar de novo';
      $('ml-links-msg').textContent = (out && out.error) || 'Não consegui falar com o Gerador de Links.';
      return;
    }
    const byUrl = new Map(out.links.filter(l => l.link).map(l => [l.url, l.link]));
    const failed = out.links.filter(l => !l.link);
    await saveCaptured(state.captured.map(i => (byUrl.has(i.original_url) ? {...i, affiliate_url: byUrl.get(i.original_url)} : i)));
    if (failed.length) alert(`${byUrl.size} link(s) gerado(s). ${failed.length} falharam: ${failed[0].error}`);
    return;
  }
  if (act === 'capture-all') {
    el.disabled = true;
    el.textContent = 'Lendo a página…';
    let res = null;
    try {
      res = await chrome.tabs.sendMessage(state.tab.id, {type: 'readAll'});
    } catch {
      // Página aberta antes de instalar a extensão: injeta o leitor e tenta de novo
      try {
        await chrome.scripting.executeScript({target: {tabId: state.tab.id}, files: ['content.js']});
        res = await chrome.tabs.sendMessage(state.tab.id, {type: 'readAll'});
      } catch {
        res = null;
      }
    }
    if (!res || !res.items) {
      el.textContent = 'Recarregue a página da loja';
      return;
    }
    const out = await chrome.runtime.sendMessage({type: 'addMany', items: res.items});
    el.textContent = `+${out.added} capturados`;
  }
});

main.addEventListener('change', async event => {
  const t = event.target;
  if (t.id === 'cp-camp') {
    state.couponCampaign = t.value;
    return;
  }
  if (t.id === 'sel-all') {
    await saveCaptured(state.captured.map(i => ({...i, selected: t.checked})));
  } else if (t.dataset.sel) {
    await saveCaptured(state.captured.map(i => (i.key === t.dataset.sel ? {...i, selected: t.checked} : i)));
  } else if (t.dataset.free) {
    await saveCaptured(state.captured.map(i => (i.key === t.dataset.free ? {...i, free_shipping: t.checked} : i)));
  } else if (t.dataset.coupon) {
    await saveCaptured(state.captured.map(i => (i.key === t.dataset.coupon ? {...i, coupon: t.value} : i)));
  } else if (t.dataset.link) {
    await saveCaptured(state.captured.map(i => (i.key === t.dataset.link ? {...i, affiliate_url: t.value.trim()} : i)));
  }
});

$('dest').addEventListener('change', renderFooter);

$('send').addEventListener('click', async () => {
  const items = state.captured.filter(i => i.selected !== false);
  if (!items.length || !state.session) return;
  const campaignId = $('dest').value || null;
  state.sending = true;
  renderFooter();
  $('result').innerHTML = '';
  try {
    const results = await addProducts(state.session, items.map(i => ({
      marketplace: i.marketplace, title: i.title, price: i.price, old_price: i.old_price, image_url: i.image_url,
      external_id: i.external_id, original_url: i.original_url, affiliate_url: i.affiliate_url || null, coupon: i.coupon || null,
      free_shipping: Boolean(i.free_shipping)
    })), {campaignId});
    // Sai da lista o que foi salvo (e, com campanha, o que entrou na fila)
    const done = new Set(items.filter((item, n) => results[n] && results[n].ok && (!campaignId || results[n].queued)).map(i => i.key));
    const ok = results.filter(r => r.ok).length;
    const queued = results.filter(r => r.queued).length;
    const noLink = results.filter(r => r.ok && !r.affiliate).length;
    $('result').innerHTML =
      `<div class="msg ${ok ? 'ok' : 'err'}">${ok} de ${results.length} salvos${campaignId ? ` · ${queued} na fila da campanha` : ''}.</div>` +
      (noLink ? `<div class="msg warn">${noLink} sem link de afiliado${campaignId ? ' (ficaram na lista, fora da fila)' : ''}. Confira as contas.</div>` : '') +
      results.filter(r => !r.ok).slice(0, 3).map(r => `<div class="msg err">${esc(r.title)}: ${esc(r.error)}</div>`).join('');
    await saveCaptured(state.captured.filter(i => !done.has(i.key)));
  } catch (error) {
    $('result').innerHTML = `<div class="msg err">${esc(error.message)}</div>`;
    if (!(await getSession())) state.session = null;
  }
  state.sending = false;
  render();
});

// ── Atualizações automáticas ──
chrome.storage.onChanged.addListener(async changes => {
  if (changes.captured) {
    state.captured = changes.captured.newValue || [];
    render();
  }
  if (changes.session) {
    state.session = await getSession();
    await loadSiteCoupons(true);
    state.ctx = state.session ? await loadContext(state.session).catch(() => null) : null;
    $('who').textContent = state.session ? `${state.session.email || ''}${state.ctx && state.ctx.store ? ' · ' + state.ctx.store.name : ''}` : 'Capture e organize suas ofertas';
    render();
  }
});

async function refreshTab() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  const changed = !state.tab || !tab || siteOf(state.tab.url || '') !== siteOf(tab.url || '');
  state.tab = tab || null;
  if (changed) await loadSiteCoupons(false);
  render();
}
chrome.tabs.onActivated.addListener(refreshTab);
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (tab.active && (info.status === 'complete' || info.url)) refreshTab();
});

(async () => {
  state.session = await getSession();
  if (state.session) {
    try {
      state.ctx = await loadContext(state.session);
    } catch (error) {
      if (!(await getSession())) state.session = null;
    }
  }
  $('who').textContent = state.session
    ? `${state.session.email || ''}${state.ctx && state.ctx.store ? ' · ' + state.ctx.store.name : ''}`
    : 'Capture e organize suas ofertas';
  state.captured = (await chrome.storage.local.get('captured')).captured || [];
  await refreshTab();
})();

export {logout};

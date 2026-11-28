import {CONFIG} from './config.js';
import {addProducts, getSession, loadContext, logout, saveAccount} from './lib.js';
import {extractPage, findAmazonTags} from './extractors.js';

const main = document.getElementById('main');
const LABELS = {amazon: 'Amazon', magalu: 'Magalu', shopee: 'Shopee', mercadolivre: 'Mercado Livre'};

const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const brl = v => (v == null ? '' : Number(v).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'}));

function openPanel(hash) {
  chrome.tabs.create({url: CONFIG.appUrl + (hash || '')});
  window.close();
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  return tab;
}

async function run(tab, func) {
  const [res] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func});
  return res ? res.result : null;
}

function renderNotPaired() {
  main.innerHTML = `
    <div class="card highlight">
      <h2>Conecte a extensão à sua conta</h2>
      <p class="muted" style="margin:.4rem 0 .8rem">Abra o painel da Ofertiva, vá em <strong>Configurações → Extensão do Chrome</strong> e clique em <strong>Conectar extensão</strong>.</p>
      <button class="btn" id="go">Abrir o painel</button>
    </div>`;
  document.getElementById('go').addEventListener('click', () => openPanel('#/extensao'));
}

// Detecção de contas de afiliado na página aberta
async function accountDetection(session, tab, ctx) {
  const url = tab.url ? new URL(tab.url) : null;
  if (!url) return '';

  const magalu = url.hostname.endsWith('magazinevoce.com.br') && (url.pathname.match(/^\/magazine([a-z0-9_-]+)/i) || [])[1];
  if (magalu) {
    const name = magalu.toLowerCase();
    if (ctx.accounts.magalu === name) return `<div class="msg ok">Loja Magalu <strong>${esc(name)}</strong> já conectada.</div>`;
    setTimeout(() => {
      document.getElementById('save-magalu').addEventListener('click', async e => {
        e.target.disabled = true;
        await saveAccount(session, 'magalu', name);
        e.target.closest('.card').outerHTML = `<div class="msg ok">Loja Magalu <strong>${esc(name)}</strong> conectada à Ofertiva!</div>`;
      });
    });
    return `<div class="card highlight"><h2>Loja do Magalu encontrada</h2>
      <p class="muted" style="margin:.3rem 0 .6rem">Nome da loja: <strong>${esc(name)}</strong></p>
      <button class="btn" id="save-magalu">Usar esta loja na Ofertiva</button></div>`;
  }

  if (url.hostname === 'associados.amazon.com.br') {
    const tags = await run(tab, findAmazonTags).catch(() => []);
    if (!tags || !tags.length) {
      return `<div class="msg warn">Não achei tags nesta página. Abra <a href="https://associados.amazon.com.br/home/account/tag/manage" target="_blank">Gerenciar IDs de rastreamento</a> e clique na extensão de novo.</div>`;
    }
    setTimeout(() => {
      document.querySelectorAll('[data-tag]').forEach(b => b.addEventListener('click', async () => {
        await saveAccount(session, 'amazon', b.dataset.tag);
        b.closest('.card').outerHTML = `<div class="msg ok">Tag da Amazon <strong>${esc(b.dataset.tag)}</strong> conectada à Ofertiva!</div>`;
      }));
    });
    return `<div class="card highlight"><h2>Tags da Amazon encontradas</h2>
      <p class="muted" style="margin-top:.3rem">Clique na tag que a Ofertiva deve usar${ctx.accounts.amazon ? ` (atual: <strong>${esc(ctx.accounts.amazon)}</strong>)` : ''}:</p>
      <div class="tag-list">${tags.map(t => `<button type="button" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  }
  return '';
}

function missingAccountWarning(marketplace, ctx) {
  if (marketplace === 'mercadolivre') {
    return '<div class="msg warn">Mercado Livre: gere o link na <strong>barra de afiliados do ML</strong> e cole no campo de cada produto. Sem o link, o produto fica salvo mas não entra na fila.</div>';
  }
  if (marketplace === 'shopee') {
    return '<div class="msg warn">Shopee: os links são gerados pela API oficial. Se a conta Shopee não estiver conectada no painel, o produto fica sem link de afiliado.</div>';
  }
  if (!ctx.accounts[marketplace]) {
    const how = marketplace === 'amazon'
      ? 'Abra a página <a href="https://associados.amazon.com.br/home/account/tag/manage" target="_blank">IDs de rastreamento</a> e clique na extensão.'
      : 'Abra a sua loja em magazinevoce.com.br e clique na extensão.';
    return `<div class="msg warn">Sua conta ${LABELS[marketplace]} ainda não está conectada: os produtos ficariam sem link de afiliado. ${how}</div>`;
  }
  return '';
}

async function renderPaired(session) {
  const tab = await activeTab();
  let ctx;
  try {
    ctx = await loadContext(session);
  } catch (error) {
    main.innerHTML = `<div class="msg err">Não consegui falar com a Ofertiva: ${esc(error.message)}</div>`;
    return;
  }

  const detection = await accountDetection(session, tab, ctx);
  let page = null;
  try {
    page = tab && /^https?:/.test(tab.url || '') ? await run(tab, extractPage) : null;
  } catch {
    page = null;
  }

  const campaignOptions = ctx.campaigns.map(c => `<option value="${esc(c.id)}">${esc(c.name)}${c.active ? '' : ' (pausada)'}</option>`).join('');
  const footer = `
    <div class="row" style="justify-content:space-between">
      <a href="#" id="panel">Abrir painel</a>
      <a href="#" id="logout" class="muted">Desconectar</a>
    </div>`;

  if (!page || !page.marketplace) {
    main.innerHTML = `${detection}
      <div class="card"><h2>Abra uma loja</h2>
        <p class="muted" style="margin-top:.3rem">Entre em uma página de produto ou de busca da <strong>Amazon, Magalu, Shopee ou Mercado Livre</strong> e clique na extensão para capturar os produtos.</p></div>
      ${footer}`;
    bindFooter();
    return;
  }

  const items = page.items;
  main.innerHTML = `${detection}
    <div class="card">
      <h2>${esc(LABELS[page.marketplace])} · ${items.length} produto${items.length === 1 ? '' : 's'} nesta ${page.page === 'produto' ? 'página' : 'lista'}</h2>
    </div>
    ${items.length ? `
      ${missingAccountWarning(page.marketplace, ctx)}
      <div>
        <label class="lbl" for="dest">Enviar para</label>
        <select id="dest">
          ${campaignOptions ? `<optgroup label="Fila da campanha">${campaignOptions}</optgroup>` : ''}
          <option value="">Só salvar nas ofertas</option>
        </select>
      </div>
      <label class="row"><input type="checkbox" id="all"${items.length === 1 ? ' checked' : ''}> <span>Marcar todos</span></label>
      <div class="items">${items.map((p, i) => `
        <label class="item">
          <input type="checkbox" data-i="${i}"${items.length === 1 ? ' checked' : ''}>
          ${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : '<span class="ph"></span>'}
          <span><span class="t">${esc(p.title)}</span><span class="p">${p.old_price ? `<s>${esc(brl(p.old_price))}</s>` : ''}${esc(brl(p.price))}</span></span>
          ${page.marketplace === 'mercadolivre' ? `<input type="url" data-link="${i}" placeholder="Cole o link gerado na barra de afiliados do ML">` : ''}
        </label>`).join('')}
      </div>
      <button class="btn" id="add" disabled>Adicionar</button>
      <div id="result"></div>` : `<div class="msg warn">Não encontrei produtos nesta página. Role a página até os produtos aparecerem e tente de novo.</div>`}
    ${footer}`;

  bindFooter();
  if (!items.length) return;

  const boxes = [...main.querySelectorAll('[data-i]')];
  const addBtn = document.getElementById('add');
  const refresh = () => {
    const n = boxes.filter(b => b.checked).length;
    addBtn.disabled = n === 0;
    const dest = document.getElementById('dest').value;
    addBtn.textContent = n ? `${dest ? 'Colocar na fila' : 'Salvar'} (${n})` : 'Marque os produtos';
  };
  main.addEventListener('change', refresh);
  document.getElementById('all').addEventListener('change', e => {
    boxes.forEach(b => { b.checked = e.target.checked; });
    refresh();
  });
  refresh();

  addBtn.addEventListener('click', async () => {
    addBtn.disabled = true;
    addBtn.textContent = 'Enviando…';
    const chosen = boxes.filter(b => b.checked).map(b => {
      const item = {...items[Number(b.dataset.i)]};
      const link = main.querySelector(`[data-link="${b.dataset.i}"]`);
      if (link && link.value.trim()) item.affiliate_url = link.value.trim();
      return item;
    });
    const campaignId = document.getElementById('dest').value || null;
    const results = await addProducts(session, chosen, {campaignId});
    const ok = results.filter(r => r.ok).length;
    const queued = results.filter(r => r.queued).length;
    const noLink = results.filter(r => r.ok && !r.affiliate).length;
    document.getElementById('result').innerHTML =
      `<div class="msg ${ok ? 'ok' : 'err'}">${ok} de ${results.length} salvos nas ofertas${campaignId ? ` · ${queued} na fila da campanha` : ''}.</div>` +
      (noLink ? `<div class="msg warn">${noLink} ficaram sem link de afiliado${campaignId ? ' e não entraram na fila' : ''}. Confira as contas em Contas de afiliado.</div>` : '') +
      results.filter(r => !r.ok).slice(0, 3).map(r => `<div class="msg err">${esc(r.title)}: ${esc(r.error)}</div>`).join('');
    addBtn.textContent = 'Concluído';
  });
}

function bindFooter() {
  const panel = document.getElementById('panel');
  if (panel) panel.addEventListener('click', e => { e.preventDefault(); openPanel('#/buscar'); });
  const out = document.getElementById('logout');
  if (out) {
    out.addEventListener('click', async e => {
      e.preventDefault();
      await logout();
      document.getElementById('who').textContent = '';
      renderNotPaired();
    });
  }
}

(async () => {
  const session = await getSession().catch(() => null);
  if (!session) {
    renderNotPaired();
    return;
  }
  document.getElementById('who').textContent = session.email || '';
  renderPaired(session);
})();

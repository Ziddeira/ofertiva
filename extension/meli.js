// Mercado Livre pela extensão (a API e os servidores são bloqueados pelo ML):
// - busca: abre a página de resultados numa aba em segundo plano e lê os produtos
// - links de afiliado: usa o Gerador de Links oficial (mercadolivre.com.br/afiliados/linkbuilder)
//   com a conta do usuário, um produto por vez, e devolve os links meli.la gerados.

const SEARCH_BASE = 'https://lista.mercadolivre.com.br/';
const LINKBUILDER = 'https://www.mercadolivre.com.br/afiliados/linkbuilder';
const TAB_TIMEOUT = 30000;

function problemFor(url) {
  let path = '';
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  if (/^\/(captcha|gz\/account-verification|security|errors\/validateCaptcha)/i.test(path)) return 'verificacao';
  if (/^\/(login|jms\/)/i.test(path)) return 'login';
  return null;
}

const STORE_NAMES = [
  [/mercadolivre|mercadolibre/, 'O Mercado Livre', 'mercadolivre.com.br'],
  [/amazon/, 'A Amazon', 'amazon.com.br'],
  [/kabum/, 'A KaBuM!', 'kabum.com.br'],
  [/terabyte/, 'A Terabyte', 'terabyteshop.com.br'],
  [/magazineluiza|magazinevoce/, 'O Magalu', 'magazineluiza.com.br']
];
function storeOf(url) {
  const hit = STORE_NAMES.find(([re]) => re.test(String(url)));
  return hit ? {name: hit[1], site: hit[2]} : {name: 'A loja', site: 'o site da loja'};
}
function messageFor(problem, url) {
  const {name, site} = storeOf(url);
  if (problem === 'verificacao') return `${name} pediu uma verificação ("Não sou um robô"). Abra ${site} no Chrome, conclua a verificação e tente de novo.`;
  if (problem === 'login') return 'Entre na sua conta do Mercado Livre neste Chrome (a mesma do Programa de Afiliados) e tente de novo.';
  return `${name} demorou para responder. Tente de novo.`;
}

function waitComplete(tabId, limit = TAB_TIMEOUT) {
  return new Promise(resolve => {
    // Lojas com anúncios carregando sem parar nunca ficam "completas": depois do limite, segue assim mesmo
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, limit);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then(tab => {
      if (tab.status === 'complete') listener(tabId, {status: 'complete'});
    }).catch(() => {});
  });
}

// Abre uma aba em segundo plano, roda `fn` nela e fecha
export async function inTab(url, func, args = []) {
  const tab = await chrome.tabs.create({url, active: false});
  try {
    await waitComplete(tab.id, 12000);
    const current = await chrome.tabs.get(tab.id);
    const problem = problemFor(current.url || '');
    if (problem) return {ok: false, problem, error: messageFor(problem, current.url)};
    // Algumas lojas recarregam a página logo depois de abrir (região, cookies): se a leitura for
    // interrompida, espera a página terminar de novo e tenta mais uma vez
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const [result] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func, args});
        if (result && result.result) return result.result;
      } catch {
        // página recarregou no meio da leitura
      }
      await new Promise(r => setTimeout(r, 1500));
      await waitComplete(tab.id).catch(() => {});
      const now = await chrome.tabs.get(tab.id);
      const again = problemFor(now.url || '');
      if (again) return {ok: false, problem: again, error: messageFor(again, now.url)};
    }
    return {ok: false, error: 'Não consegui ler a página da loja. Tente de novo.'};
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// ── Leitura dos resultados (roda dentro da página do ML) ──
function readResults() {
  const text = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const money = (frac, cents) => {
    if (!frac) return null;
    const n = Number(text(frac).replace(/\./g, '') + '.' + (cents ? text(cents) : '0'));
    return Number.isFinite(n) ? n : null;
  };
  const items = [];
  for (const card of document.querySelectorAll('.poly-card')) {
    const link = card.querySelector('.poly-component__title-wrapper a, a.poly-component__title');
    if (!link) continue;
    const href = link.href || '';
    // Anúncios patrocinados usam um link de rastreio do ML: ficam de fora (o Gerador precisa da página do produto)
    if (!/mercadolivre\.com\.br\//.test(href) || /click1\.|\/mclics\//.test(href)) continue;
    const id = (href.match(/\/(MLBU?)-?(\d{6,})/i) || []);
    if (!id[2]) continue;
    const current = card.querySelector('.poly-price__current');
    const previous = card.querySelector('.andes-money-amount--previous');
    const img = card.querySelector('img');
    const off = text(card.querySelector('.poly-price__discount-polylabel, .andes-money-amount__discount')).match(/(\d+)\s*%/);
    items.push({
      external_id: id[1].toUpperCase() + id[2],
      title: text(link).slice(0, 300),
      original_url: href.split('#')[0].split('?')[0],
      price: current ? money(current.querySelector('.andes-money-amount__fraction'), current.querySelector('.andes-money-amount__cents')) : null,
      old_price: previous ? money(previous.querySelector('.andes-money-amount__fraction'), previous.querySelector('.andes-money-amount__cents')) : null,
      discount_pct: off ? Number(off[1]) : null,
      image_url: img ? (img.getAttribute('data-src') || img.src || '').replace(/^\/\//, 'https://') : null,
      shop_name: text(card.querySelector('.poly-component__seller')).replace(/^Por\s+/i, '').slice(0, 120) || null,
      free_shipping: /gr[áa]tis/i.test(text(card.querySelector('.poly-component__shipping-v2, .poly-component__shipping'))),
      rating: text(card.querySelector('.poly-component__review-compacted')).slice(0, 40) || null
    });
  }
  // A paginação não tem links de verdade: a próxima página é o mesmo endereço com _Desde_<n> (48 por página)
  const nextBtn = document.querySelector('.andes-pagination__button--next');
  let next = null;
  if (nextBtn && !/disabled/.test(String(nextBtn.className))) {
    const from = Number((location.pathname.match(/_Desde_(\d+)/) || [])[1] || 1);
    const base = location.pathname.replace(/_Desde_\d+/, '').replace(/_NoIndex_True/, '');
    next = location.origin + base + '_Desde_' + (from + 48) + '_NoIndex_True';
  }
  return {ok: true, items, next};
}

export async function searchML({q, url}) {
  let target = url;
  if (!target) {
    const term = String(q || '').trim().slice(0, 100);
    if (!term) return {ok: false, error: 'Digite o que você quer buscar.'};
    target = SEARCH_BASE + encodeURIComponent(term.toLowerCase().replace(/\s+/g, '-'));
  }
  if (!/^https:\/\/lista\.mercadolivre\.com\.br\//.test(target)) return {ok: false, error: 'Endereço de busca inválido.'};
  return inTab(target, readResults);
}

// ── Gerador de Links (roda dentro da página do Gerador) ──
async function generateLinks(urls) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitFor = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(250);
    }
    return null;
  };
  const input = await waitFor(() => document.querySelector('textarea#url-0, textarea.andes-form-control__field--multiline:not([id^="textfield-copyLink"])'), 15000);
  if (!input) return {ok: false, error: 'O Gerador de Links do Mercado Livre não abriu. Confira se a sua conta de afiliado está ativa.'};
  const setValue = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', {bubbles: true}));
    el.dispatchEvent(new Event('change', {bubbles: true}));
  };
  const outputs = () => [...document.querySelectorAll('textarea[id^="textfield-copyLink"]')].map(t => t.value.trim()).join('\n');

  const links = [];
  for (const url of urls) {
    const before = outputs();
    setValue(input, url);
    const button = await waitFor(() => {
      const b = [...document.querySelectorAll('button')].find(x => /^\s*Gerar\s*$/.test(x.textContent));
      return b && !b.disabled ? b : null;
    }, 8000);
    if (!button) {
      links.push({url, error: 'O botão Gerar não ficou disponível.'});
      continue;
    }
    button.click();
    const after = await waitFor(() => {
      const now = outputs();
      return now && now !== before ? now : null;
    }, 30000);
    const found = after && (after.match(/https:\/\/(?:meli\.la|mercadolivre\.com(?:\.br)?\/(?:sec|social))\/\S+/g) || []);
    if (found && found.length) {
      links.push({url, link: found[found.length - 1]});
    } else {
      const alert = document.querySelector('.andes-snackbar--error, .andes-message--error, [role="alert"]');
      links.push({url, error: alert ? alert.textContent.trim().slice(0, 160) : 'O Gerador de Links não respondeu.'});
    }
    await sleep(600);
  }
  return {ok: true, links};
}

const PRODUCT_URL = /^https:\/\/(www\.|produto\.)?mercadolivre\.com\.br\/\S+$/;

export async function linksML(urls) {
  const list = (Array.isArray(urls) ? urls : []).map(String).filter(u => PRODUCT_URL.test(u)).slice(0, 30);
  if (!list.length) return {ok: false, error: 'Nenhum link de produto do Mercado Livre para converter.'};
  const out = {ok: true, links: []};
  // Até 10 por aba, para não ficar presa numa aba só por muito tempo
  for (let i = 0; i < list.length; i += 10) {
    const part = await inTab(LINKBUILDER, generateLinks, [list.slice(i, i + 10)]);
    if (!part || !part.ok) return part || {ok: false, error: 'Não consegui usar o Gerador de Links.'};
    out.links.push(...part.links);
  }
  return out;
}

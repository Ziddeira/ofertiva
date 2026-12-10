// Busca da Amazon, KaBuM! e Terabyte pela extensão: abre a página de resultados numa aba em segundo plano
// do Chrome do usuário (as lojas bloqueiam buscas feitas por servidores) e lê os produtos.
// O link de afiliado é montado no painel (tag da Amazon, Awin da KaBuM!, código p= da Terabyte).
import {inTab} from './meli.js';

// Roda dentro da página de resultados. `store` escolhe o leitor.
async function readStore(store) {
  const text = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const brl = s => {
    const m = String(s || '').match(/R\$\s*([\d.]+(?:,\d{2})?)/);
    if (!m) return null;
    const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const img = el => (el ? el.getAttribute('data-src') || el.currentSrc || el.src || null : null);
  const free = s => /(frete|entrega|envio)\s+gr[áa]tis(?!\s*(acima|a partir|para compras|em compras|nas compras|para membros|com prime))/i.test(String(s || ''));

  // Cards sem classes estáveis: sobe do link do produto até o maior bloco com um produto só
  const cardsByLink = (selector, idOf) => {
    const seen = new Set();
    const out = [];
    for (const a of document.querySelectorAll(selector)) {
      if (!idOf(a.href)) continue;
      let el = a;
      while (el.parentElement && el.parentElement !== document.body) {
        const ids = new Set([...el.parentElement.querySelectorAll(selector)].map(x => idOf(x.href)).filter(Boolean));
        if (ids.size > 1) break;
        el = el.parentElement;
      }
      if (!seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
    }
    return out;
  };
  const longestText = card => [...card.querySelectorAll('*')]
    .filter(e => e.children.length === 0 && !/R\$/.test(e.textContent))
    .map(e => text(e)).sort((a, b) => b.length - a.length)[0] || '';

  const READERS = {
    amazon: {
      cards: () => [...document.querySelectorAll('[data-component-type="s-search-result"][data-asin], div.s-result-item[data-asin]:not([data-asin=""])')],
      read(card) {
        const asin = (card.getAttribute('data-asin') || '').toUpperCase();
        if (!/^[A-Z0-9]{10}$/.test(asin)) return null;
        const h2 = card.querySelector('h2');
        const whole = text(card.querySelector('.a-price:not(.a-text-price) .a-price-whole')).replace(/[^\d.]/g, '');
        const frac = text(card.querySelector('.a-price:not(.a-text-price) .a-price-fraction')).replace(/\D/g, '');
        const price = brl(text(card.querySelector('.a-price:not(.a-text-price) .a-offscreen'))) || (whole ? brl(`R$ ${whole},${frac || '00'}`) : null);
        const old = brl(text(card.querySelector('.a-price.a-text-price .a-offscreen')));
        return {
          external_id: asin,
          title: (text(h2) || (h2 ? h2.getAttribute('aria-label') || '' : '')).replace(/^Anúncio patrocinado\s*[–-]\s*/i, '').slice(0, 300),
          original_url: `https://www.amazon.com.br/dp/${asin}`,
          price,
          old_price: old && price && old > price ? old : null,
          image_url: img(card.querySelector('img.s-image')),
          free_shipping: free(card.textContent),
          rating: text(card.querySelector('[aria-label*="de 5 estrelas"], .a-icon-alt')).slice(0, 40) || null,
          sponsored: /Patrocinado/i.test(text(card.querySelector('.puis-sponsored-label-text, .s-label-popover-default')) || '')
        };
      },
      next: () => {
        const a = document.querySelector('a.s-pagination-next');
        return a && !a.getAttribute('aria-disabled') ? a.href : null;
      }
    },
    kabum: {
      cards: () => cardsByLink('a[href*="/produto/"]', h => (String(h).match(/\/produto\/(\d+)/) || [])[1]),
      read(card) {
        const link = card.matches('a[href*="/produto/"]') ? card : card.querySelector('a[href*="/produto/"]');
        const id = link && (link.href.match(/\/produto\/(\d+)/) || [])[1];
        if (!id) return null;
        const struck = [...card.querySelectorAll('[class*="line-through"], s, del')].map(e => brl(text(e))).find(Boolean);
        const price = brl(text(card));
        return {
          external_id: id,
          title: (text(card.querySelector('[class*="line-clamp"], h2, h3')) || longestText(card)).slice(0, 300),
          original_url: `https://www.kabum.com.br/produto/${id}/${(link.href.split('/produto/' + id + '/')[1] || '').split(/[?#]/)[0]}`.replace(/\/$/, ''),
          price,
          old_price: struck && price && struck > price ? struck : null,
          image_url: img(card.querySelector('img')),
          free_shipping: free(card.textContent),
          sponsored: /Patrocinado/i.test(card.textContent)
        };
      },
      next: () => null
    },
    terabyte: {
      cards: () => [...document.querySelectorAll('.product-item-frame')],
      read(card) {
        const link = card.querySelector('a[href*="/produto/"]');
        const id = link && (link.href.match(/\/produto\/(\d+)/) || [])[1];
        if (!id) return null;
        const all = text(card);
        const old = brl((all.match(/De:\s*(R\$\s*[\d.]+,\d{2})/) || [])[1]);
        const price = brl((all.match(/por:\s*(R\$\s*[\d.]+,\d{2})/) || [])[1] || all);
        const off = (all.match(/-(\d+)%/) || [])[1];
        return {
          external_id: id,
          title: (text(card.querySelector('h2, h3')) || longestText(card)).slice(0, 300),
          original_url: link.href.split(/[?#]/)[0],
          price,
          old_price: old && price && old > price ? old : null,
          discount_pct: off ? Number(off) : null,
          image_url: img(card.querySelector('img')),
          free_shipping: free(all)
        };
      },
      next: () => null
    }
  };

  const reader = READERS[store];
  if (!reader) return {ok: false, error: 'Loja não suportada.'};
  const robotCheck = () => Boolean(document.querySelector('form[action*="validateCaptcha"], #captchacharacters, iframe[src*="captcha"]'));
  // Espera a lista aparecer e parar de crescer (as lojas montam os produtos depois de abrir)
  for (let waited = 0, last = -1, stable = 0; waited < 15000; waited += 500) {
    const n = reader.cards().length;
    stable = n > 0 && n === last ? stable + 1 : 0;
    last = n;
    if (stable >= 2) break;
    await new Promise(r => setTimeout(r, 500));
  }
  if (robotCheck()) {
    return {ok: false, problem: 'verificacao', error: 'A loja pediu uma verificação ("Não sou um robô"). Abra o site da loja no Chrome, conclua a verificação e tente de novo.'};
  }
  const items = [];
  const seen = new Set();
  for (const card of reader.cards()) {
    let item = null;
    try {
      item = reader.read(card);
    } catch {
      item = null;
    }
    if (!item || !item.title || !item.price || seen.has(item.external_id)) continue;
    seen.add(item.external_id);
    items.push(item);
    if (items.length >= 80) break;
  }
  // Sem produtos: devolve o que a página tinha, para dar para entender o que aconteceu
  const diag = items.length ? undefined : {
    page: document.title.slice(0, 120), path: location.pathname.slice(0, 120), cards: reader.cards().length,
    sample: reader.cards().slice(0, 2).map(c => text(c).slice(0, 160))
  };
  return {ok: true, items, next: reader.next(), diag};
}

const SEARCH = {
  amazon: q => `https://www.amazon.com.br/s?k=${encodeURIComponent(q)}`,
  kabum: q => `https://www.kabum.com.br/busca/${encodeURIComponent(q.toLowerCase().replace(/\s+/g, '-'))}`,
  terabyte: q => `https://www.terabyteshop.com.br/busca?str=${encodeURIComponent(q)}`
};
const ALLOWED = {
  amazon: /^https:\/\/www\.amazon\.com\.br\/s\?/,
  kabum: /^https:\/\/www\.kabum\.com\.br\//,
  terabyte: /^https:\/\/www\.terabyteshop\.com\.br\/busca\?/
};

export async function searchStore({store, q, url}) {
  if (!SEARCH[store]) return {ok: false, error: 'Loja não suportada.'};
  let target = url;
  if (!target) {
    const term = String(q || '').trim().slice(0, 100);
    if (!term) return {ok: false, error: 'Digite o que você quer buscar.'};
    target = SEARCH[store](term);
  }
  if (!ALLOWED[store].test(target)) return {ok: false, error: 'Endereço de busca inválido.'};
  return inTab(target, readStore, [store]);
}

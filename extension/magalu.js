// Magalu pela extensão: a busca abre a página de resultados numa aba em segundo plano do Chrome do usuário
// (o Magalu bloqueia buscas feitas por servidores) e lê os produtos. O link de afiliado não precisa de gerador:
// é o mesmo caminho do produto na loja do usuário em magazinevoce.com.br (o painel monta).
import {inTab} from './meli.js';

const SEARCH_BASE = 'https://www.magazineluiza.com.br/busca/';

// Roda dentro da página de resultados do Magalu (espera os produtos aparecerem: a página monta a lista depois de abrir)
async function readMagalu() {
  const count = () => document.querySelectorAll('[data-testid="product-card-container"]').length;
  for (let waited = 0, last = -1, stable = 0; waited < 15000; waited += 500) {
    const n = count();
    stable = n > 0 && n === last ? stable + 1 : 0;
    last = n;
    if (stable >= 2) break; // mesma quantidade por 1 s: lista pronta
    if (n === 0 && /Nenhum resultado|não encontramos/i.test(document.body ? document.body.innerText : '')) break;
    await new Promise(r => setTimeout(r, 500));
  }
  const text = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const brl = s => {
    const m = String(s || '').match(/R\$\s*([\d.]+,\d{2})/);
    return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : null;
  };
  const items = [];
  const seen = new Set();
  for (const card of document.querySelectorAll('[data-testid="product-card-container"]')) {
    const link = card.querySelector('a[data-testid="product-card-link"], a[href*="/p/"]') || card.closest('a');
    if (!link || !link.href) continue;
    let url;
    try {
      url = new URL(link.href);
    } catch {
      continue;
    }
    const id = (url.pathname.match(/\/p\/([a-z0-9]+)/i) || [])[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const img = card.querySelector('[data-testid="product-card-media"] img, img');
    const off = (card.innerText.match(/(\d+)\s*%\s*OFF/i) || [])[1];
    items.push({
      external_id: id,
      title: text(card.querySelector('[data-testid="product-card-title"]')).slice(0, 300),
      original_url: url.origin + url.pathname,
      price: brl(text(card.querySelector('[data-testid="product-card-price-final"]'))),
      old_price: brl(text(card.querySelector('[data-testid="price-original"]'))),
      discount_pct: off ? Number(off) : null,
      image_url: img ? (img.currentSrc || img.src || '') : null,
      free_shipping: /frete\s+gr[áa]tis/i.test(card.innerText),
      rating: text(card.querySelector('[data-testid="product-card-rating"]')).slice(0, 40) || null,
      sponsored: !!card.querySelector('[data-testid="product-card-sponsored"]')
    });
  }
  // Próxima página: ?page=N+1, se o link existir na paginação
  const page = Number(new URL(location.href).searchParams.get('page') || 1);
  const hasNext = [...document.querySelectorAll('a[href*="page="]')].some(a => {
    try {
      return Number(new URL(a.href).searchParams.get('page')) === page + 1;
    } catch {
      return false;
    }
  });
  let next = null;
  if (hasNext) {
    const u = new URL(location.href);
    u.searchParams.set('page', String(page + 1));
    next = u.href;
  }
  return {ok: true, items, next};
}

export async function searchMagalu({q, url}) {
  let target = url;
  if (!target) {
    const term = String(q || '').trim().slice(0, 100);
    if (!term) return {ok: false, error: 'Digite o que você quer buscar.'};
    target = SEARCH_BASE + encodeURIComponent(term.toLowerCase()).replace(/%20/g, '+') + '/';
  }
  if (!/^https:\/\/www\.magazineluiza\.com\.br\/busca\//.test(target)) return {ok: false, error: 'Endereço de busca inválido.'};
  const out = await inTab(target, readMagalu);
  if (out && out.ok && !out.items.length) {
    out.note = 'Nenhum produto encontrado (ou o Magalu pediu uma verificação: abra magazineluiza.com.br no Chrome e tente de novo).';
  }
  return out;
}

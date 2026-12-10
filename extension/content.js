// Coloca um botão da Ofertiva em cada produto das lojas. Clicar captura (ou descaptura) o produto,
// que aparece no painel lateral da extensão. Roda só nos sites das lojas (ver manifest).
(() => {
  'use strict';
  if (window.__ofertivaContent) return;
  window.__ofertivaContent = true;

  const ICON = chrome.runtime.getURL('icons/icon32.png');
  const host = location.hostname.replace(/^www\./, '');

  // ── Utilidades de leitura ──
  const money = text => {
    if (!text) return null;
    const clean = String(text).replace(/\s/g, '').replace(/[^\d,.]/g, '');
    if (!clean) return null;
    const n = parseFloat(clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean);
    return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  };
  const firstBrl = text => money((String(text || '').match(/R\$\s*[\d.]+(,\d{2})?/) || [])[0]);
  const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const abs = href => {
    try {
      return new URL(href, location.href).href;
    } catch {
      return null;
    }
  };
  const meta = name => {
    const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
    return el ? el.content : '';
  };
  const jsonLd = () => {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const nodes = [].concat((JSON.parse(s.textContent))['@graph'] || JSON.parse(s.textContent));
        const p = nodes.find(n => n && (n['@type'] === 'Product' || (Array.isArray(n['@type']) && n['@type'].includes('Product'))));
        if (!p) continue;
        const offer = [].concat(p.offers || [])[0] || {};
        const img = [].concat(p.image || [])[0];
        return {title: p.name, price: money(offer.price || offer.lowPrice), image_url: typeof img === 'string' ? img : img && img.url};
      } catch {
        // JSON inválido: ignora
      }
    }
    return {};
  };
  const imgSrc = el => (el ? el.getAttribute('data-src') || el.currentSrc || el.src : null);
  // Frete grátis: só quando a loja mostra sem condição ("Frete grátis", "Chegará grátis", "Entrega GRÁTIS").
  // "Frete grátis acima de R$ 79" e parecidos não contam. É uma leitura de melhor esforço: dá para desmarcar no painel.
  const FREE = /(frete|envio|entrega|chegar[áa])\s+(?:\w+\s+)?gr[áa]tis(?!\s*(acima|a partir|para compras|em compras|nas compras|em pedidos|para membros|para assinantes|com prime))/i;
  const freeText = text => FREE.test(String(text || '').replace(/\s+/g, ' '));
  const freeIn = root => {
    if (!root) return false;
    const spots = root.querySelectorAll('[class*="shipping" i], [class*="delivery" i], [class*="frete" i], [data-testid*="shipping" i], [id*="delivery" i]');
    return [...spots].some(el => freeText(el.textContent));
  };

  // Cards de lojas sem classes estáveis: sobe a partir do link do produto até o maior bloco
  // que ainda contém só esse produto (KaBuM!, Terabyte, AliExpress)
  const cardsByLink = (selector, idOf) => () => {
    const seen = new Set();
    const cards = [];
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
        cards.push(el);
      }
    }
    return cards;
  };
  const linkIn = (card, selector) => (card.matches(selector) ? card : card.querySelector(selector));
  // Título = texto mais longo do card que não é preço
  const longestText = card => [...card.querySelectorAll('*')]
    .filter(e => e.children.length === 0 && !/R\$/.test(e.textContent))
    .map(e => txt(e)).sort((a, b) => b.length - a.length)[0] || '';
  const kabumId = h => (String(h).match(/kabum\.com\.br\/produto\/(\d+)/) || [])[1];
  const teraId = h => (String(h).match(/terabyteshop\.com\.br\/produto\/(\d+)/) || [])[1];
  const aliId = h => (String(h).match(/aliexpress\.[a-z.]+\/item\/(\d+)\.html/) || [])[1];

  // ── Adaptadores por loja ──
  // cards(): elementos de produto em listas/carrosséis · read(card): dados do produto
  // page(): página de um produto (âncora para o botão + leitura)
  const SITES = [
    {
      key: 'magalu',
      test: /(^|\.)(magazineluiza|magazinevoce)\.com\.br$/,
      cards: () => document.querySelectorAll('[data-testid="product-card-container"]'),
      read(card) {
        const link = card.querySelector('[data-testid="product-card-link"], a[href*="/p/"]') || card.closest('a');
        const url = link && abs(link.getAttribute('href'));
        if (!url) return null;
        return {
          title: txt(card.querySelector('[data-testid="product-card-title"], [data-testid="product-title"]')),
          price: firstBrl(txt(card.querySelector('[data-testid="product-card-price-final"], [data-testid="price-value"]'))),
          old_price: firstBrl(txt(card.querySelector('[data-testid="price-original"]'))),
          image_url: imgSrc(card.querySelector('img')),
          external_id: (new URL(url).pathname.match(/\/p\/([a-z0-9]+)/i) || [])[1] || null,
          original_url: url.split('?')[0],
          free_shipping: freeText(card.textContent)
        };
      },
      page() {
        if (!/\/p\/[a-z0-9]+/i.test(location.pathname)) return null;
        const anchor = document.querySelector('[data-testid="heading-product-title"], h1');
        if (!anchor) return null;
        return {
          anchor,
          read: () => {
            const ld = jsonLd();
            return {
              title: ld.title || txt(anchor),
              price: ld.price || firstBrl(txt(document.querySelector('[data-testid="price-value"]'))),
              old_price: firstBrl(txt(document.querySelector('[data-testid="price-original"]'))),
              image_url: ld.image_url || meta('og:image'),
              external_id: (location.pathname.match(/\/p\/([a-z0-9]+)/i) || [])[1],
              original_url: location.origin + location.pathname,
              free_shipping: freeIn(document)
            };
          }
        };
      }
    },
    {
      key: 'amazon',
      test: /(^|\.)amazon\.com\.br$/,
      cards: () => document.querySelectorAll('[data-component-type="s-search-result"][data-asin], [data-asin][data-component-type="sp-sponsored-result"]'),
      read(card) {
        const asin = (card.getAttribute('data-asin') || '').toUpperCase();
        if (!/^[A-Z0-9]{10}$/.test(asin)) return null;
        const h2 = card.querySelector('h2');
        return {
          title: txt(h2) || (h2 ? (h2.getAttribute('aria-label') || '').replace(/^Anúncio patrocinado\s*[–-]\s*/i, '') : ''),
          price: money(txt(card.querySelector('.a-price:not(.a-text-price) .a-offscreen'))),
          old_price: money(txt(card.querySelector('.a-price.a-text-price .a-offscreen'))),
          image_url: imgSrc(card.querySelector('img.s-image')),
          external_id: asin,
          original_url: `https://www.amazon.com.br/dp/${asin}`,
          free_shipping: freeText(card.textContent)
        };
      },
      page() {
        const asin = (location.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i) || [])[1];
        const anchor = document.querySelector('#titleSection, #productTitle');
        if (!asin || !anchor) return null;
        return {
          anchor,
          read: () => {
            const box = document.querySelector('#corePriceDisplay_desktop_feature_div, #corePrice_feature_div, #apex_desktop');
            const img = document.querySelector('#landingImage, #imgBlkFront');
            return {
              title: txt(document.querySelector('#productTitle')),
              price: money(txt(box && box.querySelector('.a-price:not(.a-text-price) .a-offscreen'))),
              old_price: money(txt([...document.querySelectorAll('.basisPrice .a-offscreen, [data-a-strike="true"] .a-offscreen')].find(e => e.textContent.trim()))),
              image_url: img ? (img.getAttribute('data-old-hires') || img.src) : meta('og:image'),
              external_id: asin.toUpperCase(),
              original_url: `https://www.amazon.com.br/dp/${asin.toUpperCase()}`,
              free_shipping: freeText((document.querySelector('#deliveryBlockMessage, #mir-layout-DELIVERY_BLOCK') || {}).textContent)
            };
          }
        };
      }
    },
    {
      key: 'mercadolivre',
      test: /(^|\.)mercadolivre\.com\.br$/,
      cards: () => document.querySelectorAll('.poly-card, .ui-search-result__wrapper'),
      read(card) {
        const link = card.querySelector('a.poly-component__title, a.ui-search-link, h3 a, a[href*="MLB"]');
        const url = link && abs(link.getAttribute('href'));
        // Anúncios patrocinados levam a um link de rastreio do ML, que o Gerador de Links não aceita
        if (!url || /click1\.|\/mclics\//.test(url)) return null;
        const m = url.match(/\/(MLBU?)-?(\d{6,})/i) || [];
        const id = m[2] ? m[1].toUpperCase().replace(/^MLB/, '') + m[2] : null;
        const cur = card.querySelector('.poly-price__current .andes-money-amount__fraction');
        const cents = card.querySelector('.poly-price__current .andes-money-amount__cents');
        return {
          title: txt(link) || txt(card.querySelector('.poly-component__title, h2, h3')),
          price: money(txt(cur) + (cents ? ',' + txt(cents) : '')),
          old_price: money(txt(card.querySelector('s .andes-money-amount__fraction, .andes-money-amount--previous .andes-money-amount__fraction'))),
          image_url: imgSrc(card.querySelector('img')),
          external_id: id ? 'MLB' + id : null,
          original_url: url.split('#')[0].split('?')[0],
          free_shipping: freeText(card.textContent)
        };
      },
      page() {
        const id = (location.href.match(/MLB-?(\d{6,})/i) || [])[1];
        const anchor = document.querySelector('h1.ui-pdp-title, h1');
        if (!id || !anchor) return null;
        return {
          anchor,
          read: () => {
            const ld = jsonLd();
            const cur = document.querySelector('.ui-pdp-price__second-line .andes-money-amount__fraction');
            const cents = document.querySelector('.ui-pdp-price__second-line .andes-money-amount__cents');
            return {
              title: ld.title || txt(anchor),
              price: ld.price || money(txt(cur) + (cents ? ',' + txt(cents) : '')),
              old_price: money(txt(document.querySelector('.ui-pdp-price__original-value .andes-money-amount__fraction'))),
              image_url: ld.image_url || meta('og:image'),
              external_id: 'MLB' + id,
              original_url: location.origin + location.pathname,
              free_shipping: freeIn(document)
            };
          }
        };
      }
    },
    {
      key: 'shopee',
      test: /(^|\.)shopee\.com\.br$/,
      cards: () => [...document.querySelectorAll('a[href*="-i."]')]
        .map(a => a.closest('li, [class*="shopee-search-item-result__item"]') || a)
        .filter((el, i, arr) => arr.indexOf(el) === i),
      read(card) {
        const link = card.matches('a') ? card : card.querySelector('a[href*="-i."]');
        const url = link && abs(link.getAttribute('href'));
        const m = url && url.match(/-i\.(\d+)\.(\d+)/);
        if (!m) return null;
        const img = card.querySelector('img');
        return {
          title: (img && img.alt) || txt(card).slice(0, 200),
          price: firstBrl(txt(card)),
          image_url: imgSrc(img),
          external_id: m[2],
          original_url: url.split('?')[0],
          free_shipping: freeText(card.textContent)
        };
      },
      page() {
        const m = location.pathname.match(/-i\.(\d+)\.(\d+)|\/product\/(\d+)\/(\d+)/);
        const anchor = document.querySelector('h1, [class*="product-briefing"] span');
        if (!m || !anchor) return null;
        return {
          anchor,
          read: () => {
            const ld = jsonLd();
            return {
              title: ld.title || meta('og:title') || txt(anchor),
              price: ld.price,
              image_url: ld.image_url || meta('og:image'),
              external_id: m[2] || m[4],
              original_url: location.origin + location.pathname,
              free_shipping: freeIn(document)
            };
          }
        };
      }
    }
  ];

  SITES.push(
    {
      key: 'kabum',
      test: /(^|\.)kabum\.com\.br$/,
      cards: cardsByLink('a[href*="/produto/"]', kabumId),
      read(card) {
        const link = linkIn(card, 'a[href*="/produto/"]');
        const id = link && kabumId(link.href);
        if (!id) return null;
        const img = card.querySelector('img');
        return {
          title: txt(card.querySelector('[class*="line-clamp"], h2, h3')) || longestText(card) || (img && img.alt),
          price: firstBrl(txt(card)),
          image_url: imgSrc(img),
          external_id: id,
          original_url: link.href.split('?')[0].split('#')[0],
          free_shipping: freeText(card.textContent)
        };
      },
      page() {
        const id = kabumId(location.href);
        const anchor = document.querySelector('h1');
        if (!id || !anchor) return null;
        return {
          anchor,
          read: () => {
            const ld = jsonLd();
            const struck = [...document.querySelectorAll('[class*="line-through"], s, del')].map(e => firstBrl(txt(e))).find(Boolean);
            return {
              title: ld.title || txt(anchor),
              price: ld.price || firstBrl(txt(document.querySelector('h4, [class*="finalPrice" i]'))),
              old_price: struck || null,
              image_url: ld.image_url || meta('og:image'),
              external_id: id,
              original_url: location.origin + location.pathname,
              free_shipping: freeIn(document) || /frete\s+gr[áa]tis/i.test(txt(document.querySelector('main')) || '')
            };
          }
        };
      }
    },
    {
      key: 'terabyte',
      test: /(^|\.)terabyteshop\.com\.br$/,
      cards: () => [...document.querySelectorAll('.product-item-frame')].filter(c => c.querySelector('a[href*="/produto/"]')),
      read(card) {
        const link = card.querySelector('a[href*="/produto/"]');
        const id = link && teraId(link.href);
        if (!id) return null;
        const text = txt(card);
        const old = (text.match(/De:\s*(R\$\s*[\d.]+,\d{2})/) || [])[1];
        const now = (text.match(/por:\s*(R\$\s*[\d.]+,\d{2})/) || [])[1];
        return {
          title: txt(card.querySelector('h2, h3')) || longestText(card),
          price: firstBrl(now || text),
          old_price: old ? firstBrl(old) : null,
          image_url: imgSrc(card.querySelector('img')),
          external_id: id,
          original_url: link.href.split('?')[0].split('#')[0],
          free_shipping: freeText(card.textContent)
        };
      },
      page() {
        const id = teraId(location.href);
        const anchor = document.querySelector('h1');
        if (!id || !anchor) return null;
        return {
          anchor,
          read: () => {
            const ld = jsonLd();
            const body = txt(document.querySelector('main') || document.body);
            const old = (body.match(/De:\s*(R\$\s*[\d.]+,\d{2})/) || [])[1];
            return {
              title: ld.title || txt(anchor),
              price: ld.price,
              old_price: old ? firstBrl(old) : null,
              image_url: ld.image_url || meta('og:image'),
              external_id: id,
              original_url: location.origin + location.pathname,
              free_shipping: freeIn(document) || /frete\s+gr[áa]tis/i.test(body)
            };
          }
        };
      }
    },
    {
      key: 'aliexpress',
      test: /(^|\.)aliexpress\.(com|us)$/,
      cards: cardsByLink('a[href*="/item/"]', aliId),
      read(card) {
        const link = linkIn(card, 'a[href*="/item/"]');
        const id = link && aliId(link.href);
        if (!id) return null;
        const img = card.querySelector('img');
        return {
          title: txt(card.querySelector('h3, [role="heading"]')) || longestText(card) || (img && img.alt),
          price: firstBrl(txt(card)),
          image_url: imgSrc(img),
          external_id: id,
          original_url: `https://pt.aliexpress.com/item/${id}.html`,
          free_shipping: /frete\s+gr[áa]tis/i.test(card.textContent)
        };
      },
      page() {
        const id = aliId(location.href);
        const anchor = document.querySelector('h1, [data-pl="product-title"]');
        if (!id || !anchor) return null;
        return {
          anchor,
          read: () => ({
            title: txt(anchor) || meta('og:title'),
            price: firstBrl(txt(document.querySelector('[class*="price--current" i], [class*="product-price-current" i], [class*="price-default--current" i]'))),
            old_price: firstBrl(txt(document.querySelector('[class*="price--original" i], [class*="product-price-original" i], [class*="price-default--original" i]'))),
            image_url: meta('og:image'),
            external_id: id,
            original_url: `https://pt.aliexpress.com/item/${id}.html`,
            free_shipping: /frete\s+gr[áa]tis/i.test(txt(document.querySelector('[class*="shipping" i], [class*="delivery" i]')))
          })
        };
      }
    }
  );

  const site = SITES.find(s => s.test.test(host));
  if (!site) return;

  // ── Estado: produtos capturados (guardados pela extensão) ──
  let captured = new Set();
  const keyOf = item => `${site.key}:${item.external_id || item.original_url}`;
  chrome.storage.local.get('captured').then(({captured: list}) => {
    captured = new Set((list || []).map(i => i.key));
    refreshAll();
  });
  chrome.storage.onChanged.addListener(changes => {
    if (changes.captured) {
      captured = new Set((changes.captured.newValue || []).map(i => i.key));
      refreshAll();
    }
  });

  // ── Botão ──
  const STYLE = `
    .ofx-btn{position:absolute;top:8px;right:8px;z-index:30;display:grid;place-items:center;width:36px;height:36px;
      border:2px solid #fff;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer;
      padding:0;transition:transform .15s, box-shadow .15s}
    .ofx-btn:hover{transform:scale(1.08);box-shadow:0 3px 12px rgba(0,0,0,.35)}
    .ofx-btn img{width:22px;height:22px;border-radius:6px;pointer-events:none}
    .ofx-btn.ofx-on{border-color:#ffc727;box-shadow:0 0 0 3px rgba(255,199,39,.5),0 2px 8px rgba(0,0,0,.25)}
    .ofx-btn.ofx-on::after{content:'✓';position:absolute;right:-4px;bottom:-4px;display:grid;place-items:center;
      width:16px;height:16px;border-radius:50%;background:#1d1400;color:#ffc727;font:700 11px/1 system-ui}
    .ofx-inline{position:relative;top:auto;right:auto;display:inline-grid;vertical-align:middle;margin-left:10px}
    .ofx-host{position:relative}
    .ofx-toast{position:fixed;right:18px;bottom:18px;z-index:2147483647;padding:10px 14px;border-radius:10px;
      background:#0b1526;color:#ecf3ff;font:600 13px/1.4 system-ui;box-shadow:0 8px 24px rgba(0,0,0,.35)}`;
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.documentElement.appendChild(style);

  let toastTimer;
  function toast(message) {
    let el = document.querySelector('.ofx-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'ofx-toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function makeButton(readFn, inline) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ofx-btn' + (inline ? ' ofx-inline' : '');
    btn.title = 'Capturar para a Ofertiva';
    btn.setAttribute('aria-label', 'Capturar produto para a Ofertiva');
    btn.innerHTML = `<img src="${ICON}" alt="">`;
    btn._ofxRead = readFn;
    btn.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      const item = readFn();
      if (!item || !item.title || !item.original_url) {
        toast('Não consegui ler este produto.');
        return;
      }
      item.marketplace = site.key;
      item.key = keyOf(item);
      const res = await chrome.runtime.sendMessage({type: 'toggleCapture', item});
      toast(res && res.captured ? '✓ Produto capturado — veja no painel da Ofertiva' : 'Produto removido da captura');
    }, true);
    return btn;
  }

  function refreshButton(btn) {
    try {
      const item = btn._ofxRead();
      const on = Boolean(item && captured.has(keyOf(item)));
      btn.classList.toggle('ofx-on', on);
      btn.title = on ? 'Capturado (clique para remover)' : 'Capturar para a Ofertiva';
    } catch {
      // card mudou: ignora
    }
  }

  function refreshAll() {
    document.querySelectorAll('.ofx-btn').forEach(refreshButton);
  }

  function decorate() {
    for (const card of site.cards()) {
      if (card.querySelector(':scope > .ofx-btn')) continue;
      const item = site.read(card);
      if (!item || !item.title) continue;
      if (getComputedStyle(card).position === 'static') card.classList.add('ofx-host');
      const btn = makeButton(() => site.read(card), false);
      card.appendChild(btn);
      refreshButton(btn);
    }
    const page = site.page();
    if (page && !page.anchor.querySelector('.ofx-btn') && !(page.anchor.nextElementSibling || {}).classList?.contains('ofx-btn')) {
      const btn = makeButton(page.read, true);
      page.anchor.appendChild(btn);
      refreshButton(btn);
    }
  }

  // Lojas carregam produtos aos poucos (rolagem, carrosséis): observa a página
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      decorate();
    }, 400);
  };
  new MutationObserver(schedule).observe(document.documentElement, {childList: true, subtree: true});
  decorate();

  // Painel lateral pede "capturar todos desta página"
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === 'readAll') {
      const items = [];
      const page = site.page();
      if (page) items.push(page.read());
      for (const card of site.cards()) {
        const item = site.read(card);
        if (item) items.push(item);
      }
      const unique = [];
      for (const item of items) {
        if (!item || !item.title || !item.original_url) continue;
        item.marketplace = site.key;
        item.key = keyOf(item);
        if (!unique.some(u => u.key === item.key)) unique.push(item);
      }
      sendResponse({marketplace: site.key, items: unique});
    }
    return false;
  });
})();

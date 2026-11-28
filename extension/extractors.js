// Funções injetadas na aba ativa (chrome.scripting.executeScript). Precisam ser autossuficientes:
// nada de variáveis de fora, porque rodam dentro da página do marketplace.

export function extractPage() {
  const host = location.hostname.replace(/^www\./, '');
  const marketplace =
    /(^|\.)amazon\.com\.br$/.test(host) ? 'amazon' :
    /(^|\.)(magazineluiza|magazinevoce)\.com\.br$/.test(host) ? 'magalu' :
    /(^|\.)mercadolivre\.com\.br$/.test(host) ? 'mercadolivre' :
    /(^|\.)shopee\.com\.br$/.test(host) ? 'shopee' : null;
  if (!marketplace) return {marketplace: null, items: []};

  const money = text => {
    if (!text) return null;
    const clean = String(text).replace(/\s/g, '').replace(/[^\d,.]/g, '');
    if (!clean) return null;
    const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
    const n = parseFloat(normalized);
    return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  };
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

  // Dados estruturados (JSON-LD) da página de produto — padrão usado por várias lojas
  const fromJsonLd = () => {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try {
        data = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const nodes = [].concat(data['@graph'] || data);
      const product = nodes.find(n => n && (n['@type'] === 'Product' || (Array.isArray(n['@type']) && n['@type'].includes('Product'))));
      if (!product) continue;
      const offers = [].concat(product.offers || []);
      const offer = offers[0] || {};
      const price = money(offer.price || offer.lowPrice || (offer.priceSpecification && offer.priceSpecification.price));
      return {
        title: product.name,
        image_url: [].concat(product.image || [])[0] && (typeof [].concat(product.image)[0] === 'string' ? [].concat(product.image)[0] : [].concat(product.image)[0].url),
        price,
        sku: product.sku || product.productID || null
      };
    }
    return null;
  };

  const items = [];
  const push = item => {
    if (!item.title || !item.original_url) return;
    if (items.some(i => i.original_url === item.original_url)) return;
    items.push({marketplace, price: null, old_price: null, image_url: null, external_id: null, ...item});
  };

  // ── Amazon ──
  if (marketplace === 'amazon') {
    const asinFromUrl = (location.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i) || [])[1];
    if (asinFromUrl && document.querySelector('#productTitle')) {
      const priceBox = document.querySelector('#corePriceDisplay_desktop_feature_div, #corePrice_feature_div, #apex_desktop');
      const img = document.querySelector('#landingImage, #imgBlkFront');
      push({
        title: txt(document.querySelector('#productTitle')),
        price: money(txt(priceBox && priceBox.querySelector('.a-price:not(.a-text-price) .a-offscreen'))),
        // Preço "De:" riscado — o primeiro elemento costuma vir vazio, então pega o primeiro com texto
        old_price: money(txt([...document.querySelectorAll('.basisPrice .a-offscreen, [data-a-strike="true"] .a-offscreen')]
          .find(el => el.textContent.trim()))),
        image_url: img ? (img.getAttribute('data-old-hires') || img.src) : meta('og:image'),
        external_id: asinFromUrl.toUpperCase(),
        original_url: `https://www.amazon.com.br/dp/${asinFromUrl.toUpperCase()}`
      });
      return {marketplace, page: 'produto', items};
    }
    document.querySelectorAll('[data-component-type="s-search-result"][data-asin], [data-asin][data-component-type="sp-sponsored-result"]').forEach(card => {
      const asin = card.getAttribute('data-asin');
      if (!asin) return;
      push({
        // O texto do <h2> é o título; o aria-label vem com "Anúncio patrocinado –" na frente
        title: txt(card.querySelector('h2')) ||
          (card.querySelector('h2') ? (card.querySelector('h2').getAttribute('aria-label') || '').replace(/^Anúncio patrocinado\s*[–-]\s*/i, '') : ''),
        price: money(txt(card.querySelector('.a-price:not(.a-text-price) .a-offscreen'))),
        old_price: money(txt(card.querySelector('.a-price.a-text-price .a-offscreen'))),
        image_url: (card.querySelector('img.s-image') || {}).src || null,
        external_id: asin.toUpperCase(),
        original_url: `https://www.amazon.com.br/dp/${asin.toUpperCase()}`
      });
    });
    return {marketplace, page: 'lista', items};
  }

  // ── Magalu ──
  if (marketplace === 'magalu') {
    if (/\/p\/[a-z0-9]+/i.test(location.pathname)) {
      const ld = fromJsonLd() || {};
      const oldEl = document.querySelector('[data-testid="price-original"]');
      push({
        title: ld.title || txt(document.querySelector('[data-testid="heading-product-title"], h1')),
        price: ld.price || money(txt(document.querySelector('[data-testid="price-value"]'))),
        old_price: money(txt(oldEl)),
        image_url: ld.image_url || meta('og:image'),
        external_id: (location.pathname.match(/\/p\/([a-z0-9]+)/i) || [])[1] || ld.sku,
        original_url: location.origin + location.pathname
      });
      return {marketplace, page: 'produto', items};
    }
    // Primeiro valor "R$ 1.234,56" de um texto (o Magalu repete o preço dentro do mesmo bloco)
    const firstBrl = text => money((String(text || '').match(/R\$\s*[\d.]+,\d{2}/) || [])[0]);
    document.querySelectorAll('[data-testid="product-card-container"]').forEach(card => {
      const link = card.querySelector('[data-testid="product-card-link"], a[href*="/p/"]') || card.closest('a');
      if (!link) return;
      const url = abs(link.getAttribute('href'));
      push({
        title: txt(card.querySelector('[data-testid="product-card-title"], [data-testid="product-title"]')),
        price: firstBrl(txt(card.querySelector('[data-testid="product-card-price-final"], [data-testid="price-value"]'))),
        old_price: firstBrl(txt(card.querySelector('[data-testid="price-original"]'))),
        image_url: (card.querySelector('img') || {}).src || null,
        external_id: url ? (new URL(url).pathname.match(/\/p\/([a-z0-9]+)/i) || [])[1] : null,
        original_url: url ? url.split('?')[0] : null
      });
    });
    return {marketplace, page: 'lista', items};
  }

  // ── Mercado Livre ──
  if (marketplace === 'mercadolivre') {
    const idFrom = u => ((u || '').match(/MLB-?(\d{6,})/i) || [])[1];
    const pageId = idFrom(location.href);
    if (pageId && document.querySelector('h1')) {
      const ld = fromJsonLd() || {};
      const current = document.querySelector('.ui-pdp-price__second-line .andes-money-amount__fraction');
      const cents = document.querySelector('.ui-pdp-price__second-line .andes-money-amount__cents');
      const prev = document.querySelector('.ui-pdp-price__original-value .andes-money-amount__fraction, s .andes-money-amount__fraction');
      push({
        title: ld.title || txt(document.querySelector('h1')),
        price: ld.price || money(txt(current) + (cents ? ',' + txt(cents) : '')),
        old_price: money(txt(prev)),
        image_url: ld.image_url || meta('og:image'),
        external_id: 'MLB' + pageId,
        original_url: location.origin + location.pathname
      });
      return {marketplace, page: 'produto', items};
    }
    document.querySelectorAll('.poly-card, .ui-search-result__wrapper').forEach(card => {
      const link = card.querySelector('a.poly-component__title, a.ui-search-link, h3 a, a[href*="MLB"]');
      if (!link) return;
      const url = abs(link.getAttribute('href'));
      const id = idFrom(url);
      const cur = card.querySelector('.poly-price__current .andes-money-amount__fraction, .andes-money-amount--cents-superscript .andes-money-amount__fraction');
      const curCents = card.querySelector('.poly-price__current .andes-money-amount__cents');
      const prev = card.querySelector('s .andes-money-amount__fraction, .andes-money-amount--previous .andes-money-amount__fraction');
      const img = card.querySelector('img');
      push({
        title: txt(link) || txt(card.querySelector('.poly-component__title, h2, h3')),
        price: money(txt(cur) + (curCents ? ',' + txt(curCents) : '')),
        old_price: money(txt(prev)),
        image_url: img ? (img.getAttribute('data-src') || img.src) : null,
        external_id: id ? 'MLB' + id : null,
        original_url: url ? url.split('#')[0] : null
      });
    });
    return {marketplace, page: 'lista', items};
  }

  // ── Shopee ──
  const shopeeId = u => {
    const m = (u || '').match(/-i\.(\d+)\.(\d+)|\/product\/(\d+)\/(\d+)/);
    return m ? `${m[1] || m[3]}.${m[2] || m[4]}` : null;
  };
  const pid = shopeeId(location.pathname);
  if (pid) {
    const ld = fromJsonLd() || {};
    push({
      title: ld.title || meta('og:title') || txt(document.querySelector('h1')),
      price: ld.price,
      image_url: ld.image_url || meta('og:image'),
      external_id: pid.split('.')[1],
      original_url: location.origin + location.pathname
    });
    return {marketplace, page: 'produto', items};
  }
  document.querySelectorAll('a[href*="-i."]').forEach(link => {
    const url = abs(link.getAttribute('href'));
    const id = shopeeId(url);
    if (!id) return;
    const img = link.querySelector('img');
    const priceEl = [...link.querySelectorAll('span, div')].find(el => /R\$/.test(el.textContent) && el.children.length <= 2);
    push({
      title: (img && img.alt) || txt(link).slice(0, 200),
      price: money(priceEl ? priceEl.textContent : ''),
      image_url: img ? img.src : null,
      external_id: id.split('.')[1],
      original_url: url.split('?')[0]
    });
  });
  return {marketplace, page: 'lista', items};
}

// Página "Gerenciar IDs de rastreamento" do Associados Amazon: encontra as tags (terminam em -20, -21…)
export function findAmazonTags() {
  const found = document.body.innerText.match(/\b[a-z0-9][a-z0-9-]{1,60}-2\d\b/gi) || [];
  return [...new Set(found.map(t => t.toLowerCase()))].slice(0, 20);
}

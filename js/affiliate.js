// Regras de link de afiliado e renderização de modelos (funções puras, sem rede).
// Amazon e Magalu são convertidos aqui no navegador. Shopee (API oficial) e Mercado Livre
// (extensão do Chrome) dependem do servidor e chegam nas próximas fases.
(function () {
  'use strict';

  const MARKETPLACES = {
    amazon: {
      label: 'Amazon',
      color: '#ff9900',
      field: 'Tag de associado',
      placeholder: 'seutag-20',
      help: 'Encontre em Associados Amazon → Gerenciar IDs de rastreamento. Termina em "-20".',
      pattern: /^[a-z0-9-]{3,}-2\d$/i,
      ready: true
    },
    magalu: {
      label: 'Magalu',
      color: '#0086ff',
      field: 'Nome da sua loja no Parceiro Magalu',
      placeholder: 'minhaloja',
      help: 'É o final do endereço magazinevoce.com.br/magazine<b>minhaloja</b>.',
      pattern: /^[a-z0-9_-]{2,}$/i,
      ready: true
    },
    shopee: {
      label: 'Shopee',
      color: '#ee4d2d',
      field: 'App ID da API de afiliados',
      placeholder: '18300000000',
      help: 'Em affiliate.shopee.com.br → Open API. O Secret será pedido quando o servidor estiver no ar (Fase 3).',
      pattern: /^\d{5,}$/,
      ready: false
    },
    mercadolivre: {
      label: 'Mercado Livre',
      color: '#ffe600',
      field: 'Etiqueta (nome) do afiliado',
      placeholder: 'minhaetiqueta',
      help: 'O Mercado Livre não tem API de afiliados: os links serão gerados pela extensão do Chrome (Fase 5).',
      pattern: /^.{2,}$/,
      ready: false
    }
  };

  function detectMarketplace(rawUrl) {
    let url;
    try {
      url = new URL(rawUrl.trim());
    } catch {
      return null;
    }
    const host = url.hostname.replace(/^www\./, '');
    if (/(^|\.)amazon\.com\.br$/.test(host) || host === 'amzn.to' || host === 'a.co') return 'amazon';
    if (/(^|\.)(magazineluiza|magazinevoce)\.com\.br$/.test(host) || host === 'magalu.com') return 'magalu';
    if (/(^|\.)shopee\.com\.br$/.test(host) || host === 'shp.ee' || host === 's.shopee.com.br') return 'shopee';
    if (/(^|\.)mercadolivre\.com\.br$/.test(host) || /(^|\.)mercadolibre\.com$/.test(host)) return 'mercadolivre';
    return null;
  }

  // Retorna {ok, url} ou {ok:false, reason}
  function convert(rawUrl, marketplace, identifier) {
    let url;
    try {
      url = new URL(rawUrl.trim());
    } catch {
      return {ok: false, reason: 'Link inválido.'};
    }
    if (!MARKETPLACES[marketplace].ready) {
      return {ok: false, reason: `${MARKETPLACES[marketplace].label} será convertido pelo servidor nas próximas fases.`};
    }
    if (!identifier) {
      return {ok: false, reason: `Cadastre sua conta ${MARKETPLACES[marketplace].label} em "Contas de afiliado".`};
    }

    if (marketplace === 'amazon') {
      const host = url.hostname.replace(/^www\./, '');
      if (host === 'amzn.to' || host === 'a.co') {
        return {ok: false, reason: 'Links encurtados da Amazon ainda não são suportados. Abra o produto e copie o link completo da barra de endereço.'};
      }
      const match = url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/i);
      if (!match) {
        return {ok: false, reason: 'Não encontrei o código do produto (ASIN) nesse link da Amazon.'};
      }
      return {ok: true, url: `https://www.amazon.com.br/dp/${match[1].toUpperCase()}?tag=${encodeURIComponent(identifier)}`};
    }

    if (marketplace === 'magalu') {
      // magazineluiza.com.br/<produto>/p/<sku>/<cat>/<sub>/  →  magazinevoce.com.br/magazine<loja>/<produto>/p/<sku>/<cat>/<sub>/
      let path = url.pathname;
      if (url.hostname.includes('magazinevoce')) {
        path = path.replace(/^\/magazine[^/]+/, '');
      }
      if (!/\/p\/[a-z0-9]+/i.test(path)) {
        return {ok: false, reason: 'Esse link do Magalu não parece ser de um produto (falta o trecho "/p/").'};
      }
      const store = String(identifier).replace(/^magazine/i, '');
      return {ok: true, url: `https://www.magazinevoce.com.br/magazine${encodeURIComponent(store)}${path}`};
    }

    return {ok: false, reason: `${MARKETPLACES[marketplace].label} será convertido pelo servidor nas próximas fases.`};
  }

  const brl = value => (value == null || value === '' || isNaN(value))
    ? ''
    : Number(value).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

  function discount(price, oldPrice) {
    if (!price || !oldPrice || Number(oldPrice) <= Number(price)) return '';
    return Math.round((1 - Number(price) / Number(oldPrice)) * 100) + '%';
  }

  // Substitui {variaveis}. Linhas cuja variável ficou vazia são removidas (ex.: sem cupom).
  function renderTemplate(body, product) {
    const vars = {
      titulo: product.title || '',
      preco: brl(product.price),
      preco_antigo: brl(product.old_price),
      desconto: discount(product.price, product.old_price),
      cupom: product.coupon || '',
      link: product.affiliate_url || product.original_url || '',
      loja: product.marketplace ? MARKETPLACES[product.marketplace].label : ''
    };
    return body
      .split('\n')
      .filter(line => !(/\{(\w+)\}/.test(line) && [...line.matchAll(/\{(\w+)\}/g)].some(m => m[1] in vars && !vars[m[1]])))
      .join('\n')
      .replace(/\{(\w+)\}/g, (all, key) => (key in vars ? vars[key] : all))
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  window.OfertivaAffiliate = {MARKETPLACES, detectMarketplace, convert, renderTemplate, brl, discount};
})();

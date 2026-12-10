// Regras de link de afiliado e renderização de modelos (funções puras, sem rede).
// Amazon e Magalu são convertidos aqui no navegador. Shopee (API oficial) e Mercado Livre
// (extensão do Chrome) dependem do servidor e chegam nas próximas fases.
(function () {
  'use strict';

  // links: endereços oficiais de cada programa (conferidos em nov/2026).
  // steps: passo a passo exibido em "Como conseguir" (HTML fixo, escrito aqui).
  const MARKETPLACES = {
    amazon: {
      label: 'Amazon',
      program: 'Associados Amazon',
      color: '#ff9900',
      field: 'Tag de associado (ID de rastreamento)',
      placeholder: 'seutag-20',
      help: 'Termina em "-20", por exemplo <b>seunome-20</b>.',
      pattern: /^[a-z0-9-]{3,}-2\d$/i,
      ready: true,
      links: [
        {label: 'Entrar / cadastrar no Associados', url: 'https://associados.amazon.com.br/'},
        {label: 'Abrir IDs de rastreamento', url: 'https://associados.amazon.com.br/home/account/tag/manage'}
      ],
      steps: [
        'Acesse <b>associados.amazon.com.br</b> e entre com a sua conta da Amazon. Se ainda não for associado, clique em <b>Inscreva-se</b> e preencha o cadastro (perfil, sites/redes onde vai divulgar e dados de pagamento).',
        'Com o cadastro feito, clique no botão <b>Abrir IDs de rastreamento</b> acima (ou, no painel, clique no seu e-mail no canto superior direito → <b>Gerenciar IDs de rastreamento</b>).',
        'Copie um dos IDs da lista. Ele termina em <b>-20</b>. Se quiser um ID só para a Ofertiva, clique em <b>Adicionar ID de rastreamento</b> e crie um (ex.: <b>seunome-ofertiva-20</b>).',
        'Cole o ID no campo acima e clique em <b>Salvar</b>. Pronto: o conversor passa a gerar links com a sua tag.',
        'Atenção: a Amazon só aprova de vez contas novas que fizerem <b>3 vendas qualificadas em até 180 dias</b>.'
      ]
    },
    magalu: {
      label: 'Magalu',
      program: 'Influenciador Magalu',
      color: '#0086ff',
      field: 'Nome da sua loja no Influenciador Magalu',
      placeholder: 'minhaloja',
      help: 'Pode colar o link inteiro da sua loja (ex.: magazinevoce.com.br/magazine<b>minhaloja</b>) que a Ofertiva pega só o nome.',
      pattern: /^[a-z0-9_-]{2,}$/i,
      ready: true,
      links: [
        {label: 'Abrir o Influenciador Magalu', url: 'https://www.magazinevoce.com.br/'}
      ],
      steps: [
        'Acesse <b>magazinevoce.com.br</b> (programa oficial <b>Influenciador Magalu</b>) e clique em <b>Cadastrar</b>. É gratuito e só precisa do seu <b>CPF</b>.',
        'Durante o cadastro você escolhe o <b>nome da sua loja</b>. Ele vira o endereço <b>magazinevoce.com.br/magazine<u>nomedaloja</u></b>.',
        'Depois do cadastro, abra a sua loja e olhe a barra de endereço do navegador. Copie só o que vem <b>depois de "magazine"</b>. Ex.: em magazinevoce.com.br/magazine<b>ofertasdaju</b>, copie <b>ofertasdaju</b>.',
        'Cole no campo acima e clique em <b>Salvar</b>. O conversor transforma qualquer link do magazineluiza.com.br em link da sua loja.',
        'Confira o primeiro link gerado abrindo-o: ele deve mostrar o produto dentro da sua loja.'
      ]
    },
    shopee: {
      label: 'Shopee',
      program: 'Shopee Afiliados',
      color: '#ee4d2d',
      field: 'App ID da Open API de afiliados',
      placeholder: '18300000000',
      help: 'O <b>Secret</b> vai direto para o servidor da Ofertiva, que testa na Shopee e guarda <b>criptografado</b>. Ele nunca volta para o navegador.',
      pattern: /^\d{5,}$/,
      ready: true,
      server: true,
      links: [
        {label: 'Abrir o Shopee Afiliados', url: 'https://affiliate.shopee.com.br/'},
        {label: 'Abrir a Open API', url: 'https://affiliate.shopee.com.br/open_api'}
      ],
      steps: [
        'Acesse <b>affiliate.shopee.com.br</b>, entre com a sua conta da Shopee e faça a inscrição no <b>Programa de Afiliados</b>. A aprovação pode levar alguns dias.',
        'Depois de aprovado, clique em <b>Abrir a Open API</b> acima (no painel de afiliados, menu <b>Open API</b>).',
        'Solicite o acesso à API, se for pedido, e gere as credenciais. Aparecem dois dados: <b>App ID</b> (números) e <b>Secret</b> (senha da API).',
        'Cole o <b>App ID</b> e o <b>Secret</b> nos campos acima e clique em <b>Conectar</b>. A Ofertiva testa as credenciais na Shopee antes de salvar.',
        'Pronto: a aba <b>Shopee</b> em <b>Buscar produtos</b> passa a funcionar, e o conversor aceita links da Shopee. Nunca envie o Secret por chat ou e-mail.'
      ]
    },
    mercadolivre: {
      label: 'Mercado Livre',
      program: 'Afiliados e Criadores do Mercado Livre',
      color: '#ffe600',
      field: 'Etiqueta do afiliado',
      placeholder: 'minhaetiqueta',
      help: 'O Mercado Livre não tem API de afiliados: a extensão do Chrome da Ofertiva gera os links no Gerador de Links da sua conta.',
      pattern: /^.{2,}$/,
      ready: false,
      links: [
        {label: 'Abrir o programa de afiliados', url: 'https://www.mercadolivre.com.br/l/afiliados-home'}
      ],
      steps: [
        'Acesse o <b>Programa de Afiliados e Criadores</b> do Mercado Livre, entre com a sua conta e envie o formulário de inscrição. O cadastro passa por <b>análise</b>.',
        'Aprovado, aparece a área <b>Afiliados</b> na sua conta do Mercado Livre, com o painel de métricas e o <b>Gerador de links</b>.',
        'No <b>Gerador de links</b> você escolhe a <b>etiqueta</b> que identifica suas vendas. Copie o nome da etiqueta que vai usar com a Ofertiva.',
        'Cole a etiqueta no campo acima e salve. A extensão do Chrome da Ofertiva usa o Gerador de Links da sua conta (com a etiqueta selecionada lá) para criar os links meli.la sozinha.',
        'Importante: só links criados pelo gerador (ou pela barra de afiliados) contam comissão. Links comuns de produto não contam.'
      ]
    },
    aliexpress: {
      label: 'AliExpress',
      program: 'AliExpress Portals (afiliados)',
      color: '#e62e04',
      field: 'App Key da API de afiliados',
      placeholder: '512345',
      help: 'O <b>App Secret</b> vai direto para o servidor da Ofertiva, que testa no AliExpress e guarda <b>criptografado</b>. O <b>Tracking ID</b> identifica as suas vendas.',
      pattern: /^\d{5,}$/,
      ready: true,
      server: true,
      extra: {name: 'tracking_id', label: 'Tracking ID', placeholder: 'Tracking ID (ex.: ofertiva)', pattern: /^[\w-]{2,64}$/},
      links: [
        {label: 'Abrir o AliExpress Portals', url: 'https://portals.aliexpress.com/'},
        {label: 'Abrir o Open Platform (App Key)', url: 'https://openservice.aliexpress.com/'}
      ],
      steps: [
        'Acesse <b>portals.aliexpress.com</b>, entre com a sua conta do AliExpress e conclua o cadastro de afiliado.',
        'No Portals, abra <b>Tracking ID</b> (menu <b>Ferramentas</b> ou <b>Account → Tracking ID</b>), crie um (ex.: <b>ofertiva</b>) e copie o nome.',
        'Para a API, entre no <b>AliExpress Open Platform</b> com a mesma conta, cadastre-se como desenvolvedor afiliado e crie um app do tipo <b>Affiliates API</b>.',
        'Aprovado o app, copie o <b>App Key</b> (números) e o <b>App Secret</b>.',
        'Cole o <b>App Key</b>, o <b>App Secret</b> e o <b>Tracking ID</b> nos campos acima e clique em <b>Conectar</b>. A Ofertiva testa no AliExpress antes de salvar e passa a buscar produtos e gerar os links s.click.aliexpress.com.'
      ]
    },
    kabum: {
      label: 'KaBuM!',
      program: 'Afiliados KaBuM! (Awin)',
      color: '#ff6500',
      field: 'ID de publisher da Awin',
      placeholder: '1234567',
      help: 'Pode colar um link de afiliado da Awin inteiro (com <b>awinaffid=</b>) que a Ofertiva pega só o número. Os links saem pela Awin, programa 17729 (KaBuM!).',
      pattern: /^\d{4,10}$/,
      ready: true,
      links: [
        {label: 'Abrir o programa da KaBuM!', url: 'https://www.kabum.com.br/hotsite/afiliados/'},
        {label: 'Entrar na Awin', url: 'https://ui.awin.com/'}
      ],
      steps: [
        'O programa de afiliados da KaBuM! funciona pela <b>Awin</b>. Clique em <b>Abrir o programa da KaBuM!</b> e siga para o cadastro na Awin (é gratuito; pede seus dados e onde você divulga).',
        'Com a conta da Awin aprovada, procure o anunciante <b>Kabum BR Programa do Afiliado</b> (ID 17729) e clique em <b>Participar</b>. Aguarde a aprovação da KaBuM!.',
        'Copie o seu <b>ID de publisher</b>: ele aparece no canto superior da Awin, ao lado do seu nome (só números).',
        'Cole o número no campo acima e clique em <b>Salvar</b>. O conversor transforma qualquer link do kabum.com.br em link da Awin com o seu ID.'
      ]
    },
    terabyte: {
      label: 'Terabyte',
      program: 'Programa de Parceiros Terabyte',
      color: '#f37021',
      field: 'Código de parceiro (p=)',
      placeholder: '4324',
      help: 'É o número que vem depois de <b>p=</b> nos links da Central do Parceiro. Pode colar um link inteiro que a Ofertiva pega só o código.',
      pattern: /^\d{1,10}$/,
      ready: true,
      links: [
        {label: 'Inscrever-se no programa', url: 'https://landing.terabyteshop.com.br/parceiros'},
        {label: 'Ver as regras', url: 'https://www.terabyteshop.com.br/site/regras-programa-de-parceiros'}
      ],
      steps: [
        'Tenha um cadastro de cliente na <b>terabyteshop.com.br</b> e preencha a inscrição em <b>Inscrever-se no programa</b>. A Terabyte analisa o perfil e avisa quando aprovar.',
        'Aprovado, entre na sua <b>Central do Cliente → Parceiros → Links</b> e gere um link qualquer.',
        'O link termina com <b>p=</b> e um número (ex.: <b>p=4324</b>). Esse número é o seu código de parceiro.',
        'Cole o código (ou o link inteiro) no campo acima e clique em <b>Salvar</b>. O conversor coloca o seu código em qualquer link da Terabyte.',
        'Atenção às regras da Terabyte: links em anúncios pagos (Google Ads, Facebook Ads) não geram comissão.'
      ]
    }
  };

  // Lojas que aparecem nos cupons. Pichau só tem cupom (sem conversor de link).
  const COUPON_SITES = {
    amazon: {label: 'Amazon', color: '#ff9900'},
    magalu: {label: 'Magalu', color: '#0086ff'},
    shopee: {label: 'Shopee', color: '#ee4d2d'},
    mercadolivre: {label: 'Mercado Livre', color: '#ffe600'},
    kabum: {label: 'KaBuM!', color: '#ff6500'},
    pichau: {label: 'Pichau', color: '#e5202e'},
    aliexpress: {label: 'AliExpress', color: '#e62e04'},
    terabyte: {label: 'Terabyte', color: '#f37021'}
  };
  const siteLabel = key => (COUPON_SITES[key] ? COUPON_SITES[key].label : String(key || ''));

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
    if (/(^|\.)aliexpress\.(com|us)$/.test(host)) return 'aliexpress';
    if (/(^|\.)kabum\.com\.br$/.test(host)) return 'kabum';
    if (host === 'awin1.com' && /kabum\.com\.br/i.test(url.searchParams.get('ued') || '')) return 'kabum';
    if (/(^|\.)terabyteshop\.com\.br$/.test(host)) return 'terabyte';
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

    if (marketplace === 'kabum') {
      // KaBuM! pela Awin: awin1.com/cread.php?awinmid=17729&awinaffid=<publisher>&ued=<link do produto>
      let target = url;
      if (url.hostname.replace(/^www\./, '') === 'awin1.com') {
        try {
          target = new URL(url.searchParams.get('ued') || '');
        } catch {
          return {ok: false, reason: 'Não encontrei o link da KaBuM! dentro desse link da Awin.'};
        }
      }
      if (!/(^|\.)kabum\.com\.br$/.test(target.hostname)) return {ok: false, reason: 'Esse link não é da KaBuM!.'};
      const clean = `https://www.kabum.com.br${target.pathname}`;
      return {ok: true, url: `https://www.awin1.com/cread.php?awinmid=17729&awinaffid=${encodeURIComponent(identifier)}&ued=${encodeURIComponent(clean)}`};
    }

    if (marketplace === 'terabyte') {
      // Terabyte: o link do produto com o código de parceiro no fim (?p=4324)
      return {ok: true, url: `https://www.terabyteshop.com.br${url.pathname}?p=${encodeURIComponent(identifier)}`};
    }

    return {ok: false, reason: `${MARKETPLACES[marketplace].label} será convertido pelo servidor nas próximas fases.`};
  }

  const brl = value => (value == null || value === '' || isNaN(value))
    ? ''
    : Number(value).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

  // Chamadas (primeira linha) sorteadas conforme o tamanho do desconto. Só frases verdadeiras para o caso:
  // "metade do preço" só aparece com 50% ou mais.
  const HOOKS = {
    half: ['🤯 METADE DO PREÇO!', '😱 PELA METADE DO PREÇO!', '🚨 MAIS DE 50% OFF!', '💣 DESCONTO ABSURDO!'],
    big: ['📉 BAIXOU MUITO!', '🏃 CORRE QUE TÁ BARATO!', '🤑 DESCONTÃO NA ÁREA!', '😮 OLHA ESSE PREÇO!'],
    mid: ['💎 ACHADO DO DIA!', '💥 O PREÇO CAIU!', '✨ OFERTA BOA DEMAIS!', '👀 VALE A PENA CONFERIR!'],
    none: ['💎 ACHADO DO DIA!', '🛒 OFERTA SELECIONADA!', '💡 DICA DE COMPRA!', '✨ RECOMENDADO PRA VOCÊ!']
  };

  function discountPct(price, oldPrice) {
    if (!price || !oldPrice || Number(oldPrice) <= Number(price)) return 0;
    return Math.round((1 - Number(price) / Number(oldPrice)) * 100);
  }

  function pickHook(pct, random = Math.random) {
    const pool = pct >= 50 ? HOOKS.half : pct >= 30 ? HOOKS.big : pct > 0 ? HOOKS.mid : HOOKS.none;
    return pool[Math.floor(random() * pool.length) % pool.length];
  }

  // Tira do fim do título o nome da loja do afiliado que o Magalu cola (" - Magazine Fulano")
  const cleanTitle = title => String(title || '')
    .replace(/\s*[-–|]\s*Magazine\s?[\wÀ-ú]+\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Substitui {variaveis}. Linhas cuja variável ficou vazia somem (ex.: sem cupom).
  // Trechos entre colchetes com variável, ex. "[ - *{desconto} OFF*]", somem sozinhos quando ela está vazia,
  // sem levar o resto da linha junto.
  function renderTemplate(body, product, {random = Math.random} = {}) {
    const pct = discountPct(product.price, product.old_price);
    const saved = pct ? Number(product.old_price) - Number(product.price) : 0;
    const vars = {
      titulo: cleanTitle(product.title),
      preco: brl(product.price),
      preco_antigo: pct ? brl(product.old_price) : '',
      desconto: pct ? pct + '%' : '',
      economia: saved >= 1 ? brl(saved) : '',
      cupom: product.coupon || '',
      frete: product.free_shipping ? 'Frete grátis' : '',
      link: product.affiliate_url || product.original_url || '',
      loja: product.marketplace ? siteLabel(product.marketplace) : '',
      chamada: product.hook || pickHook(pct, random)
    };
    const empty = text => [...text.matchAll(/\{(\w+)\}/g)].some(m => m[1] in vars && !vars[m[1]]);
    return String(body || '')
      .replace(/\[([^[\]\n]*\{\w+\}[^[\]\n]*)\]/g, (all, inner) => (empty(inner) ? '' : inner))
      .split('\n')
      .filter(line => !empty(line))
      .join('\n')
      .replace(/\{(\w+)\}/g, (all, key) => (key in vars ? vars[key] : all))
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const discount = (price, oldPrice) => (discountPct(price, oldPrice) ? discountPct(price, oldPrice) + '%' : '');

  // Aceita o que a pessoa colar (link inteiro, com ou sem https, com "magazine", "tag=" etc.)
  // e devolve só o identificador que o conversor precisa.
  function normalizeIdentifier(marketplace, raw) {
    let value = String(raw || '').trim();
    if (!value) return '';

    const asUrl = () => {
      try {
        return new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
      } catch {
        return null;
      }
    };

    if (marketplace === 'magalu') {
      if (/magazinevoce\.com\.br/i.test(value)) {
        const url = asUrl();
        value = url ? url.pathname.split('/').filter(Boolean)[0] || '' : value;
      }
      value = value.replace(/^\/+|\/+$/g, '').replace(/^magazine/i, '');
      return value.toLowerCase();
    }

    if (marketplace === 'amazon') {
      const fromLink = value.match(/[?&]tag=([^&#\s]+)/i);
      if (fromLink) value = decodeURIComponent(fromLink[1]);
      return value.toLowerCase();
    }

    if (marketplace === 'shopee' || marketplace === 'aliexpress') {
      return value.replace(/\D/g, '');
    }

    if (marketplace === 'kabum') {
      const fromLink = value.match(/[?&]awinaffid=(\d+)/i);
      return fromLink ? fromLink[1] : value.replace(/\D/g, '');
    }

    if (marketplace === 'terabyte') {
      const fromLink = value.match(/[?&]p=(\d+)/i);
      return fromLink ? fromLink[1] : value.replace(/\D/g, '');
    }

    return value;
  }

  
  // Biblioteca de modelos prontos (a pessoa adiciona aos seus e pode editar).
  // Seguem o que costuma funcionar em grupos de oferta: chamada curta, preço riscado x preço novo,
  // desconto em destaque, um só link no fim e chamada para ação.
  const TEMPLATE_PRESETS = [
    {
      key: 'relampago', name: 'Oferta relâmpago', tip: 'Chamada + preço antes e depois. O mais completo.',
      body: '*{chamada}*\n\n🔥 *{titulo}*\n\n💸 De ~{preco_antigo}~\n✅ Por *{preco}*[ - *{desconto} OFF*]\n🎟️ Cupom: *{cupom}*\n🚚 {frete}\n\n🛒 *Garanta o seu antes que acabe:*\n{link}'
    },
    {
      key: 'direto', name: 'Direto ao ponto', tip: 'Título, preço e link. Bom para produto que já vende sozinho.',
      body: '🔥 *{titulo}*\n\n✅ Por *{preco}*[ - *{desconto} OFF*]\n🎟️ Cupom: *{cupom}*\n\n🚚 {frete}\n\n🛒 *Garanta o seu antes que acabe:*\n{link}'
    },
    {
      key: 'economia', name: 'Quanto você economiza', tip: 'Mostra a economia em reais. Funciona bem em produto caro.',
      body: '🚨 *{chamada}*\n\n🛍️ {titulo}\n\n❌ Antes: ~{preco_antigo}~\n✅ Agora: *{preco}*\n💰 Você economiza *{economia}*\n🎟️ Use o cupom: *{cupom}*\n🚚 {frete}\n\n🔗 *Compre aqui:* {link}'
    },
    {
      key: 'urgencia', name: 'Corre que acaba', tip: 'Tom de urgência para descontos grandes.',
      body: '⏰ *CORRE QUE ACABA!* ⏰\n\n{titulo}\n\n🔥 Só *{preco}*[ com *{desconto} OFF*]\n🎟️ Cupom: *{cupom}*\n🚚 {frete}\n\n📦 Promoção por tempo limitado, o preço pode voltar a qualquer momento.\n👉 {link}'
    },
    {
      key: 'curto', name: 'Curtinho', tip: 'Três linhas. Bom para grupos com muitas ofertas por dia.',
      body: '*{titulo}*\n💰 *{preco}*[ (era ~{preco_antigo}~)][ · 🎟️ *{cupom}*]\n👉 {link}'
    },
    {
      key: 'loja', name: 'Achado na loja', tip: 'Destaca a loja (Amazon, Magalu…). Passa confiança.',
      body: '🏪 *Achado na {loja}!*\n\n✨ {titulo}\n\n💵 *{preco}*[ ~{preco_antigo}~][ · *{desconto} OFF*]\n🎟️ Cupom: *{cupom}*\n🚚 {frete}\n\n➡️ {link}'
    },
    {
      key: 'cupom', name: 'Cupom em destaque', tip: 'Quando a oferta tem cupom: o código vem logo no começo.',
      body: '🎟️ *USE O CUPOM {cupom}*\n\n🔥 *{titulo}*\n\n💸 De ~{preco_antigo}~\n✅ Por *{preco}*[ - *{desconto} OFF*]\n🚚 {frete}\n\n🛒 *Garanta o seu:* {link}'
    }
  ];

  window.OfertivaAffiliate = {MARKETPLACES, COUPON_SITES, TEMPLATE_PRESETS, siteLabel, detectMarketplace, convert, renderTemplate, pickHook, cleanTitle, brl, discount, normalizeIdentifier};
})();

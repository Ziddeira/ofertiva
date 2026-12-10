// Painel da Ofertiva: sessão, loja ativa, rotas (#/rota) e telas.
// Com o Supabase configurado usa o banco real; sem ele, roda em "modo demonstração" (localStorage).
(function () {
  'use strict';

  const db = window.ofertivaDb;
  const AF = window.OfertivaAffiliate;
  const LOGIN_URL = new URL('../login.html', window.location.href).href;
  const $ = id => document.getElementById(id);

  const state = {
    user: null,
    profile: null,
    stores: [],
    storeId: null
  };

  // ───────────────────────── Utilidades ─────────────────────────
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // ───────────────────────── Logos das lojas ─────────────────────────
  const BRANDS = '../assets/brands/';
  const MK_LOGO = {
    amazon: 'amazon-mark.svg',
    magalu: 'magalu-mark.webp',
    shopee: 'shopee-mark.svg',
    mercadolivre: 'mercadolivre-mark.svg',
    aliexpress: 'aliexpress-mark.webp',
    kabum: 'kabum-mark.webp',
    terabyte: 'terabyte-mark.webp'
  };
  function mkIcon(key, cls = 'mk-ico') {
    const file = MK_LOGO[key];
    if (!file) return '';
    return `<img class="${cls}${key === 'amazon' ? ' on-white' : ''}" src="${BRANDS}${file}" alt="" aria-hidden="true">`;
  }

  // Nome do destino com o ícone do canal (grupo do WhatsApp ou canal/grupo do Telegram)
  const destName = g => {
    const tg = g.channel === 'telegram';
    return `<img class="mk-ico ch-ico" src="${BRANDS}${tg ? 'telegram.webp' : 'whatsapp.webp'}" alt="${tg ? 'Telegram' : 'WhatsApp'}" title="${tg ? 'Telegram' : 'WhatsApp'}"> ${esc(g.name)}`;
  };

  // Formatação do WhatsApp (*negrito*, _itálico_, ~riscado~) sobre texto já escapado
  const waFormat = text => esc(text)
    .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
    .replace(/_([^_\n]+)_/g, '<em>$1</em>')
    .replace(/~([^~\n]+)~/g, '<s>$1</s>');

  let toastTimer;
  function toast(message, type) {
    const el = $('toast');
    el.textContent = message;
    el.className = 'toast' + (type === 'error' ? ' is-error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }

  // Páginas das lojas (cadastro de afiliado, IDs, etc.) abrem numa janela pop-up ao lado do painel.
  // Se o navegador bloquear o pop-up, o link abre numa aba normal.
  document.addEventListener('click', event => {
    const a = event.target.closest('a[data-popup]');
    if (!a || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const w = Math.min(1100, screen.availWidth - 60);
    const h = Math.min(820, screen.availHeight - 60);
    const left = Math.max(0, Math.round((window.screenX || 0) + ((window.outerWidth || w) - w) / 2));
    const top = Math.max(0, Math.round((window.screenY || 0) + ((window.outerHeight || h) - h) / 2));
    const win = window.open(a.href, 'ofertiva-loja', `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
    if (!win) return;
    event.preventDefault();
    try {
      win.opener = null;
    } catch {
      // ignora
    }
    win.focus();
  });

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copiado!');
    } catch {
      toast('Não consegui copiar. Selecione e copie manualmente.', 'error');
    }
  }

  const toNumber = value => {
    if (value == null || String(value).trim() === '') return null;
    const n = Number(String(value).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  };

  const SAMPLE_PRODUCT = {
    title: 'Fone Bluetooth com cancelamento de ruído',
    price: 149.9,
    old_price: 299.9,
    coupon: 'FONE10',
    affiliate_url: 'https://ofertiva.app/r/k8x2',
    marketplace: 'amazon',
    free_shipping: true
  };

  // ───────────────────────── Camada de dados ─────────────────────────
  function supabaseApi() {
    const check = ({data, error}) => {
      if (error) throw error;
      return data;
    };
    return {
      demo: false,
      async list(table, match = {}, order = 'created_at', ascending = false) {
        return check(await db.from(table).select('*').match(match).order(order, {ascending}));
      },
      async insert(table, row) {
        return check(await db.from(table).insert({...row, user_id: state.user.id}).select().single());
      },
      async update(table, id, patch) {
        return check(await db.from(table).update(patch).eq('id', id).select().single());
      },
      async upsert(table, row, onConflict) {
        return check(await db.from(table).upsert({...row, user_id: state.user.id}, {onConflict}).select().single());
      },
      async remove(table, id) {
        check(await db.from(table).delete().eq('id', id));
      },
      async count(table, match = {}) {
        const {count, error} = await db.from(table).select('*', {count: 'exact', head: true}).match(match);
        if (error) throw error;
        return count || 0;
      },
      async profile() {
        return check(await db.from('profiles').select('*').eq('id', state.user.id).single());
      }
    };
  }

  function demoApi() {
    const KEY = 'ofertiva_demo_v1';
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
    let data;
    try {
      data = JSON.parse(localStorage.getItem(KEY));
    } catch {
      data = null;
    }
    if (!data) {
      const storeId = uid();
      data = {
        stores: [{id: storeId, name: 'Minha loja', created_at: new Date().toISOString()}],
        message_templates: [{
          id: uid(), store_id: storeId, name: 'Oferta padrão', is_default: true, created_at: new Date().toISOString(),
          body: '🔥 *{titulo}*\n\nDe ~{preco_antigo}~\n💰 Por *{preco}*\n📉 {desconto} OFF\n🏷️ Cupom: *{cupom}*\n\n👉 {link}'
        }]
      };
    }
    const save = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch {
        // sem armazenamento: segue só em memória
      }
    };
    const rows = table => (data[table] = data[table] || []);
    const matches = (row, match) => Object.entries(match).every(([k, v]) => row[k] === v);
    return {
      demo: true,
      async list(table, match = {}, order = 'created_at', ascending = false) {
        return rows(table).filter(r => matches(r, match))
          .sort((a, b) => (a[order] > b[order] ? 1 : -1) * (ascending ? 1 : -1));
      },
      async insert(table, row) {
        const full = {id: uid(), created_at: new Date().toISOString(), ...row};
        rows(table).push(full);
        save();
        return full;
      },
      async update(table, id, patch) {
        const row = rows(table).find(r => r.id === id);
        Object.assign(row, patch);
        save();
        return row;
      },
      async upsert(table, row, onConflict) {
        const keys = onConflict.split(',');
        const existing = rows(table).find(r => keys.every(k => r[k] === row[k]));
        return existing ? this.update(table, existing.id, row) : this.insert(table, row);
      },
      async remove(table, id) {
        data[table] = rows(table).filter(r => r.id !== id);
        save();
      },
      async count(table, match = {}) {
        return rows(table).filter(r => matches(r, match)).length;
      },
      async profile() {
        return {plan: 'inicial', trial_ends_at: new Date(Date.now() + 3 * 864e5).toISOString()};
      }
    };
  }

  const api = db ? supabaseApi() : demoApi();

  // ───────────────────────── Servidor de envio (pasta server/) ─────────────────────────
  const SERVER_URL = ((window.OFERTIVA_CONFIG || {}).serverUrl || '').replace(/\/$/, '');

  async function server(path, {method = 'POST', body} = {}) {
    if (!db || !SERVER_URL) {
      throw new Error('Servidor de envio não configurado (serverUrl em js/config.js).');
    }
    const {data} = await db.auth.getSession();
    let response;
    try {
      response = await fetch(SERVER_URL + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (data.session ? data.session.access_token : '')
        },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch {
      throw new Error('Não consegui falar com o servidor de envio. Ele está ligado?');
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(json.error || `Erro ${response.status} no servidor.`);
    }
    return json;
  }

  let cleanup = null; // função para parar timers da tela atual

  // ───────────────────────── Sessão e loja ─────────────────────────
  async function boot() {
    if (db) {
      const {data} = await db.auth.getSession();
      if (!data.session) {
        window.location.replace(LOGIN_URL);
        return;
      }
      state.user = data.session.user;
      db.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || !session) {
          window.location.replace(LOGIN_URL);
        }
      });
      // Limpa tokens da URL depois do login por link mágico / Google
      if (window.location.hash.includes('access_token') || window.location.search.includes('code=')) {
        history.replaceState(null, '', window.location.pathname + '#/inicio');
      }
    } else {
      state.user = {id: 'demo', email: 'demo@ofertiva.app'};
    }

    try {
      state.profile = await api.profile();
    } catch {
      state.profile = null;
    }
    await loadStores();
    renderChrome();

    $('app-loading').hidden = true;
    $('app-shell').hidden = false;
    window.addEventListener('hashchange', route);
    route();
  }

  async function loadStores() {
    state.stores = await api.list('stores', {}, 'created_at', true);
    if (!state.stores.length) {
      state.stores = [await api.insert('stores', {name: 'Minha loja'})];
    }
    let saved = null;
    try {
      saved = localStorage.getItem('ofertiva_store');
    } catch {
      saved = null;
    }
    state.storeId = state.stores.some(s => s.id === saved) ? saved : state.stores[0].id;
  }

  function renderChrome() {
    const email = state.user.email || '';
    $('user-email').textContent = email;
    $('user-avatar').textContent = email.charAt(0) || '?';

    const select = $('store-select');
    select.innerHTML = state.stores.map(s =>
      `<option value="${esc(s.id)}"${s.id === state.storeId ? ' selected' : ''}>${esc(s.name)}</option>`).join('');

    const chip = $('trial-chip');
    if (state.profile && state.profile.trial_ends_at) {
      const days = Math.ceil((new Date(state.profile.trial_ends_at) - Date.now()) / 864e5);
      chip.innerHTML = days > 0
        ? `<i class="fas fa-hourglass-half" aria-hidden="true"></i> Teste grátis: ${days} dia${days > 1 ? 's' : ''} restante${days > 1 ? 's' : ''}`
        : '<i class="fas fa-circle-exclamation" aria-hidden="true"></i> Seu teste terminou';
      chip.hidden = false;
    }
  }

  $('store-select').addEventListener('change', event => {
    state.storeId = event.target.value;
    try {
      localStorage.setItem('ofertiva_store', state.storeId);
    } catch {
      // ignora
    }
    route();
  });

  $('logout-btn').addEventListener('click', async () => {
    if (db) {
      await db.auth.signOut();
    }
    window.location.replace(LOGIN_URL);
  });

  // Menu lateral no celular
  const sidebar = $('sidebar');
  const sidebarBtn = $('sidebar-btn');
  const setSidebar = open => {
    sidebar.classList.toggle('is-open', open);
    sidebarBtn.setAttribute('aria-expanded', String(open));
  };
  sidebarBtn.addEventListener('click', () => setSidebar(!sidebar.classList.contains('is-open')));
  sidebar.addEventListener('click', event => {
    if (event.target.closest('.side-nav a')) setSidebar(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') setSidebar(false);
  });

  // ───────────────────────── Rotas ─────────────────────────
  const view = $('view');
  const routes = {
    inicio: {title: 'Início', render: renderHome},
    buscar: {title: 'Buscar produtos', render: renderSearch},
    conversor: {title: 'Converter links', render: renderConverter},
    ofertas: {title: 'Ofertas salvas', render: renderOffers},
    cupons: {title: 'Cupons', render: renderCoupons},
    landing: {title: 'Landing pages', render: renderLanding},
    modelos: {title: 'Modelos de mensagem', render: renderTemplates},
    campanhas: {title: 'Campanhas', render: renderCampaigns},
    whatsapp: {title: 'WhatsApp e grupos', render: renderWhatsApp},
    telegram: {title: 'Telegram e canais', render: renderTelegram},
    'bot-nicho': {title: 'Bot por nicho', render: renderBots},
    espelhamento: {title: 'Espelhamento de grupos', render: renderMirrors},
    lojas: {title: 'Contas de afiliado', render: renderAccounts},
    extensao: {title: 'Extensão do Chrome', render: renderExtension},
    relatorios: {title: 'Relatórios', render: renderReports}
  };

  async function route() {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    const name = (window.location.hash.match(/^#\/([\w-]+)/) || [])[1];
    const current = routes[name] ? name : 'inicio';
    if (!routes[name]) {
      history.replaceState(null, '', '#/inicio');
    }
    document.querySelectorAll('.side-nav a').forEach(a => {
      const active = a.dataset.route === current;
      a.toggleAttribute('aria-current', active) && a.setAttribute('aria-current', 'page');
      const group = a.closest('details.nav-group');
      if (active && group) group.open = true;
    });
    $('view-title').textContent = routes[current].title;
    document.title = routes[current].title + ' | Ofertiva';

    view.innerHTML = '<p class="view-intro"><span class="spinner" aria-hidden="true"></span> Carregando…</p>';
    try {
      await routes[current].render();
    } catch (error) {
      console.error(error);
      view.innerHTML = `<div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
        <div>Não foi possível carregar esta tela. ${esc(error.message || '')}</div></div>`;
    }
    view.focus({preventScroll: true});
  }

  const demoNotice = () => api.demo ? `
    <div class="notice"><i class="fas fa-flask" aria-hidden="true"></i>
      <div><strong>Modo demonstração.</strong> Os dados ficam só neste navegador.
      Preencha <code>js/config.js</code> com as chaves do Supabase para usar contas reais.</div></div>` : '';

  async function accountsMap() {
    const list = await api.list('affiliate_accounts', {store_id: state.storeId});
    return Object.fromEntries(list.map(a => [a.marketplace, a]));
  }

  async function defaultTemplate() {
    const list = await api.list('message_templates', {store_id: state.storeId}, 'created_at', true);
    return list.find(t => t.is_default) || list[0] || null;
  }

  // ───────────────────────── Início ─────────────────────────
  async function renderHome() {
    const s = {store_id: state.storeId};
    const [products, destinations, campaigns, sent, accounts, templates, instances] = await Promise.all([
      api.count('products', s),
      api.count('destinations', s),
      api.count('campaigns', {...s, active: true}),
      api.count('queue_items', {status: 'sent'}),
      api.count('affiliate_accounts', s),
      api.count('message_templates', s),
      api.count('whatsapp_instances', {...s, status: 'connected'})
    ]);

    const steps = [
      {done: accounts > 0, title: 'Cadastre suas contas de afiliado', sub: 'Tag da Amazon, loja do Magalu…', href: '#/lojas'},
      {done: products > 0, title: 'Converta seu primeiro link', sub: 'Gere o link de afiliado e salve a oferta.', href: '#/conversor'},
      {done: templates > 0, title: 'Ajuste o modelo de mensagem', sub: 'Defina como a oferta aparece no grupo.', href: '#/modelos'},
      {done: instances > 0 || destinations > 0, title: 'Conecte o WhatsApp ou o Telegram', sub: 'QR code no WhatsApp ou um bot no Telegram.', href: '#/whatsapp'},
      {done: campaigns > 0, title: 'Crie uma campanha', sub: 'A fila publica sozinha nos horários que você escolher.', href: '#/campanhas'}
    ];
    const done = steps.filter(x => x.done).length;

    view.innerHTML = `${demoNotice()}
      <div class="metrics">
        <div class="metric"><strong>${products}</strong><span>Ofertas salvas</span></div>
        <div class="metric"><strong>${destinations}</strong><span>Grupos e canais</span></div>
        <div class="metric"><strong>${campaigns}</strong><span>Campanhas ativas</span></div>
        <div class="metric"><strong>${sent}</strong><span>Mensagens enviadas</span></div>
      </div>
      <section class="panel" aria-labelledby="steps-title">
        <h2 id="steps-title">Primeiros passos (${done}/${steps.length})</h2>
        <p>Siga a ordem abaixo para colocar seu primeiro grupo no automático.</p>
        <ol class="checklist">
          ${steps.map((st, i) => `
            <li class="${st.done ? 'done' : ''}">
              <span class="dot">${st.done ? '<i class="fas fa-check" aria-hidden="true"></i>' : i + 1}</span>
              <span class="grow"><strong>${esc(st.title)}</strong><small>${esc(st.sub)}</small></span>
              <a class="btn btn-outline btn-sm" href="${st.href}">${st.done ? 'Ver' : 'Começar'}</a>
            </li>`).join('')}
        </ol>
      </section>`;
  }

  // ───────────────────────── Conversor ─────────────────────────
  async function renderConverter() {
    const accounts = await accountsMap();
    const template = await defaultTemplate();

    view.innerHTML = `${demoNotice()}
      <p class="view-intro">Cole o link de um produto. Amazon e Magalu são convertidos na hora; a Shopee pela API oficial
        (depois de conectar sua conta). O Mercado Livre chega com a extensão do Chrome.</p>
      <div class="two-col">
        <section class="panel">
          <form id="conv-form" novalidate>
            <div class="field">
              <label for="conv-url">Link do produto</label>
              <input class="input" id="conv-url" type="url" required placeholder="https://www.amazon.com.br/dp/…" autocomplete="off">
              <small id="conv-detected">Aceita Amazon, Magalu, Shopee e Mercado Livre.</small>
            </div>
            <div class="form-actions"><button class="btn" type="submit"><i class="fas fa-wand-magic-sparkles" aria-hidden="true"></i> Converter</button></div>
          </form>
          <div id="conv-result"></div>

          <form id="offer-form" hidden>
            <h2 style="margin-top:1.4rem">Dados da oferta</h2>
            <p class="view-intro" style="margin:.2rem 0 1rem;font-size:.85rem">O preenchimento automático (título, foto e preço) chega com o servidor. Por enquanto, preencha à mão.</p>
            <div class="form-grid">
              <div class="field full"><label for="of-title">Título</label><input class="input" id="of-title" required maxlength="200"></div>
              <div class="field"><label for="of-price">Preço atual (R$)</label><input class="input" id="of-price" inputmode="decimal" placeholder="149,90"></div>
              <div class="field"><label for="of-old">Preço anterior (R$)</label><input class="input" id="of-old" inputmode="decimal" placeholder="299,90"></div>
              <div class="field"><label for="of-coupon">Cupom</label><input class="input" id="of-coupon" maxlength="40"></div>
              <div class="field"><label for="of-image">Link da imagem</label><input class="input" id="of-image" type="url" placeholder="https://…"></div>
              <div class="field"><label class="switch"><input type="checkbox" id="of-free"> <span>Frete grátis</span></label></div>
            </div>
            <div class="form-actions"><button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Salvar oferta</button></div>
          </form>
        </section>

        <section class="panel" aria-labelledby="prev-title">
          <h2 id="prev-title">Prévia da mensagem</h2>
          <p>Modelo: ${esc(template ? template.name : 'nenhum')}</p>
          <div class="wa-preview"><div class="wa-bubble" id="conv-preview">Converta um link para ver a prévia.</div></div>
          <div class="form-actions"><button class="btn btn-outline btn-sm" type="button" id="conv-copy-msg" disabled><i class="fas fa-copy" aria-hidden="true"></i> Copiar mensagem</button></div>
        </section>
      </div>`;

    const urlInput = $('conv-url');
    const detected = $('conv-detected');
    const result = $('conv-result');
    const offerForm = $('offer-form');
    const preview = $('conv-preview');
    const copyMsg = $('conv-copy-msg');
    let current = null;

    urlInput.addEventListener('input', () => {
      const m = AF.detectMarketplace(urlInput.value);
      detected.textContent = m ? `Loja detectada: ${AF.MARKETPLACES[m].label}` : 'Aceita Amazon, Magalu, Shopee e Mercado Livre.';
    });

    const product = () => ({
      ...current,
      title: $('of-title').value.trim() || 'Título do produto',
      price: toNumber($('of-price').value),
      old_price: toNumber($('of-old').value),
      coupon: $('of-coupon').value.trim(),
      free_shipping: $('of-free').checked
    });

    const updatePreview = () => {
      if (!current || !template) return;
      const text = AF.renderTemplate(template.body, product());
      preview.innerHTML = waFormat(text);
      copyMsg.disabled = false;
      copyMsg.onclick = () => copy(text);
    };
    offerForm.addEventListener('input', updatePreview);

    $('conv-form').addEventListener('submit', async event => {
      event.preventDefault();
      const marketplace = AF.detectMarketplace(urlInput.value);
      if (!marketplace) {
        result.innerHTML = '<div class="notice" style="margin-top:1rem"><i class="fas fa-circle-info" aria-hidden="true"></i><div>Não reconheci a loja desse link. Use um link da Amazon, Magalu, Shopee, Mercado Livre, AliExpress, KaBuM! ou Terabyte.</div></div>';
        offerForm.hidden = true;
        return;
      }
      const account = accounts[marketplace];
      let out;
      if (marketplace === 'shopee' || marketplace === 'aliexpress') {
        // Shopee e AliExpress convertem pela API oficial, no servidor (usa as credenciais guardadas lá)
        result.innerHTML = `<p class="view-intro" style="margin-top:1rem"><span class="spinner" aria-hidden="true"></span> Gerando link ${marketplace === 'shopee' ? 'na Shopee' : 'no AliExpress'}…</p>`;
        try {
          out = {ok: true, url: (await server(`/${marketplace}/convert`, {body: {store_id: state.storeId, url: urlInput.value.trim()}})).url};
        } catch (error) {
          out = {ok: false, reason: error.message};
        }
      } else {
        out = AF.convert(urlInput.value, marketplace, account && account.identifier);
      }
      if (!out.ok) {
        result.innerHTML = `<div class="notice" style="margin-top:1rem"><i class="fas fa-circle-info" aria-hidden="true"></i><div>${esc(out.reason)}
          ${!account ? ' <a href="#/lojas" style="color:var(--brand)">Cadastrar agora →</a>' : ''}</div></div>`;
        offerForm.hidden = true;
        return;
      }
      current = {marketplace, original_url: urlInput.value.trim(), affiliate_url: out.url};
      result.innerHTML = `<div class="result-box"><code>${esc(out.url)}</code>
        <button class="icon-btn" type="button" id="conv-copy" aria-label="Copiar link"><i class="fas fa-copy" aria-hidden="true"></i></button></div>`;
      $('conv-copy').addEventListener('click', () => copy(out.url));
      offerForm.hidden = false;
      updatePreview();
      $('of-title').focus();
    });

    offerForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!$('of-title').value.trim()) {
        toast('Informe o título da oferta.', 'error');
        $('of-title').focus();
        return;
      }
      const p = product();
      try {
        await api.insert('products', {
          store_id: state.storeId,
          marketplace: p.marketplace,
          original_url: p.original_url,
          affiliate_url: p.affiliate_url,
          title: p.title,
          price: p.price,
          old_price: p.old_price,
          coupon: p.coupon || null,
          free_shipping: p.free_shipping,
          image_url: $('of-image').value.trim() || null
        });
        toast('Oferta salva!');
        window.location.hash = '#/ofertas';
      } catch (error) {
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });
  }

  // ───────────────────────── Ofertas ─────────────────────────
  async function renderOffers() {
    const [products, template] = await Promise.all([
      api.list('products', {store_id: state.storeId}),
      defaultTemplate()
    ]);

    if (!products.length) {
      view.innerHTML = `${demoNotice()}<div class="empty"><i class="fas fa-tags" aria-hidden="true"></i>
        Nenhuma oferta salva ainda.<div class="form-actions" style="justify-content:center">
        <a class="btn" href="#/conversor">Converter um link</a></div></div>`;
      return;
    }

    view.innerHTML = `${demoNotice()}
      <p class="view-intro">Suas ofertas salvas. Envie agora para os seus grupos do WhatsApp ou copie a mensagem pronta.</p>
      <div class="item-list">${products.map(p => `
        <article class="item">
          ${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="thumb"><i class="fas fa-image" aria-hidden="true"></i></span>'}
          <div style="min-width:0">
            <h3>${esc(p.title || 'Sem título')}</h3>
            <p><span class="tag tag-off tag-mk">${mkIcon(p.marketplace)}${esc(AF.MARKETPLACES[p.marketplace].label)}</span>
              ${p.price ? ' ' + esc(AF.brl(p.price)) : ''}${p.old_price ? ` <s>${esc(AF.brl(p.old_price))}</s>` : ''}</p>
          </div>
          <div class="actions">
            <button class="btn btn-sm" type="button" data-act="send" data-id="${esc(p.id)}"><i class="fas fa-paper-plane" aria-hidden="true"></i> Enviar</button>
            <button class="icon-btn" type="button" data-act="msg" data-id="${esc(p.id)}" aria-label="Copiar mensagem"><i class="fas fa-message" aria-hidden="true"></i></button>
            <button class="icon-btn" type="button" data-act="link" data-id="${esc(p.id)}" aria-label="Copiar link de afiliado"><i class="fas fa-link" aria-hidden="true"></i></button>
            <button class="icon-btn danger" type="button" data-act="del" data-id="${esc(p.id)}" aria-label="Excluir oferta"><i class="fas fa-trash" aria-hidden="true"></i></button>
          </div>
        </article>`).join('')}</div>`;

    view.querySelector('.item-list').addEventListener('click', async event => {
      const btn = event.target.closest('button[data-act]');
      if (!btn) return;
      const p = products.find(x => x.id === btn.dataset.id);
      if (btn.dataset.act === 'send') {
        if (!template) {
          toast('Crie um modelo de mensagem primeiro.', 'error');
          return;
        }
        openSendModal([{product: p, text: AF.renderTemplate(template.body, p)}]);
      } else if (btn.dataset.act === 'msg') {
        if (!template) {
          toast('Crie um modelo de mensagem primeiro.', 'error');
          return;
        }
        copy(AF.renderTemplate(template.body, p));
      } else if (btn.dataset.act === 'link') {
        copy(p.affiliate_url || p.original_url);
      } else if (btn.dataset.act === 'del' && confirm(`Excluir a oferta "${p.title}"?`)) {
        await api.remove('products', p.id);
        toast('Oferta excluída.');
        renderOffers();
      }
    });
  }

  // ───────────────────────── Modelos ─────────────────────────
  async function renderTemplates(selectedId) {
    const templates = await api.list('message_templates', {store_id: state.storeId}, 'created_at', true);
    const selected = selectedId === '__new'
      ? null
      : templates.find(t => t.id === selectedId) || templates[0] || null;
    const vars = ['chamada', 'titulo', 'preco', 'preco_antigo', 'desconto', 'economia', 'cupom', 'frete', 'loja', 'link'];
    const samples = {
      desconto: SAMPLE_PRODUCT,
      simples: {title: 'Monitor Gamer Curvo AOC AGON 27" 300Hz', price: 1149, marketplace: 'mercadolivre', affiliate_url: 'https://meli.la/1hZq6uH', free_shipping: true}
    };
    let sample = 'desconto';
    let seed = Math.random();

    view.innerHTML = `${demoNotice()}
      <p class="view-intro">Modelos definem como a oferta aparece no grupo. Use as variáveis abaixo; linhas cuja variável estiver vazia (ex.: sem cupom) somem sozinhas.
        Para sumir só um pedaço da linha, use colchetes: <code>Por *{preco}*[ - *{desconto} OFF*]</code>.
        <code>{chamada}</code> sorteia uma frase de abertura que combina com o desconto. Formatação do WhatsApp: <code>*negrito*</code>, <code>_itálico_</code>, <code>~riscado~</code>.</p>
      <div class="two-col">
        <section class="panel">
          <div class="field" style="margin-bottom:1rem">
            <label for="tpl-pick">Modelo</label>
            <div style="display:flex;gap:.5rem">
              <select class="select" id="tpl-pick">
                ${templates.map(t => `<option value="${esc(t.id)}"${selected && t.id === selected.id ? ' selected' : ''}>${esc(t.name)}${t.is_default ? ' (padrão)' : ''}</option>`).join('')}
                <option value="__new"${selected ? '' : ' selected'}>+ Novo modelo</option>
              </select>
            </div>
          </div>
          <form id="tpl-form" novalidate>
            <div class="field"><label for="tpl-name">Nome</label><input class="input" id="tpl-name" maxlength="80" required value="${esc(selected ? selected.name : '')}"></div>
            <div class="field" style="margin-top:1rem">
              <label for="tpl-body">Mensagem</label>
              <textarea class="input textarea" id="tpl-body" maxlength="4000" required>${esc(selected ? selected.body : '🔥 *{titulo}*\n💰 *{preco}*\n👉 {link}')}</textarea>
              <div class="vars" aria-label="Inserir variável">${vars.map(v => `<button type="button" data-var="${v}">{${v}}</button>`).join('')}</div>
            </div>
            <label style="display:flex;gap:.5rem;align-items:center;margin-top:1rem;font-size:.9rem">
              <input type="checkbox" id="tpl-default"${!selected || selected.is_default ? ' checked' : ''}> Usar como modelo padrão
            </label>
            <div class="form-actions">
              <button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Salvar</button>
              ${selected ? '<button class="btn btn-danger" type="button" id="tpl-del"><i class="fas fa-trash" aria-hidden="true"></i> Excluir</button>' : ''}
            </div>
          </form>
        </section>
        <section class="panel" aria-labelledby="tpl-prev-title">
          <h2 id="tpl-prev-title">Prévia</h2>
          <div class="form-actions" style="margin:.2rem 0 .8rem">
            <select class="select" id="tpl-sample" style="width:auto" aria-label="Produto de exemplo">
              <option value="desconto">Exemplo com desconto e cupom</option>
              <option value="simples">Exemplo sem desconto, frete grátis</option>
            </select>
            <button class="btn btn-outline btn-sm" type="button" id="tpl-reroll"><i class="fas fa-shuffle" aria-hidden="true"></i> Sortear chamada</button>
          </div>
          <div class="wa-preview"><div class="wa-bubble" id="tpl-preview"></div></div>
        </section>
      </div>

      <section class="panel">
        <h2>Modelos prontos</h2>
        <p>Adicione aos seus modelos e edite como quiser. Na campanha, marque vários para as ofertas saírem variadas.</p>
        <div class="preset-grid">${AF.TEMPLATE_PRESETS.map(t => `
          <article class="preset">
            <div class="preset-head"><h3>${esc(t.name)}</h3>
              <button class="btn btn-sm" type="button" data-preset="${esc(t.key)}">${templates.some(x => x.body === t.body) ? '<i class="fas fa-check" aria-hidden="true"></i> Adicionado' : '<i class="fas fa-plus" aria-hidden="true"></i> Adicionar'}</button></div>
            <p class="help">${esc(t.tip)}</p>
            <div class="wa-preview"><div class="wa-bubble">${waFormat(AF.renderTemplate(t.body, SAMPLE_PRODUCT, {random: () => 0}))}</div></div>
          </article>`).join('')}</div>
      </section>`;

    const body = $('tpl-body');
    const preview = () => { $('tpl-preview').innerHTML = waFormat(AF.renderTemplate(body.value, samples[sample], {random: () => seed})); };
    $('tpl-sample').addEventListener('change', event => { sample = event.target.value; preview(); });
    $('tpl-reroll').addEventListener('click', () => { seed = Math.random(); preview(); });
    view.querySelector('.preset-grid').addEventListener('click', async event => {
      const b = event.target.closest('[data-preset]');
      if (!b) return;
      const preset = AF.TEMPLATE_PRESETS.find(t => t.key === b.dataset.preset);
      const existing = templates.find(t => t.body === preset.body);
      if (existing) {
        renderTemplates(existing.id);
        return;
      }
      b.disabled = true;
      try {
        let name = preset.name;
        for (let n = 2; templates.some(t => t.name === name); n += 1) name = `${preset.name} ${n}`;
        const saved = await api.insert('message_templates', {store_id: state.storeId, name, body: preset.body, is_default: !templates.length});
        toast(`Modelo "${name}" adicionado!`);
        renderTemplates(saved.id);
      } catch (error) {
        b.disabled = false;
        toast('Erro ao adicionar: ' + (error.message || ''), 'error');
      }
    });
    preview();
    body.addEventListener('input', preview);

    view.querySelector('.vars').addEventListener('click', event => {
      const b = event.target.closest('[data-var]');
      if (!b) return;
      const token = `{${b.dataset.var}}`;
      const {selectionStart: s, selectionEnd: e, value} = body;
      body.value = value.slice(0, s) + token + value.slice(e);
      body.focus();
      body.setSelectionRange(s + token.length, s + token.length);
      preview();
    });

    $('tpl-pick').addEventListener('change', event => renderTemplates(event.target.value === '__new' ? '__new' : event.target.value));

    $('tpl-form').addEventListener('submit', async event => {
      event.preventDefault();
      const name = $('tpl-name').value.trim();
      const text = body.value.trim();
      if (!name || !text) {
        toast('Preencha nome e mensagem.', 'error');
        return;
      }
      const isDefault = $('tpl-default').checked;
      try {
        if (isDefault) {
          await Promise.all(templates.filter(t => t.is_default && (!selected || t.id !== selected.id))
            .map(t => api.update('message_templates', t.id, {is_default: false})));
        }
        const saved = selected
          ? await api.update('message_templates', selected.id, {name, body: text, is_default: isDefault})
          : await api.insert('message_templates', {store_id: state.storeId, name, body: text, is_default: isDefault});
        toast('Modelo salvo!');
        renderTemplates(saved.id);
      } catch (error) {
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });

    const del = $('tpl-del');
    if (del) {
      del.addEventListener('click', async () => {
        if (!confirm(`Excluir o modelo "${selected.name}"?`)) return;
        await api.remove('message_templates', selected.id);
        toast('Modelo excluído.');
        renderTemplates();
      });
    }
  }

  // ───────────────────────── Contas de afiliado ─────────────────────────
  async function renderAccounts() {
    const accounts = await accountsMap();
    const store = state.stores.find(s => s.id === state.storeId);
    // Credenciais guardadas no servidor (só status, nunca o segredo)
    let creds = {};
    if (!api.demo && SERVER_URL) {
      try {
        creds = (await server(`/credentials?store_id=${encodeURIComponent(state.storeId)}`, {method: 'GET'})).credentials;
      } catch {
        creds = {};
      }
    }
    // Contas que dependem do servidor só contam como conectadas com a credencial salva lá
    Object.keys(AF.MARKETPLACES).forEach(k => {
      if (AF.MARKETPLACES[k].server && !creds[k]) delete accounts[k];
    });

    view.innerHTML = `${demoNotice()}
      <section class="panel">
        <h2>Loja</h2>
        <p>Cada loja tem suas próprias contas, modelos e grupos. Útil para separar nichos.</p>
        <form id="store-form" class="mkt-row" style="grid-template-columns:1fr;padding:0;border:0">
          <div style="display:flex;gap:.5rem;flex-wrap:wrap">
            <input class="input" id="store-name" maxlength="80" required value="${esc(store ? store.name : '')}" aria-label="Nome da loja" style="flex:1 1 220px">
            <button class="btn btn-outline" type="submit">Renomear</button>
            <button class="btn btn-outline" type="button" id="store-new"><i class="fas fa-plus" aria-hidden="true"></i> Nova loja</button>
          </div>
        </form>
      </section>

      <section class="panel">
        <h2>Contas de afiliado</h2>
        <p>Com a conta cadastrada, o conversor gera links que pagam comissão para você.</p>
        ${Object.entries(AF.MARKETPLACES).map(([key, m]) => {
          const acc = accounts[key];
          const tag = acc && m.ready
            ? '<span class="tag tag-ok"><i class="fas fa-check" aria-hidden="true"></i> Conectada</span>'
            : acc ? '<span class="tag tag-soon">Salva · conversão em breve</span>'
              : !m.ready ? '<span class="tag tag-soon">Conversão em breve</span>'
                : '<span class="tag tag-off">Não conectada</span>';
          // m.steps / m.help / m.links são textos fixos definidos em js/affiliate.js
          return `
          <div class="mkt-row">
            ${mkIcon(key, 'mkt-badge')}
            <div>
              <strong>${esc(m.label)}</strong> <span class="program">${esc(m.program)}</span>
              ${m.server ? `
              <form data-secret="${key}" novalidate autocomplete="off">
                <input class="input" name="app_id" placeholder="${m.extra ? 'App Key' : 'App ID'}: ${esc(m.placeholder)}" aria-label="${m.extra ? 'App Key' : 'App ID'}"
                  value="${esc(creds[key] ? creds[key].appId : '')}" maxlength="30" inputmode="numeric">
                <input class="input" name="secret" type="password" autocomplete="new-password" maxlength="200" aria-label="${m.extra ? 'App Secret' : 'Secret'}"
                  placeholder="${creds[key] ? 'Secret salvo (digite só para trocar)' : m.extra ? 'App Secret' : 'Secret'}">
                ${m.extra ? `<input class="input" name="${esc(m.extra.name)}" placeholder="${esc(m.extra.placeholder)}" aria-label="${esc(m.extra.label)}"
                  value="${esc(acc ? acc.identifier : '')}" maxlength="64">` : ''}
                <button class="btn btn-sm" type="submit">${creds[key] ? 'Atualizar' : 'Conectar'}</button>
                ${creds[key] ? '<button class="btn btn-danger btn-sm" type="button" data-unlink="1">Remover</button>' : ''}
              </form>` : `
              <form data-mkt="${key}" novalidate>
                <input class="input" name="identifier" placeholder="${esc(m.placeholder)}" aria-label="${esc(m.field)}"
                  value="${esc(acc ? acc.identifier : '')}" maxlength="200">
                <button class="btn btn-sm" type="submit">Salvar</button>
                ${acc ? `<button class="btn btn-danger btn-sm" type="button" data-remove="${esc(acc.id)}">Remover</button>` : ''}
              </form>`}
              <p class="help">${esc(m.field)}. ${m.help}</p>
              <details class="howto"${acc ? '' : ' open'}>
                <summary><i class="fas fa-circle-question" aria-hidden="true"></i> Passo a passo: onde conseguir no site ${['magalu', 'mercadolivre', 'aliexpress', 'kabum'].includes(key) ? 'do' : 'da'} ${esc(m.label)}</summary>
                <div class="howto-links">
                  ${m.links.map(l => `<a class="btn btn-outline btn-sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-popup>
                    <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i> ${esc(l.label)}</a>`).join('')}
                </div>
                <ol>${m.steps.map(s => `<li>${s}</li>`).join('')}</ol>
              </details>
            </div>
            ${tag}
          </div>`;
        }).join('')}
      </section>`;

    // Contas com segredo (ex.: Shopee): vão para o servidor, que testa e guarda criptografado
    view.querySelectorAll('form[data-secret]').forEach(form => {
      const key = form.dataset.secret;
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const appId = AF.normalizeIdentifier(key, form.app_id.value);
        const secret = form.secret.value.trim();
        form.app_id.value = appId;
        if (!AF.MARKETPLACES[key].pattern.test(appId)) {
          toast(`${AF.MARKETPLACES[key].extra ? 'App Key' : 'App ID'} inválido: são só números.`, 'error');
          form.app_id.focus();
          return;
        }
        const extra = AF.MARKETPLACES[key].extra;
        const extraValue = extra ? form[extra.name].value.trim() : null;
        if (extra && !extra.pattern.test(extraValue)) {
          toast(`Informe o ${extra.label} (letras, números, - ou _).`, 'error');
          form[extra.name].focus();
          return;
        }
        if (!secret) {
          toast('Cole o Secret para conectar.', 'error');
          form.secret.focus();
          return;
        }
        const btn = form.querySelector('button[type=submit]');
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Testando…';
        try {
          await server(`/credentials/${key}`, {body: {store_id: state.storeId, app_id: appId, secret, ...(extra ? {[extra.name]: extraValue} : {})}});
          form.secret.value = '';
          toast(`${AF.MARKETPLACES[key].label} conectada!`);
          renderAccounts();
        } catch (error) {
          form.secret.value = '';
          toast(error.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Conectar';
        }
      });
      const unlink = form.querySelector('[data-unlink]');
      if (unlink) {
        unlink.addEventListener('click', async () => {
          if (!confirm(`Remover a conexão com a ${AF.MARKETPLACES[key].label}? O Secret será apagado do servidor.`)) return;
          try {
            await server(`/credentials/${key}/delete`, {body: {store_id: state.storeId}});
            toast('Conexão removida.');
          } catch (error) {
            toast(error.message, 'error');
          }
          renderAccounts();
        });
      }
    });

    view.querySelectorAll('form[data-mkt]').forEach(form => {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const key = form.dataset.mkt;
        const m = AF.MARKETPLACES[key];
        const value = AF.normalizeIdentifier(key, form.identifier.value);
        form.identifier.value = value;
        if (!m.pattern.test(value)) {
          toast(`Formato inválido. Exemplo: ${m.placeholder}`, 'error');
          form.identifier.focus();
          return;
        }
        try {
          await api.upsert('affiliate_accounts', {store_id: state.storeId, marketplace: key, identifier: value}, 'store_id,marketplace');
          toast(`${m.label} salva!`);
          renderAccounts();
        } catch (error) {
          toast('Erro ao salvar: ' + (error.message || ''), 'error');
        }
      });
      const rm = form.querySelector('[data-remove]');
      if (rm) {
        rm.addEventListener('click', async () => {
          await api.remove('affiliate_accounts', rm.dataset.remove);
          toast('Conta removida.');
          renderAccounts();
        });
      }
    });

    $('store-form').addEventListener('submit', async event => {
      event.preventDefault();
      const name = $('store-name').value.trim();
      if (!name) return;
      await api.update('stores', state.storeId, {name});
      await loadStores();
      renderChrome();
      toast('Loja renomeada.');
    });

    $('store-new').addEventListener('click', async () => {
      const name = prompt('Nome da nova loja:', 'Nova loja');
      if (!name || !name.trim()) return;
      const created = await api.insert('stores', {name: name.trim().slice(0, 80)});
      await api.insert('message_templates', {
        store_id: created.id, name: 'Oferta padrão', is_default: true,
        body: '🔥 *{titulo}*\n\nDe ~{preco_antigo}~\n💰 Por *{preco}*\n📉 {desconto} OFF\n🏷️ Cupom: *{cupom}*\n\n👉 {link}'
      });
      try {
        localStorage.setItem('ofertiva_store', created.id);
      } catch {
        // ignora
      }
      await loadStores();
      renderChrome();
      toast('Loja criada.');
      renderAccounts();
    });
  }

  // ───────────────────────── WhatsApp ─────────────────────────
  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '<p>Não consegui carregar o gerador de QR.</p>';
    const qr = window.qrcode(0, 'L');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({cellSize: 5, margin: 2, scalable: true});
  }

  async function renderWhatsApp() {
    if (api.demo || !SERVER_URL) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i>
        <div>A conexão com o WhatsApp precisa do Supabase e do servidor de envio configurados em <code>js/config.js</code>.</div></div>`;
      return;
    }

    const [instance] = await api.list('whatsapp_instances', {store_id: state.storeId});
    const status = instance ? instance.status : 'disconnected';

    if (status === 'connected') {
      await renderWhatsAppConnected(instance);
      return;
    }

    if (status === 'qr' || status === 'connecting') {
      view.innerHTML = `
        <div class="two-col">
          <section class="panel">
            <h2>Leia o QR code com o celular</h2>
            <ol class="wa-steps">
              <li>Abra o <strong>WhatsApp</strong> no celular do chip da operação.</li>
              <li>Toque em <strong>⋮ Mais opções</strong> (Android) ou <strong>Configurações</strong> (iPhone).</li>
              <li>Toque em <strong>Aparelhos conectados → Conectar um aparelho</strong>.</li>
              <li>Aponte a câmera para o código ao lado.</li>
            </ol>
            <div class="form-actions"><button class="btn btn-outline btn-sm" type="button" id="wa-cancel">Cancelar</button></div>
          </section>
          <section class="panel qr-panel" aria-live="polite">
            <div class="qr-box" id="qr-box">${instance.qr_code ? qrSvg(instance.qr_code)
              : '<span class="spinner" aria-hidden="true"></span><p>Gerando QR code…</p>'}</div>
            <p class="qr-hint">O código muda a cada ~20 segundos.</p>
          </section>
        </div>`;

      let lastQr = instance.qr_code;
      const timer = setInterval(async () => {
        try {
          const [fresh] = await api.list('whatsapp_instances', {store_id: state.storeId});
          if (!fresh || fresh.status === 'connected' || fresh.status === 'disconnected') {
            clearInterval(timer);
            if (fresh && fresh.status === 'connected') toast('WhatsApp conectado!');
            if (fresh && fresh.status === 'disconnected') toast('O QR code expirou. Gere um novo.', 'error');
            renderWhatsApp();
            return;
          }
          if (fresh.qr_code && fresh.qr_code !== lastQr) {
            lastQr = fresh.qr_code;
            $('qr-box').innerHTML = qrSvg(fresh.qr_code);
          }
        } catch {
          // tenta de novo no próximo ciclo
        }
      }, 2000);
      cleanup = () => clearInterval(timer);

      $('wa-cancel').addEventListener('click', async () => {
        try {
          await server(`/instances/${instance.id}/disconnect`);
        } catch (error) {
          toast(error.message, 'error');
        }
        renderWhatsApp();
      });
      return;
    }

    // Desconectado
    view.innerHTML = `
      <section class="panel wa-connect">
        <img class="wa-big" src="${BRANDS}whatsapp.webp" alt="" width="64" height="64">
        <h2>Conecte o WhatsApp da sua operação</h2>
        <p>A Ofertiva se conecta como um "aparelho conectado" (igual ao WhatsApp Web) e passa a enxergar seus grupos para publicar as ofertas.</p>
        <div class="notice" style="text-align:left"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
          <div>Use um <strong>chip dedicado</strong> às ofertas. Essa conexão não é oficial do WhatsApp e números que enviam muitas mensagens podem ser bloqueados.</div></div>
        <button class="btn btn-lg" type="button" id="wa-connect"><i class="fas fa-qrcode" aria-hidden="true"></i> Gerar QR code</button>
      </section>`;

    $('wa-connect').addEventListener('click', async event => {
      const btn = event.currentTarget;
      btn.disabled = true;
      try {
        const [existing] = await api.list('whatsapp_instances', {store_id: state.storeId});
        const inst = existing || await api.insert('whatsapp_instances', {store_id: state.storeId});
        await server(`/instances/${inst.id}/connect`);
        renderWhatsApp();
      } catch (error) {
        toast(error.message, 'error');
        btn.disabled = false;
      }
    });
  }

  async function renderWhatsAppConnected(instance) {
    const groups = await api.list('destinations', {store_id: state.storeId, channel: 'whatsapp'}, 'name', true);
    const phone = instance.phone ? '+' + instance.phone : 'número conectado';

    view.innerHTML = `
      <section class="panel wa-status">
        <div>
          <span class="tag tag-ok"><i class="fas fa-circle" aria-hidden="true" style="font-size:.5rem"></i> Conectado</span>
          <h2 style="margin-top:.5rem">${esc(phone)}</h2>
          <p>${groups.length} grupo${groups.length === 1 ? '' : 's'} encontrado${groups.length === 1 ? '' : 's'}. Marque os que devem receber ofertas.</p>
        </div>
        <div class="form-actions" style="margin-top:0">
          <button class="btn btn-outline btn-sm" type="button" id="wa-sync"><i class="fas fa-rotate" aria-hidden="true"></i> Atualizar grupos</button>
          <button class="btn btn-danger btn-sm" type="button" id="wa-logout"><i class="fas fa-link-slash" aria-hidden="true"></i> Desconectar</button>
        </div>
      </section>
      ${groups.length ? `
      <section class="panel">
        <h2>Grupos</h2>
        <ul class="group-list">${groups.map(g => `
          <li>
            <label><input type="checkbox" data-group="${esc(g.id)}"${g.active ? ' checked' : ''}> <span>${esc(g.name)}</span></label>
            <button class="btn btn-outline btn-sm" type="button" data-test="${esc(g.id)}">Enviar teste</button>
          </li>`).join('')}
        </ul>
      </section>` : `<div class="empty"><i class="fas fa-users" aria-hidden="true"></i>
        Nenhum grupo encontrado. Entre em um grupo com este número e clique em "Atualizar grupos".</div>`}`;

    $('wa-sync').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      try {
        const {count} = await server(`/instances/${instance.id}/sync-groups`);
        toast(`${count} grupo${count === 1 ? '' : 's'} sincronizado${count === 1 ? '' : 's'}.`);
      } catch (error) {
        toast(error.message, 'error');
      }
      renderWhatsApp();
    });

    $('wa-logout').addEventListener('click', async () => {
      if (!confirm('Desconectar este WhatsApp da Ofertiva? Os envios param até você conectar de novo.')) return;
      try {
        await server(`/instances/${instance.id}/disconnect`);
        toast('WhatsApp desconectado.');
      } catch (error) {
        toast(error.message, 'error');
      }
      renderWhatsApp();
    });

    const list = view.querySelector('.group-list');
    if (!list) return;
    list.addEventListener('change', async event => {
      const box = event.target.closest('[data-group]');
      if (!box) return;
      try {
        await api.update('destinations', box.dataset.group, {active: box.checked});
      } catch (error) {
        box.checked = !box.checked;
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });
    list.addEventListener('click', async event => {
      const btn = event.target.closest('[data-test]');
      if (!btn) return;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Enviando';
      try {
        const {results} = await server('/send', {
          body: {destination_ids: [btn.dataset.test], text: '✅ Teste da Ofertiva: este grupo está pronto para receber ofertas.'}
        });
        const r = results[0];
        toast(r && r.status === 'sent' ? 'Mensagem de teste enviada!' : 'Falhou: ' + ((r && r.error) || 'erro desconhecido'), r && r.status === 'sent' ? '' : 'error');
      } catch (error) {
        toast(error.message, 'error');
      }
      btn.disabled = false;
      btn.textContent = 'Enviar teste';
    });
  }

  // ───────────────────────── Telegram ─────────────────────────
  async function renderTelegram() {
    if (api.demo || !SERVER_URL) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i>
        <div>O Telegram precisa do Supabase e do servidor de envio configurados em <code>js/config.js</code>.</div></div>`;
      return;
    }
    const {bot} = await server(`/telegram?store_id=${encodeURIComponent(state.storeId)}`, {method: 'GET'});
    if (!bot) {
      renderTelegramConnect();
      return;
    }

    // Busca canais em que o bot entrou desde a última visita
    await server('/telegram/sync', {body: {store_id: state.storeId}}).catch(error => toast(error.message, 'error'));
    const chats = await api.list('destinations', {store_id: state.storeId, channel: 'telegram'}, 'name', true);
    const user = '@' + bot.username;

    view.innerHTML = `
      <section class="panel wa-status">
        <div>
          <span class="tag tag-ok"><i class="fas fa-circle" aria-hidden="true" style="font-size:.5rem"></i> Conectado</span>
          <h2 style="margin-top:.5rem"><a href="https://t.me/${esc(bot.username)}" target="_blank" rel="noopener" style="color:inherit">${esc(user)}</a></h2>
          <p>${chats.length} canal${chats.length === 1 ? '' : 'is'} ou grupo${chats.length === 1 ? '' : 's'} encontrado${chats.length === 1 ? '' : 's'}. Marque os que devem receber ofertas.</p>
        </div>
        <div class="form-actions" style="margin-top:0">
          <button class="btn btn-outline btn-sm" type="button" id="tg-sync"><i class="fas fa-rotate" aria-hidden="true"></i> Atualizar canais</button>
          <button class="btn btn-danger btn-sm" type="button" id="tg-logout"><i class="fas fa-link-slash" aria-hidden="true"></i> Desconectar</button>
        </div>
      </section>

      <div class="two-col">
        <section class="panel">
          <h2>Adicione o bot onde você publica</h2>
          <ol class="wa-steps">
            <li><strong>Canal:</strong> abra o canal → <strong>Administradores</strong> → <strong>Adicionar administrador</strong>, procure <strong>${esc(user)}</strong> e deixe ligada a permissão <strong>Publicar mensagens</strong>.</li>
            <li><strong>Grupo:</strong> abra o grupo → <strong>Adicionar membros</strong> e procure <strong>${esc(user)}</strong> (como administrador é melhor).</li>
            <li>Volte aqui e clique em <strong>Atualizar canais</strong>.</li>
          </ol>
          <form id="tg-add" class="form-grid" novalidate style="margin-top:1rem">
            <div class="field full"><label for="tg-chat">Não apareceu? Informe o @ ou o link do canal</label>
              <input class="input" id="tg-chat" maxlength="120" placeholder="@meucanal ou t.me/meucanal" autocomplete="off"></div>
            <div class="form-actions full" style="margin-top:0"><button class="btn btn-outline" type="submit"><i class="fas fa-plus" aria-hidden="true"></i> Adicionar canal</button></div>
          </form>
        </section>

        <section class="panel">
          <h2>Canais e grupos</h2>
          ${chats.length ? `<ul class="group-list">${chats.map(g => `
            <li>
              <label><input type="checkbox" data-group="${esc(g.id)}"${g.active ? ' checked' : ''}> <span>${esc(g.name)}</span></label>
              <button class="btn btn-outline btn-sm" type="button" data-test="${esc(g.id)}">Enviar teste</button>
            </li>`).join('')}
          </ul>` : `<div class="empty"><img class="soon-logo" src="${BRANDS}telegram.webp" alt="" width="40" height="40">
            Nenhum canal ainda. Adicione ${esc(user)} a um canal ou grupo e clique em "Atualizar canais".</div>`}
        </section>
      </div>`;

    $('tg-sync').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      try {
        const {count} = await server('/telegram/sync', {body: {store_id: state.storeId}});
        toast(`${count} canal${count === 1 ? '' : 'is'} ou grupo${count === 1 ? '' : 's'} conectado${count === 1 ? '' : 's'}.`);
      } catch (error) {
        toast(error.message, 'error');
      }
      renderTelegram();
    });

    $('tg-logout').addEventListener('click', async () => {
      if (!confirm(`Desconectar o ${user}? Os canais do Telegram saem das campanhas e espelhamentos.`)) return;
      try {
        await server('/telegram/disconnect', {body: {store_id: state.storeId}});
        toast('Telegram desconectado.');
      } catch (error) {
        toast(error.message, 'error');
      }
      renderTelegram();
    });

    $('tg-add').addEventListener('submit', async event => {
      event.preventDefault();
      const input = $('tg-chat');
      if (!input.value.trim()) return input.focus();
      const btn = event.currentTarget.querySelector('button');
      btn.disabled = true;
      try {
        const {name, type} = await server('/telegram/add-chat', {body: {store_id: state.storeId, chat: input.value}});
        toast(`${type} "${name}" adicionado!`);
        renderTelegram();
      } catch (error) {
        toast(error.message, 'error');
        btn.disabled = false;
      }
    });

    const list = view.querySelector('.group-list');
    if (!list) return;
    list.addEventListener('change', async event => {
      const box = event.target.closest('[data-group]');
      if (!box) return;
      try {
        await api.update('destinations', box.dataset.group, {active: box.checked});
      } catch (error) {
        box.checked = !box.checked;
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });
    list.addEventListener('click', async event => {
      const btn = event.target.closest('[data-test]');
      if (!btn) return;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Enviando';
      try {
        const {results} = await server('/send', {
          body: {destination_ids: [btn.dataset.test], text: '✅ *Teste da Ofertiva:* este canal está pronto para receber ofertas.'}
        });
        const r = results[0];
        toast(r && r.status === 'sent' ? 'Mensagem de teste enviada!' : 'Falhou: ' + ((r && r.error) || 'erro desconhecido'), r && r.status === 'sent' ? '' : 'error');
      } catch (error) {
        toast(error.message, 'error');
      }
      btn.disabled = false;
      btn.textContent = 'Enviar teste';
    });
  }

  function renderTelegramConnect() {
    view.innerHTML = `
      <div class="two-col">
        <section class="panel">
          <img class="wa-big" src="${BRANDS}telegram.webp" alt="" width="56" height="56">
          <h2>Conecte um bot do Telegram</h2>
          <p>As ofertas são publicadas pelo seu bot, pela API oficial do Telegram. Leva 2 minutos e não tem risco de bloqueio.</p>
          <ol class="wa-steps">
            <li>No Telegram, abra o <a href="https://t.me/BotFather" target="_blank" rel="noopener" style="color:var(--brand)">@BotFather</a> (o selo azul confirma que é o oficial).</li>
            <li>Envie <code>/newbot</code>, escolha um nome (ex.: <em>Ofertas da Ana</em>) e um usuário terminado em <code>bot</code> (ex.: <em>ofertasdaana_bot</em>).</li>
            <li>Ele responde com um <strong>token</strong> parecido com <code>123456789:AAH…</code>. Copie e cole no campo <strong>Token</strong>.</li>
          </ol>
        </section>
        <section class="panel">
          <h2>Token do bot</h2>
          <form id="tg-form" class="form-grid" novalidate>
            <div class="field full"><label for="tg-token">Token</label>
              <input class="input" id="tg-token" type="password" autocomplete="off" spellcheck="false" required placeholder="123456789:AA…"></div>
            <p class="help full">O token fica guardado criptografado no servidor e não aparece mais no painel. Use um bot só para a Ofertiva.</p>
            <div class="form-actions full"><button class="btn" type="submit"><i class="fas fa-plug" aria-hidden="true"></i> Conectar bot</button></div>
          </form>
        </section>
      </div>`;

    $('tg-form').addEventListener('submit', async event => {
      event.preventDefault();
      const input = $('tg-token');
      if (!input.value.trim()) return input.focus();
      const btn = event.currentTarget.querySelector('button');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Conectando';
      try {
        const {username} = await server('/telegram/connect', {body: {store_id: state.storeId, token: input.value.trim()}});
        input.value = '';
        toast(`@${username} conectado!`);
        renderTelegram();
      } catch (error) {
        toast(error.message, 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-plug" aria-hidden="true"></i> Conectar bot';
      }
    });
  }

  // ───────────────────────── Enviar oferta agora ─────────────────────────
  // items: [{product, text}] — envia cada oferta, em sequência, para os grupos escolhidos
  async function openSendModal(items) {
    const modal = $('send-modal');
    if (api.demo || !SERVER_URL) {
      toast('O envio precisa do Supabase e do servidor configurados.', 'error');
      return;
    }
    const groups = (await api.list('destinations', {store_id: state.storeId, active: true}, 'name', true));
    const first = items[0];
    const many = items.length > 1;

    modal.innerHTML = `
      <form method="dialog" class="modal-body" id="send-form">
        <header class="modal-head">
          <h2 id="send-title">${many ? `Enviar ${items.length} ofertas agora` : 'Enviar oferta agora'}</h2>
          <button class="icon-btn" value="cancel" aria-label="Fechar"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </header>
        ${many ? `<p class="modal-msg" style="display:block">Prévia da 1ª oferta. As outras seguem o mesmo modelo, com uma pausa entre cada envio.</p>` : ''}
        <div class="wa-preview"><div class="wa-bubble">${first.product.image_url ? '<i class="fas fa-image" aria-hidden="true"></i> <em>[imagem do produto]</em>\n' : ''}${waFormat(first.text)}</div></div>
        ${groups.length ? `
          <fieldset class="send-groups">
            <legend>Grupos e canais (${groups.length})</legend>
            <label class="all"><input type="checkbox" id="send-all" checked> Todos</label>
            ${groups.map(g => `<label><input type="checkbox" name="g" value="${esc(g.id)}" checked> ${destName(g)}</label>`).join('')}
          </fieldset>` : `<div class="notice"><i class="fas fa-circle-info" aria-hidden="true"></i>
            <div>Nenhum grupo ou canal ativo. Conecte o <a href="#/whatsapp" style="color:var(--brand)">WhatsApp</a> ou o <a href="#/telegram" style="color:var(--brand)">Telegram</a> e marque onde publicar.</div></div>`}
        <p class="modal-msg" id="send-msg" role="status"></p>
        <div class="form-actions">
          <button class="btn" type="button" id="send-go"${groups.length ? '' : ' disabled'}><i class="fas fa-paper-plane" aria-hidden="true"></i> Enviar</button>
          <button class="btn btn-outline" value="cancel">Cancelar</button>
        </div>
      </form>`;
    modal.showModal();

    const all = $('send-all');
    if (all) {
      all.addEventListener('change', () => modal.querySelectorAll('input[name=g]').forEach(i => { i.checked = all.checked; }));
    }

    $('send-go').addEventListener('click', async event => {
      const btn = event.currentTarget;
      const ids = [...modal.querySelectorAll('input[name=g]:checked')].map(i => i.value);
      if (!ids.length) {
        $('send-msg').textContent = 'Escolha pelo menos um grupo.';
        return;
      }
      btn.disabled = true;
      let ok = 0;
      let total = 0;
      const problems = [];
      for (const [index, item] of items.entries()) {
        $('send-msg').textContent = `Enviando oferta ${index + 1} de ${items.length} para ${ids.length} grupo${ids.length > 1 ? 's' : ''}… (há uma pausa de alguns segundos entre grupos)`;
        try {
          const out = await server('/send', {
            body: {destination_ids: ids, text: item.text, image_url: item.product.image_url || null, product_id: item.product.id || null}
          });
          total += out.results.length;
          ok += out.results.filter(r => r.status === 'sent').length;
          if (out.imageError) problems.push(`Imagem não usada (${item.product.title || 'oferta'}): ${out.imageError}`);
          out.results.filter(r => r.status !== 'sent').forEach(f => problems.push(`${f.name}: ${f.error}`));
        } catch (error) {
          problems.push(error.message);
          break;
        }
      }
      $('send-msg').innerHTML = `<strong>${ok} de ${total} mensagens enviadas.</strong>` +
        problems.slice(0, 8).map(p => `<br>✗ ${esc(p)}`).join('');
      btn.hidden = true;
    });
  }

  // ───────────────────────── Buscar produtos ─────────────────────────
  const SEARCH_TABS = [
    {key: 'shopee', label: 'Shopee'},
    {key: 'aliexpress', label: 'AliExpress'},
    {key: 'mercadolivre', label: 'Mercado Livre'},
    {key: 'amazon', label: 'Amazon'},
    {key: 'magalu', label: 'Magalu'},
    {key: 'kabum', label: 'KaBuM!'},
    {key: 'terabyte', label: 'Terabyte'}
  ];
  const QUEUE_LIMIT = 500;
  const searchState = {tab: 'shopee', keyword: '', sort: 'vendidos', page: 1, items: [], hasNext: false};

  const pct = rate => {
    if (rate == null || isNaN(rate)) return '';
    const n = Number(rate) <= 1 ? Number(rate) * 100 : Number(rate);
    return n.toLocaleString('pt-BR', {maximumFractionDigits: 1}) + '%';
  };

  async function renderSearch() {
    try {
      searchState.tab = sessionStorage.getItem('ofertiva_search_tab') || searchState.tab;
    } catch {
      // ignora
    }

    view.innerHTML = `
      <section class="panel search-head">
        <div class="search-title">
          <span class="search-icon"><i class="fas fa-magnifying-glass" aria-hidden="true"></i></span>
          <div><h2>Buscar produtos</h2><p>Encontre ofertas nos marketplaces e envie para os seus grupos.</p></div>
        </div>
        <div class="tabs" role="tablist" aria-label="Marketplace">
          ${SEARCH_TABS.map(t => `<button type="button" role="tab" class="tab" data-tab="${t.key}"
            aria-selected="${t.key === searchState.tab}">${mkIcon(t.key, 'tab-dot')}${esc(t.label)}</button>`).join('')}
        </div>
      </section>
      <div id="search-body"></div>`;

    view.querySelector('.tabs').addEventListener('click', event => {
      const tab = event.target.closest('[data-tab]');
      if (!tab || tab.dataset.tab === searchState.tab) return;
      searchState.tab = tab.dataset.tab;
      try {
        sessionStorage.setItem('ofertiva_search_tab', searchState.tab);
      } catch {
        // ignora
      }
      view.querySelectorAll('[data-tab]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
      renderSearchBody();
    });

    await renderSearchBody();
  }

  async function renderSearchBody() {
    const body = $('search-body');
    const tab = searchState.tab;

    const isML = tab === 'mercadolivre';
    const isMagalu = tab === 'magalu';
    // Lojas buscadas pela extensão, no Chrome do usuário (bloqueiam servidores): tipo da mensagem e versão mínima
    const EXT_SEARCH = {
      mercadolivre: {type: 'mlSearch', min: 5},
      magalu: {type: 'magaluSearch', min: 6},
      amazon: {type: 'storeSearch', min: 8},
      kabum: {type: 'storeSearch', min: 8},
      terabyte: {type: 'storeSearch', min: 8}
    };
    const viaExt = Boolean(EXT_SEARCH[tab]);
    const localLink = viaExt && !isML; // link montado aqui com a conta cadastrada (tag, loja, Awin, p=)
    const storeName = (AF.MARKETPLACES[tab] && AF.MARKETPLACES[tab].label) || tab;
    const ACCOUNT_HINT = {
      magalu: 'o link da sua loja <strong>Influenciador Magalu</strong>',
      amazon: 'a sua <strong>tag de associado da Amazon</strong>',
      kabum: 'o seu <strong>ID de publisher da Awin</strong> (programa da KaBuM!)',
      terabyte: 'o seu <strong>código de parceiro da Terabyte</strong>'
    };
    // Cada loja tem os seus resultados
    if (searchState.itemsTab !== tab) {
      searchState.itemsTab = tab;
      searchState.items = [];
      searchState.hasNext = false;
      searchState.next = null;
      searchState.page = 1;
    }

    const viaApi = tab === 'shopee' || tab === 'aliexpress'; // busca pela API oficial, no servidor
    if (!viaApi && !viaExt) {
      const info = {
        amazon: {
          icon: 'fas fa-puzzle-piece',
          title: 'Amazon: capture pela extensão do Chrome',
          text: 'A Amazon bloqueia buscas feitas por servidores. Com a extensão da Ofertiva, faça a busca no site da Amazon, clique no ícone da Ofertiva e mande os produtos para a fila.'
        }
      }[tab];
      body.innerHTML = `
        <div class="soon">
          <i class="${info.icon}" aria-hidden="true"></i>
          <h2>${esc(info.title)}</h2>
          <p>${esc(info.text)}</p>
          <div class="form-actions" style="justify-content:center">
            <a class="btn" href="#/extensao"><i class="fas fa-puzzle-piece" aria-hidden="true"></i> Instalar a extensão</a>
            <a class="btn btn-outline" href="#/conversor"><i class="fas fa-link" aria-hidden="true"></i> Converter um link</a>
          </div>
        </div>`;
      return;
    }

    if (api.demo || !SERVER_URL) {
      body.innerHTML = `<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i><div>A busca precisa do Supabase e do servidor configurados.</div></div>`;
      return;
    }

    let storeAccount = null;
    if (viaExt) {
      // A busca roda na extensão, no Chrome do usuário (as lojas bloqueiam servidores)
      body.innerHTML = '<p class="view-intro"><span class="spinner" aria-hidden="true"></span> Procurando a extensão da Ofertiva…</p>';
      const ping = await extMessage({type: 'ping'});
      const ver = ping && ping.ok ? String(ping.version || '0').split('.').map(Number) : null;
      if (!ver || ver[0] * 100 + (ver[1] || 0) < EXT_SEARCH[tab].min) {
        body.innerHTML = `
          <div class="soon">
            ${mkIcon(tab, 'soon-logo')}
            <h2>${ver ? 'Atualize a extensão da Ofertiva' : `A busca de ${esc(storeName)} usa a extensão do Chrome`}</h2>
            <p>${isML ? `O Mercado Livre bloqueia buscas feitas por servidores. A extensão faz a busca no <strong>seu Chrome</strong> e gera os links
              de afiliado com o <strong>Gerador de Links</strong> da sua conta, sem você copiar nada.`
              : `${esc(storeName)} bloqueia buscas feitas por servidores. A extensão faz a busca no <strong>seu Chrome</strong> e cada produto já sai com
              ${ACCOUNT_HINT[tab]}.`}</p>
            ${ver ? '<p style="margin-top:.6rem">Baixe a versão nova na tela da extensão e clique em <strong>Recarregar</strong> em chrome://extensions.</p>' : ''}
            <div class="form-actions" style="justify-content:center">
              <a class="btn" href="#/extensao"><i class="fas fa-puzzle-piece" aria-hidden="true"></i> ${ver ? 'Baixar a versão nova' : 'Instalar a extensão'}</a>
            </div>
          </div>`;
        return;
      }
      if (localLink) {
        const account = (await accountsMap())[tab];
        storeAccount = account && account.identifier;
        if (!storeAccount) {
          body.innerHTML = `
            <div class="soon">
              ${mkIcon(tab, 'soon-logo')}
              <h2>Conecte a sua conta ${esc(storeName)}</h2>
              <p>Os produtos saem com ${ACCOUNT_HINT[tab]}. Cadastre uma vez em Contas de afiliado.</p>
              <div class="form-actions" style="justify-content:center"><a class="btn" href="#/lojas"><i class="fas fa-store" aria-hidden="true"></i> Ir para Contas de afiliado</a></div>
            </div>`;
          return;
        }
      }
    }

    let creds = {};
    if (!viaExt) {
      body.innerHTML = `<p class="view-intro"><span class="spinner" aria-hidden="true"></span> Verificando sua conta ${storeName}…</p>`;
      try {
        creds = (await server(`/credentials?store_id=${encodeURIComponent(state.storeId)}`, {method: 'GET'})).credentials;
      } catch (error) {
        body.innerHTML = `<div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${esc(error.message)}</div></div>`;
        return;
      }
    }
    if (!viaExt && !creds[tab]) {
      body.innerHTML = `
        <div class="soon">
          ${mkIcon(tab, 'soon-logo')}
          <h2>Conecte sua conta ${storeName}</h2>
          <p>A busca usa a API oficial de afiliados ${tab === 'shopee' ? 'da Shopee. Cadastre o <strong>App ID</strong> e o <strong>Secret</strong>'
            : 'do AliExpress. Cadastre o <strong>App Key</strong>, o <strong>App Secret</strong> e o <strong>Tracking ID</strong>'} uma vez e os produtos já chegam com o seu link de afiliado.</p>
          <div class="form-actions" style="justify-content:center"><a class="btn" href="#/lojas"><i class="fas fa-store" aria-hidden="true"></i> Ir para Contas de afiliado</a></div>
        </div>`;
      return;
    }

    // Campanhas da loja: marcar um produto = colocar na fila da campanha escolhida
    const campaigns = await api.list('campaigns', {store_id: state.storeId}, 'created_at', true);
    let campaignId = null;
    try {
      campaignId = sessionStorage.getItem('ofertiva_campaign');
    } catch {
      campaignId = null;
    }
    if (!campaigns.some(c => c.id === campaignId)) campaignId = campaigns.length ? campaigns[0].id : null;

    body.innerHTML = `
      <form class="panel search-form" id="search-form" role="search">
        <div class="field grow">
          <label for="search-q">Produto</label>
          <input class="input" id="search-q" type="search" maxlength="100" placeholder="Ex.: fone bluetooth, air fryer, tênis…" value="${esc(searchState.keyword || 'ofertas')}" required>
        </div>
        <div class="field"${viaExt ? ' hidden' : ''}>
          <label for="search-sort">Ordenar por</label>
          <select class="select" id="search-sort">
            ${[['vendidos', 'Mais vendidos'], ['relevancia', 'Relevância'], ['comissao', 'Maior comissão'], ['menor_preco', 'Menor preço'], ['maior_preco', 'Maior preço']]
              .filter(([v]) => tab === 'shopee' || v !== 'comissao')
              .map(([v, l]) => `<option value="${v}"${v === searchState.sort ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <button class="btn" type="submit"><i class="fas fa-magnifying-glass" aria-hidden="true"></i> Buscar</button>
      </form>

      <div class="panel queue-bar" id="queue-bar">
        ${campaigns.length ? `
          <div class="field queue-target">
            <label for="queue-campaign"><i class="fas fa-bolt" aria-hidden="true"></i> Produtos marcados vão para a fila da campanha</label>
            <select class="select" id="queue-campaign">
              ${campaigns.map(c => `<option value="${esc(c.id)}"${c.id === campaignId ? ' selected' : ''}>${esc(c.name)}${c.active ? '' : ' (pausada)'}</option>`).join('')}
            </select>
          </div>
          <div class="queue-stats">
            <span class="stat-chip"><strong id="q-count">0</strong> / ${QUEUE_LIMIT}<small>na fila</small></span>
            <label class="select-all"><input type="checkbox" id="sel-all"> <span>Marcar todos</span></label>
            <a class="btn btn-outline btn-sm" href="#/campanhas"><i class="fas fa-list" aria-hidden="true"></i> Ver fila</a>
          </div>` : `
          <div class="notice" style="margin:0;flex:1"><i class="fas fa-bolt" aria-hidden="true"></i>
            <div>Crie uma <strong>campanha</strong> para que os produtos marcados entrem numa fila e sejam publicados sozinhos nos seus grupos.</div></div>
          <a class="btn" href="#/campanhas"><i class="fas fa-plus" aria-hidden="true"></i> Criar campanha</a>`}
      </div>

      ${localLink ? `<p class="help ml-note"><i class="fas fa-circle-info" aria-hidden="true"></i> <span>A busca roda no seu Chrome pela extensão.
        ${isMagalu ? `Cada produto sai com o link da sua loja <strong>magazinevoce.com.br/magazine${esc(storeAccount)}</strong>.`
          : `Cada produto sai com ${ACCOUNT_HINT[tab]} (<strong>${esc(storeAccount)}</strong>).`}
        ${tab === 'kabum' || tab === 'terabyte' ? 'Mostra a primeira página de resultados da loja.' : ''}</span></p>` : ''}
      ${isML ? `<p class="help ml-note"><i class="fas fa-circle-info" aria-hidden="true"></i> <span>A busca roda no seu Chrome pela extensão. Ao marcar um produto,
        o link de afiliado é gerado no <strong>Gerador de Links</strong> da sua conta do Mercado Livre (o produto também entra na sua lista "Minhas recomendações").
        Anúncios patrocinados ficam de fora.</span></p>` : ''}
      <div class="product-grid" id="product-grid"></div>
      <div class="form-actions" style="justify-content:center"><button class="btn btn-outline" type="button" id="load-more" hidden>Carregar mais</button></div>`;

    const grid = $('product-grid');
    const queued = new Map(); // external_id → {queueId, productId}

    // Carrega o que já está na fila desta campanha (para mostrar marcado)
    const loadQueue = async () => {
      queued.clear();
      if (!campaignId) return;
      const {data, error} = await db.from('campaign_queue')
        .select('id, product_id, products (external_id)').eq('campaign_id', campaignId).eq('status', 'pending');
      if (error) throw error;
      data.forEach(r => r.products && r.products.external_id && queued.set(r.products.external_id, {queueId: r.id, productId: r.product_id}));
    };

    const updateBar = () => {
      if ($('q-count')) $('q-count').textContent = String(queued.size);
      const all = $('sel-all');
      if (all) {
        const shown = searchState.items.filter(p => queued.has(p.external_id)).length;
        all.checked = shown > 0 && shown === searchState.items.length;
        all.indeterminate = shown > 0 && shown < searchState.items.length;
        all.disabled = !searchState.items.length;
      }
      $('load-more').hidden = !searchState.hasNext;
    };

    const cardHtml = (p, i) => {
      const inQueue = queued.has(p.external_id);
      return `
      <article class="pcard${inQueue ? ' is-selected' : ''}" data-i="${i}">
        <label class="pcard-check" title="${campaignId ? 'Adicionar à fila da campanha' : 'Crie uma campanha primeiro'}">
          <input type="checkbox" data-sel="${i}"${inQueue ? ' checked' : ''}${campaignId ? '' : ' disabled'} aria-label="Adicionar à fila: ${esc(p.title)}"></label>
        ${p.discount_pct ? `<span class="pcard-off">-${esc(p.discount_pct)}%</span>` : ''}
        ${inQueue ? '<span class="pcard-queued"><i class="fas fa-bolt" aria-hidden="true"></i> Na fila</span>' : ''}
        <div class="pcard-img">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>
        <div class="pcard-body">
          <h3 title="${esc(p.title)}">${esc(p.title)}</h3>
          <p class="pcard-price">${p.old_price ? `<s>${esc(AF.brl(p.old_price))}</s>` : ''}<strong>${esc(AF.brl(p.price))}</strong></p>
          <p class="pcard-meta">
            ${p.commission_rate != null ? `<span class="tag tag-ok">Comissão ${esc(pct(p.commission_rate))}</span>` : ''}
            ${p.sales ? `<span>${esc(Number(p.sales).toLocaleString('pt-BR'))} vendidos</span>` : ''}
          </p>
          ${p.shop_name ? `<p class="pcard-shop"><i class="fas fa-store" aria-hidden="true"></i> ${esc(p.shop_name)}</p>` : ''}
        </div>
        <div class="pcard-actions">
          <button class="icon-btn" type="button" data-send="${i}" aria-label="Enviar agora para os grupos"><i class="fas fa-paper-plane" aria-hidden="true"></i></button>
          <button class="icon-btn" type="button" data-copy="${i}" aria-label="Copiar link de afiliado"><i class="fas fa-copy" aria-hidden="true"></i></button>
          <a class="icon-btn" href="${esc(p.affiliate_url || p.original_url)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir produto"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
        </div>
      </article>`;
    };

    const drawGrid = () => {
      grid.innerHTML = searchState.items.length
        ? searchState.items.map(cardHtml).join('')
        : (searchState.keyword ? `<div class="empty"><i class="fas fa-box-open" aria-hidden="true"></i>Nenhum produto encontrado${viaExt && searchState.keyword === 'ofertas'
          ? `. Em ${esc(storeName)}, busque pelo nome de um produto (ex.: fone bluetooth, SSD, air fryer, monitor).` : '.'}</div>` : '');
      updateBar();
    };

    // Salva o produto (ou reaproveita o já salvo com o mesmo código da Shopee)
    const ensureProduct = async p => {
      const {data, error} = await db.from('products').select('id')
        .eq('store_id', state.storeId).eq('marketplace', tab).eq('external_id', p.external_id).limit(1);
      if (error) throw error;
      if (data.length) {
        if (p.affiliate_url) await api.update('products', data[0].id, {affiliate_url: p.affiliate_url});
        return data[0].id;
      }
      const saved = await api.insert('products', {
        store_id: state.storeId,
        marketplace: tab,
        free_shipping: !!p.free_shipping,
        source: 'busca',
        external_id: p.external_id,
        original_url: p.original_url,
        affiliate_url: p.affiliate_url,
        title: p.title,
        image_url: p.image_url,
        price: p.price,
        old_price: p.old_price,
        discount_pct: p.discount_pct,
        commission_rate: p.commission_rate != null ? (Number(p.commission_rate) > 1 ? Number(p.commission_rate) / 100 : Number(p.commission_rate)) : null,
        sales: p.sales,
        shop_name: p.shop_name
      });
      return saved.id;
    };

    // Mercado Livre: gera os links de afiliado que faltam (Gerador de Links, pela extensão)
    const ensureLinks = async list => {
      if (localLink) {
        list.filter(p => !p.affiliate_url).forEach(p => {
          const out = AF.convert(p.original_url, tab, storeAccount);
          if (out.ok) p.affiliate_url = out.url;
        });
        return;
      }
      const missing = isML ? list.filter(p => !p.affiliate_url) : [];
      if (!missing.length) return;
      toast(`Gerando ${missing.length} link${missing.length === 1 ? '' : 's'} de afiliado no Mercado Livre…`);
      const out = await extMessage({type: 'mlLinks', urls: missing.map(p => p.original_url)});
      if (!out) throw new Error('A extensão não respondeu. Confira se ela está ativa no Chrome.');
      if (!out.ok) throw new Error(out.error || 'Não consegui gerar os links no Mercado Livre.');
      const byUrl = new Map(out.links.filter(l => l.link).map(l => [l.url, l.link]));
      missing.forEach(p => { if (byUrl.has(p.original_url)) p.affiliate_url = byUrl.get(p.original_url); });
      const failed = out.links.find(l => !l.link);
      if (failed && !byUrl.size) throw new Error(failed.error || 'O Gerador de Links não gerou o link.');
    };

    const addToQueue = async p => {
      if (queued.has(p.external_id)) return;
      if (queued.size >= QUEUE_LIMIT) throw new Error(`A fila aceita até ${QUEUE_LIMIT} produtos.`);
      await ensureLinks([p]);
      if (!p.affiliate_url) throw new Error('Sem link de afiliado para este produto: não entra na fila.');
      const productId = await ensureProduct(p);
      const {data, error} = await db.from('campaign_queue')
        .upsert({user_id: state.user.id, campaign_id: campaignId, product_id: productId, status: 'pending', position: Date.now() / 1000},
          {onConflict: 'campaign_id,product_id'})
        .select('id').single();
      if (error) throw error;
      queued.set(p.external_id, {queueId: data.id, productId});
    };

    const removeFromQueue = async p => {
      const q = queued.get(p.external_id);
      if (!q) return;
      await api.remove('campaign_queue', q.queueId);
      queued.delete(p.external_id);
    };

    const runSearch = async append => {
      const btn = $('search-form').querySelector('button[type=submit]');
      btn.disabled = true;
      if (!append) grid.innerHTML = `<p class="view-intro"><span class="spinner" aria-hidden="true"></span> Buscando ${viaExt ? `em ${esc(storeName)} (pelo seu Chrome)` : tab === 'aliexpress' ? 'no AliExpress' : 'na Shopee'}…</p>`;
      try {
        let out;
        if (viaExt) {
          const type = EXT_SEARCH[tab].type;
          const res = await extMessage(append && searchState.next ? {type, store: tab, url: searchState.next} : {type, store: tab, q: searchState.keyword});
          if (!res) throw new Error('A extensão não respondeu. Confira se ela está ativa no Chrome.');
          if (!res.ok) throw new Error(res.error || `Não consegui buscar no ${storeName}.`);
          if (localLink) res.items.forEach(p => {
            const conv = AF.convert(p.original_url, tab, storeAccount);
            if (conv.ok) p.affiliate_url = conv.url;
          });
          const seen = new Set(append ? searchState.items.map(p => p.external_id) : []);
          out = {items: res.items.filter(p => !seen.has(p.external_id) && seen.add(p.external_id)), hasNextPage: !!res.next};
          searchState.next = res.next;
        } else {
          out = await server(`/${tab}/search`, {
            body: {store_id: state.storeId, keyword: searchState.keyword, sort: searchState.sort, page: searchState.page}
          });
        }
        searchState.items = append ? searchState.items.concat(out.items) : out.items;
        searchState.hasNext = out.hasNextPage;
        drawGrid();
      } catch (error) {
        if (!append) grid.innerHTML = `<div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${esc(error.message)}</div></div>`;
        else toast(error.message, 'error');
      }
      btn.disabled = false;
    };

    $('search-form').addEventListener('submit', event => {
      event.preventDefault();
      searchState.keyword = $('search-q').value.trim();
      searchState.sort = $('search-sort').value;
      searchState.page = 1;
      if (searchState.keyword) runSearch(false);
    });

    $('load-more').addEventListener('click', () => {
      searchState.page += 1;
      runSearch(true);
    });

    const campaignSelect = $('queue-campaign');
    if (campaignSelect) {
      campaignSelect.addEventListener('change', async () => {
        campaignId = campaignSelect.value;
        try {
          sessionStorage.setItem('ofertiva_campaign', campaignId);
        } catch {
          // ignora
        }
        await loadQueue();
        drawGrid();
      });
    }

    grid.addEventListener('change', async event => {
      const box = event.target.closest('[data-sel]');
      if (!box) return;
      const p = searchState.items[Number(box.dataset.sel)];
      box.disabled = true;
      try {
        if (box.checked) {
          await addToQueue(p);
          toast('Adicionado à fila da campanha.');
        } else {
          await removeFromQueue(p);
          toast('Removido da fila.');
        }
      } catch (error) {
        box.checked = !box.checked;
        toast(error.message || 'Erro ao atualizar a fila.', 'error');
      }
      const card = box.closest('.pcard');
      card.outerHTML = cardHtml(p, Number(box.dataset.sel));
      updateBar();
    });

    grid.addEventListener('click', async event => {
      const c = event.target.closest('[data-copy]');
      if (c) {
        const p = searchState.items[Number(c.dataset.copy)];
        try {
          await ensureLinks([p]);
        } catch (error) {
          toast(error.message, 'error');
          return;
        }
        copy(p.affiliate_url || p.original_url);
        return;
      }
      const s = event.target.closest('[data-send]');
      if (s) {
        const template = await defaultTemplate();
        if (!template) {
          toast('Crie um modelo de mensagem primeiro.', 'error');
          return;
        }
        const p = searchState.items[Number(s.dataset.send)];
        try {
          await ensureLinks([p]);
          if (!p.affiliate_url) throw new Error('Sem link de afiliado para este produto.');
          const productId = await ensureProduct(p);
          openSendModal([{product: {...p, id: productId}, text: AF.renderTemplate(template.body, p)}]);
        } catch (error) {
          toast(error.message, 'error');
        }
      }
    });

    const allBox = $('sel-all');
    if (allBox) {
      allBox.addEventListener('change', async () => {
        allBox.disabled = true;
        let changed = 0;
        try {
          if (allBox.checked) await ensureLinks(searchState.items.filter(p => !queued.has(p.external_id)).slice(0, 30));
          for (const p of searchState.items) {
            if (allBox.checked && viaExt && !queued.has(p.external_id) && !p.affiliate_url) continue; // sem link: fica de fora
            if (allBox.checked && !queued.has(p.external_id)) {
              await addToQueue(p);
              changed += 1;
            } else if (!allBox.checked && queued.has(p.external_id)) {
              await removeFromQueue(p);
              changed += 1;
            }
          }
          toast(allBox.checked ? `${changed} produto(s) adicionados à fila.` : `${changed} produto(s) removidos da fila.`);
        } catch (error) {
          toast(error.message, 'error');
        }
        drawGrid();
      });
    }

    try {
      await loadQueue();
    } catch (error) {
      toast('Não consegui ler a fila: ' + error.message, 'error');
    }
    drawGrid();

    // Os produtos já aparecem ao abrir a tela
    if (!searchState.items.length) {
      searchState.keyword = searchState.keyword || 'ofertas';
      searchState.page = 1;
      runSearch(false);
    }
  }

  // ───────────────────────── Campanhas automáticas ─────────────────────────
  const DAY_LABELS = [['1', 'Seg'], ['2', 'Ter'], ['3', 'Qua'], ['4', 'Qui'], ['5', 'Sex'], ['6', 'Sáb'], ['0', 'Dom']];

  async function renderCampaigns(selectedId) {
    if (api.demo) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i><div>Campanhas precisam do Supabase configurado.</div></div>`;
      return;
    }
    const [campaigns, templates, groups] = await Promise.all([
      api.list('campaigns', {store_id: state.storeId}, 'created_at', true),
      api.list('message_templates', {store_id: state.storeId}, 'created_at', true),
      api.list('destinations', {store_id: state.storeId}, 'name', true)
    ]);

    let current = null;
    if (selectedId !== '__new') {
      let saved = null;
      try {
        saved = sessionStorage.getItem('ofertiva_campaign');
      } catch {
        saved = null;
      }
      current = campaigns.find(c => c.id === (selectedId || saved)) || campaigns[0] || null;
    }
    if (current) {
      try {
        sessionStorage.setItem('ofertiva_campaign', current.id);
      } catch {
        // ignora
      }
    }

    let chosen = new Set();
    let queue = [];
    let sentCount = 0;
    if (current) {
      const [links, q, sent] = await Promise.all([
        api.list('campaign_destinations', {campaign_id: current.id}, 'campaign_id', true),
        db.from('campaign_queue').select('id, status, error, position, products (title, image_url, price), coupons (code, discount, marketplace)')
          .eq('campaign_id', current.id).in('status', ['pending', 'sending', 'failed']).order('position', {ascending: true}).limit(QUEUE_LIMIT),
        api.count('campaign_queue', {campaign_id: current.id, status: 'sent'})
      ]);
      if (q.error) throw q.error;
      chosen = new Set(links.map(l => l.destination_id));
      queue = q.data;
      sentCount = sent;
    } else {
      chosen = new Set(groups.filter(g => g.active).map(g => g.id));
    }

    const c = current || {name: '', template_id: null, template_ids: [], days: [1, 2, 3, 4, 5, 6, 0], window_start: '08:00:00', window_end: '22:00:00', interval_minutes: 15, active: true, loop_queue: true};
    const chosenTpl = new Set((c.template_ids && c.template_ids.length) ? c.template_ids : c.template_id ? [c.template_id] : []);
    const pending = queue.filter(i => i.status === 'pending' || i.status === 'sending');
    const failed = queue.filter(i => i.status === 'failed');

    view.innerHTML = `
      <section class="panel campaign-switch">
        <div class="field" style="flex:1 1 240px">
          <label for="camp-pick">Campanha</label>
          <select class="select" id="camp-pick">
            ${campaigns.map(x => `<option value="${esc(x.id)}"${current && x.id === current.id ? ' selected' : ''}>${esc(x.name)}${x.active ? '' : ' (pausada)'}</option>`).join('')}
            <option value="__new"${current ? '' : ' selected'}>+ Nova campanha</option>
          </select>
        </div>
        ${current ? `<span class="tag ${current.active ? 'tag-ok' : 'tag-off'}">${current.active ? '● Rodando' : 'Pausada'}</span>` : ''}
      </section>

      <div class="two-col">
        <section class="panel">
          <h2>${current ? 'Configuração' : 'Nova campanha'}</h2>
          <p>A cada intervalo, dentro da janela de horário, o próximo produto da fila é publicado em todos os grupos marcados.</p>
          <form id="camp-form" class="form-grid" novalidate>
            <div class="field full"><label for="cf-name">Nome</label>
              <input class="input" id="cf-name" maxlength="80" required placeholder="Ex.: Ofertas do dia" value="${esc(c.name)}"></div>
            <fieldset class="field full">
              <legend>Modelos de mensagem</legend>
              <p class="help" style="margin:0 0 .5rem">Marque vários: cada oferta sai com um deles, sorteado, sem repetir o da oferta anterior. Sem nenhum marcado, usa o modelo padrão da loja.
                <a href="#/modelos" style="color:var(--brand)">Modelos prontos →</a></p>
              ${templates.length ? `<div class="day-chips">${templates.map(t => `<label class="chip"><input type="checkbox" name="tpl" value="${esc(t.id)}"${chosenTpl.has(t.id) ? ' checked' : ''}><span>${esc(t.name)}</span></label>`).join('')}</div>`
                : '<p class="help">Você ainda não tem modelos.</p>'}
            </fieldset>
            <fieldset class="field full days">
              <legend>Dias</legend>
              <div class="day-chips">${DAY_LABELS.map(([v, l]) => `<label class="chip"><input type="checkbox" name="day" value="${v}"${c.days.includes(Number(v)) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
            </fieldset>
            <div class="field"><label for="cf-start">Começa às</label>
              <input class="input" id="cf-start" type="time" value="${esc(String(c.window_start).slice(0, 5))}" required></div>
            <div class="field"><label for="cf-end">Termina às</label>
              <input class="input" id="cf-end" type="time" value="${esc(String(c.window_end).slice(0, 5))}" required></div>
            <div class="field"><label for="cf-int">Intervalo entre ofertas (minutos)</label>
              <input class="input" id="cf-int" type="number" min="2" max="1440" value="${esc(c.interval_minutes)}" required></div>
            <div class="field"><label class="switch"><input type="checkbox" id="cf-active"${c.active ? ' checked' : ''}> <span>Campanha ativa</span></label></div>
            <div class="field full"><label class="switch" style="margin-top:0"><input type="checkbox" id="cf-loop"${c.loop_queue !== false ? ' checked' : ''}> <span>Repetir a lista quando acabar</span></label>
              <p class="help" style="margin:.3rem 0 0">Depois da última oferta, a fila volta para o início e publica tudo de novo, sem parar. Produtos novos passam na frente.
                Desligado, cada oferta sai uma vez só.</p></div>

            <fieldset class="field full">
              <legend>Grupos e canais que recebem (${groups.length ? `<span id="cf-gcount">${chosen.size}</span> de ${groups.length}` : 'nenhum'})</legend>
              ${groups.length ? `
                <input class="input" id="cf-gfilter" type="search" placeholder="Filtrar grupos e canais…" style="margin-bottom:.5rem">
                <div class="send-groups" id="cf-groups">
                  ${groups.map(g => `<label data-name="${esc(g.name.toLowerCase())}"><input type="checkbox" name="g" value="${esc(g.id)}"${chosen.has(g.id) ? ' checked' : ''}> ${destName(g)}</label>`).join('')}
                </div>` : '<p class="help">Conecte o <a href="#/whatsapp" style="color:var(--brand)">WhatsApp</a> ou o <a href="#/telegram" style="color:var(--brand)">Telegram</a> para escolher onde publicar.</p>'}
            </fieldset>

            <div class="form-actions full">
              <button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> ${current ? 'Salvar' : 'Criar campanha'}</button>
              ${current ? '<button class="btn btn-danger" type="button" id="cf-del"><i class="fas fa-trash" aria-hidden="true"></i> Excluir</button>' : ''}
            </div>
          </form>
        </section>

        <section class="panel">
          <h2>Fila (${pending.length} / ${QUEUE_LIMIT})</h2>
          ${current ? `
            ${current.loop_queue !== false ? `<p class="loop-pill"><i class="fas fa-rotate" aria-hidden="true"></i> Repetindo a lista: quando acabar, recomeça do início.</p>` : ''}
            <p>${sentCount} já ${current.loop_queue !== false ? 'saíram nesta rodada' : `enviada${sentCount === 1 ? '' : 's'}`}${current.last_sent_at ? ` · último envio ${esc(new Date(current.last_sent_at).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}))}` : ''}.
              <a href="#/buscar" style="color:var(--brand)">Adicionar produtos →</a></p>
            ${failed.length ? `<div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${failed.length} envio(s) falharam. ${esc(failed[0].error || '')}
              <button class="btn btn-outline btn-sm" type="button" id="q-retry" style="margin-left:.4rem">Tentar de novo</button></div></div>` : ''}
            ${pending.length ? `<ol class="queue-list">${pending.map((i, n) => `
              <li>
                <span class="q-pos">${n + 1}</span>
                ${i.products && i.products.image_url ? `<img src="${esc(i.products.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="thumb"><i class="fas ${i.coupons ? 'fa-ticket' : 'fa-image'}" aria-hidden="true"></i></span>`}
                <span class="q-title">${esc(i.coupons ? `Cupom ${AF.siteLabel(i.coupons.marketplace)}: ${i.coupons.code}` : i.products ? i.products.title : 'Produto')}<small>${i.coupons ? esc(i.coupons.discount || '') : i.products && i.products.price ? esc(AF.brl(i.products.price)) : ''}${i.status === 'sending' ? ' · enviando…' : ''}</small></span>
                <button class="icon-btn danger" type="button" data-qdel="${esc(i.id)}" aria-label="Tirar da fila"><i class="fas fa-xmark" aria-hidden="true"></i></button>
              </li>`).join('')}</ol>`
              : current.loop_queue !== false && sentCount
                ? `<div class="empty"><i class="fas fa-rotate" aria-hidden="true"></i>Todas as ofertas já saíram nesta rodada. No próximo envio, a lista recomeça do início.</div>`
                : `<div class="empty"><i class="fas fa-inbox" aria-hidden="true"></i>A fila está vazia.<div class="form-actions" style="justify-content:center"><a class="btn" href="#/buscar">Buscar produtos</a></div></div>`}`
            : '<div class="empty"><i class="fas fa-bolt" aria-hidden="true"></i>Crie a campanha para começar a montar a fila.</div>'}
        </section>
      </div>`;

    $('camp-pick').addEventListener('change', event => renderCampaigns(event.target.value));

    const gfilter = $('cf-gfilter');
    if (gfilter) {
      gfilter.addEventListener('input', () => {
        const q = gfilter.value.trim().toLowerCase();
        $('cf-groups').querySelectorAll('label').forEach(l => { l.hidden = Boolean(q) && !l.dataset.name.includes(q); });
      });
      $('cf-groups').addEventListener('change', () => {
        $('cf-gcount').textContent = String($('cf-groups').querySelectorAll('input:checked').length);
      });
    }

    $('camp-form').addEventListener('submit', async event => {
      event.preventDefault();
      const name = $('cf-name').value.trim();
      const days = [...view.querySelectorAll('input[name=day]:checked')].map(i => Number(i.value));
      const interval = parseInt($('cf-int').value, 10);
      const groupIds = [...view.querySelectorAll('#cf-groups input[name=g]:checked')].map(i => i.value);
      const tplIds = [...view.querySelectorAll('input[name=tpl]:checked')].map(i => i.value).slice(0, 20);
      if (!name) return toast('Dê um nome para a campanha.', 'error');
      if (!days.length) return toast('Escolha pelo menos um dia.', 'error');
      if (!(interval >= 2 && interval <= 1440)) return toast('O intervalo precisa ficar entre 2 e 1440 minutos.', 'error');
      if (!groupIds.length) return toast('Marque pelo menos um grupo.', 'error');

      const row = {
        name,
        template_ids: tplIds,
        template_id: tplIds[0] || null,
        days,
        window_start: $('cf-start').value,
        window_end: $('cf-end').value,
        interval_minutes: interval,
        active: $('cf-active').checked,
        loop_queue: $('cf-loop').checked
      };
      try {
        const saved = current
          ? await api.update('campaigns', current.id, row)
          : await api.insert('campaigns', {...row, store_id: state.storeId});
        // Grupos: substitui a seleção inteira
        const {error: delError} = await db.from('campaign_destinations').delete().eq('campaign_id', saved.id);
        if (delError) throw delError;
        const {error: insError} = await db.from('campaign_destinations')
          .insert(groupIds.map(id => ({campaign_id: saved.id, destination_id: id, user_id: state.user.id})));
        if (insError) throw insError;
        toast(current ? 'Campanha salva!' : 'Campanha criada! Agora adicione produtos à fila.');
        renderCampaigns(saved.id);
      } catch (error) {
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });

    const del = $('cf-del');
    if (del) {
      del.addEventListener('click', async () => {
        if (!confirm(`Excluir a campanha "${current.name}"? A fila dela também será apagada.`)) return;
        await api.remove('campaigns', current.id);
        try {
          sessionStorage.removeItem('ofertiva_campaign');
        } catch {
          // ignora
        }
        toast('Campanha excluída.');
        renderCampaigns();
      });
    }

    const retry = $('q-retry');
    if (retry) {
      retry.addEventListener('click', async () => {
        const {error} = await db.from('campaign_queue').update({status: 'pending', error: null})
          .eq('campaign_id', current.id).eq('status', 'failed');
        if (error) return toast(error.message, 'error');
        toast('Itens com falha voltaram para a fila.');
        renderCampaigns(current.id);
      });
    }

    const list = view.querySelector('.queue-list');
    if (list) {
      list.addEventListener('click', async event => {
        const b = event.target.closest('[data-qdel]');
        if (!b) return;
        await api.remove('campaign_queue', b.dataset.qdel);
        b.closest('li').remove();
        toast('Removido da fila.');
      });
    }
  }

  // ───────────────────────── Bot por nicho ─────────────────────────
  const BOT_SORTS = [['vendidos', 'Mais vendidos'], ['comissao', 'Maior comissão'], ['relevancia', 'Relevância'], ['menor_preco', 'Menor preço'], ['maior_preco', 'Maior preço']];
  const BOT_EVERY = [[1, 'A cada 1 hora'], [2, 'A cada 2 horas'], [3, 'A cada 3 horas'], [6, 'A cada 6 horas'], [12, 'A cada 12 horas'], [24, 'Uma vez por dia']];

  async function renderBots(selectedId) {
    if (api.demo || !SERVER_URL) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i><div>O bot precisa do Supabase e do servidor configurados.</div></div>`;
      return;
    }
    const [bots, campaigns] = await Promise.all([
      api.list('niche_bots', {store_id: state.storeId}, 'created_at', true),
      api.list('campaigns', {store_id: state.storeId}, 'created_at', true)
    ]);
    const current = selectedId === '__new' ? null : bots.find(b => b.id === selectedId) || bots[0] || null;
    const b = current || {
      name: '', keywords: [], sort: 'vendidos', min_commission: 5, min_discount: 10, min_price: null, max_price: null,
      min_sales: 50, per_run: 10, every_hours: 6, active: true, campaign_id: campaigns.length ? campaigns[0].id : null
    };
    const num = v => (v == null ? '' : esc(String(v).replace('.', ',')));

    view.innerHTML = `
      <p class="view-intro">O bot busca ofertas na <strong>Shopee</strong> com as suas palavras-chave, aplica os filtros e coloca na fila da campanha
        só produtos que ainda não passaram por ela. Ele roda sozinho no intervalo escolhido.</p>

      <section class="panel campaign-switch">
        <div class="field" style="flex:1 1 240px">
          <label for="bot-pick">Bot</label>
          <select class="select" id="bot-pick">
            ${bots.map(x => `<option value="${esc(x.id)}"${current && x.id === current.id ? ' selected' : ''}>${esc(x.name)}${x.active ? '' : ' (pausado)'}</option>`).join('')}
            <option value="__new"${current ? '' : ' selected'}>+ Novo bot</option>
          </select>
        </div>
        ${current ? `<span class="tag ${current.active ? 'tag-ok' : 'tag-off'}">${current.active ? '● Ativo' : 'Pausado'}</span>` : ''}
      </section>

      ${!campaigns.length ? `<div class="notice"><i class="fas fa-bolt" aria-hidden="true"></i>
        <div>Crie uma <a href="#/campanhas" style="color:var(--brand)">campanha</a> primeiro: o bot abastece a fila dela.</div></div>` : ''}

      <div class="two-col">
        <section class="panel">
          <h2>${current ? 'Configuração' : 'Novo bot'}</h2>
          ${current && current.last_run_at ? `<p>Última rodada: ${esc(new Date(current.last_run_at).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}))} · ${esc(current.last_result || '')}</p>` : '<p>Defina o nicho e os filtros. Use "Testar filtros" para ver o que entraria antes de salvar.</p>'}
          <form id="bot-form" class="form-grid" novalidate>
            <div class="field full"><label for="bf-name">Nome</label>
              <input class="input" id="bf-name" maxlength="80" required placeholder="Ex.: Beleza e maquiagem" value="${esc(b.name)}"></div>
            <div class="field full"><label for="bf-kw">Palavras-chave (separe por vírgula)</label>
              <input class="input" id="bf-kw" maxlength="600" required placeholder="Ex.: batom, base líquida, paleta de sombras" value="${esc((b.keywords || []).join(', '))}">
              <small>O bot alterna entre elas a cada rodada.</small></div>
            <div class="field"><label for="bf-sort">Priorizar</label>
              <select class="select" id="bf-sort">${BOT_SORTS.map(([v, l]) => `<option value="${v}"${v === b.sort ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field"><label for="bf-comm">Comissão mínima (%)</label>
              <input class="input" id="bf-comm" inputmode="decimal" value="${num(b.min_commission)}"></div>
            <div class="field"><label for="bf-disc">Desconto mínimo (%)</label>
              <input class="input" id="bf-disc" inputmode="numeric" value="${num(b.min_discount)}"></div>
            <div class="field"><label for="bf-sales">Vendas mínimas</label>
              <input class="input" id="bf-sales" inputmode="numeric" value="${num(b.min_sales)}"></div>
            <div class="field"><label for="bf-pmin">Preço mínimo (R$)</label>
              <input class="input" id="bf-pmin" inputmode="decimal" placeholder="Opcional" value="${num(b.min_price)}"></div>
            <div class="field"><label for="bf-pmax">Preço máximo (R$)</label>
              <input class="input" id="bf-pmax" inputmode="decimal" placeholder="Opcional" value="${num(b.max_price)}"></div>
            <div class="field full"><label for="bf-camp">Abastecer a fila da campanha</label>
              <select class="select" id="bf-camp">${campaigns.map(c => `<option value="${esc(c.id)}"${c.id === b.campaign_id ? ' selected' : ''}>${esc(c.name)}</option>`).join('') || '<option value="">Nenhuma campanha</option>'}</select></div>
            <div class="field"><label for="bf-per">Produtos por rodada</label>
              <input class="input" id="bf-per" type="number" min="1" max="50" value="${esc(b.per_run)}"></div>
            <div class="field"><label for="bf-every">Frequência</label>
              <select class="select" id="bf-every">${BOT_EVERY.map(([v, l]) => `<option value="${v}"${v === b.every_hours ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="field full"><label class="switch" style="margin-top:0"><input type="checkbox" id="bf-active"${b.active ? ' checked' : ''}> <span>Bot ativo (roda sozinho)</span></label></div>
            <div class="form-actions full">
              <button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> ${current ? 'Salvar' : 'Criar bot'}</button>
              <button class="btn btn-outline" type="button" id="bf-test"><i class="fas fa-flask" aria-hidden="true"></i> Testar filtros</button>
              ${current ? '<button class="btn btn-outline" type="button" id="bf-run"><i class="fas fa-play" aria-hidden="true"></i> Rodar agora</button>' : ''}
              ${current ? '<button class="btn btn-danger" type="button" id="bf-del"><i class="fas fa-trash" aria-hidden="true"></i> Excluir</button>' : ''}
            </div>
          </form>
        </section>

        <section class="panel">
          <h2>Resultado</h2>
          <div id="bot-out"><p>Clique em <strong>Testar filtros</strong> para ver os produtos que o bot escolheria agora.</p></div>
        </section>
      </div>`;

    $('bot-pick').addEventListener('change', e => renderBots(e.target.value));

    const read = () => ({
      name: $('bf-name').value.trim(),
      keywords: $('bf-kw').value.split(',').map(k => k.trim()).filter(Boolean).slice(0, 20),
      sort: $('bf-sort').value,
      min_commission: toNumber($('bf-comm').value) || 0,
      min_discount: Math.round(toNumber($('bf-disc').value) || 0),
      min_sales: Math.round(toNumber($('bf-sales').value) || 0),
      min_price: toNumber($('bf-pmin').value),
      max_price: toNumber($('bf-pmax').value),
      campaign_id: $('bf-camp').value || null,
      per_run: Math.min(50, Math.max(1, parseInt($('bf-per').value, 10) || 10)),
      every_hours: parseInt($('bf-every').value, 10),
      active: $('bf-active').checked
    });

    const showItems = (out, title) => {
      $('bot-out').innerHTML = `<p><strong>${esc(title)}</strong> ${esc(out.message || '')}</p>
        ${out.items && out.items.length ? `<ol class="queue-list">${out.items.map((p, n) => `
          <li><span class="q-pos">${n + 1}</span>
            ${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="thumb"></span>'}
            <span class="q-title">${esc(p.title)}<small>${esc(AF.brl(p.price))}${p.discount_pct ? ` · -${esc(p.discount_pct)}%` : ''}${p.commission_rate != null ? ` · comissão ${esc(pct(p.commission_rate))}` : ''}${p.keyword ? ` · “${esc(p.keyword)}”` : ''}</small></span>
            <a class="icon-btn" href="${esc(p.affiliate_url || p.original_url)}" target="_blank" rel="noopener noreferrer" aria-label="Abrir"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
          </li>`).join('')}</ol>` : '<div class="empty"><i class="fas fa-filter" aria-hidden="true"></i>Nenhum produto passou nos filtros. Tente afrouxar a comissão, o desconto ou as vendas mínimas.</div>'}`;
    };

    $('bf-test').addEventListener('click', async e => {
      const btn = e.currentTarget;
      const bot = read();
      if (!bot.keywords.length) return toast('Informe as palavras-chave.', 'error');
      btn.disabled = true;
      $('bot-out').innerHTML = '<p><span class="spinner" aria-hidden="true"></span> Buscando na Shopee…</p>';
      try {
        const out = await server('/bots/preview', {body: {...bot, store_id: state.storeId}});
        if (out.ok === false) throw new Error(out.error);
        showItems(out, 'Prévia:');
      } catch (error) {
        $('bot-out').innerHTML = `<div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${esc(error.message)}</div></div>`;
      }
      btn.disabled = false;
    });

    $('bot-form').addEventListener('submit', async event => {
      event.preventDefault();
      const bot = read();
      if (!bot.name) return toast('Dê um nome ao bot.', 'error');
      if (!bot.keywords.length) return toast('Informe pelo menos uma palavra-chave.', 'error');
      if (!bot.campaign_id) return toast('Escolha a campanha que o bot vai abastecer.', 'error');
      if (bot.min_price != null && bot.max_price != null && bot.min_price > bot.max_price) return toast('O preço mínimo está maior que o máximo.', 'error');
      try {
        const saved = current ? await api.update('niche_bots', current.id, bot)
          : await api.insert('niche_bots', {...bot, store_id: state.storeId});
        toast(current ? 'Bot salvo!' : 'Bot criado! Ele roda em até 5 minutos.');
        renderBots(saved.id);
      } catch (error) {
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });

    const run = $('bf-run');
    if (run) {
      run.addEventListener('click', async () => {
        run.disabled = true;
        $('bot-out').innerHTML = '<p><span class="spinner" aria-hidden="true"></span> Rodando o bot…</p>';
        try {
          const out = await server(`/bots/${current.id}/run`);
          if (out.ok === false) throw new Error(out.error);
          showItems(out, 'Rodada concluída:');
          toast(out.message || 'Rodada concluída.');
        } catch (error) {
          $('bot-out').innerHTML = `<div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${esc(error.message)}</div></div>`;
        }
        run.disabled = false;
      });
    }

    const del = $('bf-del');
    if (del) {
      del.addEventListener('click', async () => {
        if (!confirm(`Excluir o bot "${current.name}"? Os produtos que ele já colocou na fila continuam lá.`)) return;
        await api.remove('niche_bots', current.id);
        toast('Bot excluído.');
        renderBots('__new');
      });
    }
  }

  // ───────────────────────── Espelhamento de grupos ─────────────────────────
  async function renderMirrors(selectedId) {
    if (api.demo) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i><div>O espelhamento precisa do Supabase configurado.</div></div>`;
      return;
    }
    const [mirrors, groups, instances] = await Promise.all([
      api.list('mirrors', {store_id: state.storeId}, 'created_at', true),
      api.list('destinations', {store_id: state.storeId}, 'name', true),
      api.list('whatsapp_instances', {store_id: state.storeId})
    ]);
    const instance = instances[0] || null;
    const waGroups = groups.filter(g => g.channel === 'whatsapp'); // a origem é sempre um grupo do WhatsApp

    if (!instance || !waGroups.length) {
      view.innerHTML = `<div class="soon"><img class="soon-logo" src="${BRANDS}whatsapp.webp" alt="" width="48" height="48"><h2>Conecte o WhatsApp primeiro</h2>
        <p>O espelhamento usa o seu número conectado: ele precisa estar no grupo de origem e nos grupos de destino.</p>
        <div class="form-actions" style="justify-content:center"><a class="btn" href="#/whatsapp">Ir para WhatsApp e grupos</a></div></div>`;
      return;
    }

    const current = selectedId === '__new' ? null : mirrors.find(m => m.id === selectedId) || mirrors[0] || null;
    const m = current || {name: '', source_jid: '', marketplaces: ['amazon', 'magalu', 'shopee'], destination_ids: groups.filter(g => g.active).map(g => g.id), active: true};
    const chosen = new Set(m.destination_ids || []);
    let logRows = [];
    if (current) {
      const {data, error} = await db.from('mirror_log').select('status, reason, preview, created_at')
        .eq('mirror_id', current.id).order('created_at', {ascending: false}).limit(30);
      if (error) throw error;
      logRows = data;
    }
    const STATUS = {forwarded: ['tag-ok', 'Repassada'], skipped: ['tag-off', 'Ignorada'], failed: ['tag-soon', 'Falhou']};

    view.innerHTML = `
      <p class="view-intro">Escolha um grupo de ofertas de <strong>origem</strong> (o seu número precisa estar nele). Cada oferta postada lá é repassada para os seus grupos
        com os links da Amazon, Magalu, Shopee, AliExpress, KaBuM! e Terabyte <strong>trocados pelos seus links de afiliado</strong>. Ofertas com links que não dá para converter
        (ex.: Mercado Livre) não são repassadas, e convites de grupo são removidos.</p>

      <section class="panel campaign-switch">
        <div class="field" style="flex:1 1 240px">
          <label for="mr-pick">Espelhamento</label>
          <select class="select" id="mr-pick">
            ${mirrors.map(x => `<option value="${esc(x.id)}"${current && x.id === current.id ? ' selected' : ''}>${esc(x.name)}${x.active ? '' : ' (pausado)'}</option>`).join('')}
            <option value="__new"${current ? '' : ' selected'}>+ Novo espelhamento</option>
          </select>
        </div>
        ${current ? `<span class="tag ${current.active ? 'tag-ok' : 'tag-off'}">${current.active ? '● Ativo' : 'Pausado'}</span>
          <span class="stat-chip"><strong>${esc(current.forwarded_count)}</strong><small>repassadas</small></span>` : ''}
      </section>

      <div class="two-col">
        <section class="panel">
          <h2>${current ? 'Configuração' : 'Novo espelhamento'}</h2>
          <form id="mr-form" class="form-grid" novalidate>
            <div class="field full"><label for="mr-name">Nome</label>
              <input class="input" id="mr-name" maxlength="80" required placeholder="Ex.: Ofertas do grupo X" value="${esc(m.name)}"></div>
            <div class="field full"><label for="mr-src">Grupo de origem (de onde vêm as ofertas)</label>
              <select class="select" id="mr-src">
                <option value="">Escolha o grupo…</option>
                ${waGroups.map(g => `<option value="${esc(g.external_id)}" data-name="${esc(g.name)}"${g.external_id === m.source_jid ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}
              </select></div>
            <fieldset class="field full">
              <legend>Lojas aceitas</legend>
              <div class="day-chips">${[['amazon', 'Amazon'], ['magalu', 'Magalu'], ['shopee', 'Shopee'], ['aliexpress', 'AliExpress'], ['kabum', 'KaBuM!'], ['terabyte', 'Terabyte']].map(([v, l]) =>
                `<label class="chip"><input type="checkbox" name="mk" value="${v}"${m.marketplaces.includes(v) ? ' checked' : ''}><span>${mkIcon(v)}${l}</span></label>`).join('')}</div>
            </fieldset>
            <fieldset class="field full">
              <legend>Grupos e canais de destino (<span id="mr-gcount">${chosen.size}</span> de ${groups.length})</legend>
              <input class="input" id="mr-gfilter" type="search" placeholder="Filtrar grupos e canais…" style="margin-bottom:.5rem">
              <div class="send-groups" id="mr-groups">
                ${groups.map(g => `<label data-name="${esc(g.name.toLowerCase())}"><input type="checkbox" name="g" value="${esc(g.id)}" data-jid="${esc(g.external_id)}"${chosen.has(g.id) ? ' checked' : ''}> ${destName(g)}</label>`).join('')}
              </div>
            </fieldset>
            <div class="field full"><label class="switch" style="margin-top:0"><input type="checkbox" id="mr-active"${m.active ? ' checked' : ''}> <span>Espelhamento ativo</span></label></div>
            <div class="form-actions full">
              <button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> ${current ? 'Salvar' : 'Criar espelhamento'}</button>
              ${current ? '<button class="btn btn-danger" type="button" id="mr-del"><i class="fas fa-trash" aria-hidden="true"></i> Excluir</button>' : ''}
            </div>
          </form>
        </section>

        <section class="panel">
          <h2>Últimas mensagens</h2>
          ${current ? (logRows.length ? `<ol class="queue-list">${logRows.map(r => `
            <li style="grid-template-columns:auto 1fr">
              <span class="tag ${STATUS[r.status][0]}">${STATUS[r.status][1]}</span>
              <span class="q-title" title="${esc(r.preview || '')}">${esc((r.preview || '').split('\n')[0] || '(sem texto)')}
                <small>${esc(new Date(r.created_at).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}))}${r.reason ? ' · ' + esc(r.reason) : ''}</small></span>
            </li>`).join('')}</ol>`
            : '<div class="empty"><i class="fas fa-satellite-dish" aria-hidden="true"></i>Aguardando ofertas no grupo de origem. As novas mensagens aparecem aqui.</div>')
            : '<div class="empty"><i class="fas fa-clone" aria-hidden="true"></i>Crie o espelhamento para começar.</div>'}
          ${current ? '<div class="form-actions"><button class="btn btn-outline btn-sm" type="button" id="mr-refresh"><i class="fas fa-rotate" aria-hidden="true"></i> Atualizar</button></div>' : ''}
        </section>
      </div>`;

    $('mr-pick').addEventListener('change', e => renderMirrors(e.target.value));
    const refresh = $('mr-refresh');
    if (refresh) refresh.addEventListener('click', () => renderMirrors(current.id));

    $('mr-gfilter').addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase();
      $('mr-groups').querySelectorAll('label').forEach(l => { l.hidden = Boolean(q) && !l.dataset.name.includes(q); });
    });
    $('mr-groups').addEventListener('change', () => {
      $('mr-gcount').textContent = String($('mr-groups').querySelectorAll('input:checked').length);
    });

    $('mr-form').addEventListener('submit', async event => {
      event.preventDefault();
      const src = $('mr-src');
      const sourceJid = src.value;
      const marketplaces = [...view.querySelectorAll('input[name=mk]:checked')].map(i => i.value);
      const destinationIds = [...view.querySelectorAll('#mr-groups input:checked')]
        .filter(i => i.dataset.jid !== sourceJid).map(i => i.value);
      const name = $('mr-name').value.trim();
      if (!name) return toast('Dê um nome ao espelhamento.', 'error');
      if (!sourceJid) return toast('Escolha o grupo de origem.', 'error');
      if (!marketplaces.length) return toast('Marque pelo menos uma loja.', 'error');
      if (!destinationIds.length) return toast('Marque pelo menos um grupo de destino (diferente da origem).', 'error');
      const row = {
        name,
        instance_id: instance.id,
        source_jid: sourceJid,
        source_name: src.selectedOptions[0].dataset.name || null,
        marketplaces,
        destination_ids: destinationIds,
        active: $('mr-active').checked
      };
      try {
        const saved = current ? await api.update('mirrors', current.id, row)
          : await api.insert('mirrors', {...row, store_id: state.storeId});
        toast(current ? 'Espelhamento salvo! Vale em até 1 minuto.' : 'Espelhamento criado! Começa em até 1 minuto.');
        renderMirrors(saved.id);
      } catch (error) {
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });

    const del = $('mr-del');
    if (del) {
      del.addEventListener('click', async () => {
        if (!confirm(`Excluir o espelhamento "${current.name}"?`)) return;
        await api.remove('mirrors', current.id);
        toast('Espelhamento excluído.');
        renderMirrors('__new');
      });
    }
  }

  // ───────────────────────── Extensão do Chrome ─────────────────────────
  const EXT_ID = (window.OFERTIVA_CONFIG || {}).extensionId;

  // Conversa com a extensão instalada (só funciona no Chrome e nas origens liberadas no manifest)
  function extMessage(message) {
    return new Promise(resolve => {
      if (!EXT_ID || !window.chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve(null);
        return;
      }
      try {
        chrome.runtime.sendMessage(EXT_ID, message, response => {
          resolve(chrome.runtime.lastError ? null : response);
        });
      } catch {
        resolve(null);
      }
    });
  }

  // ───────────────────────── Relatórios ─────────────────────────
  const fmtInt = n => Number(n || 0).toLocaleString('pt-BR');
  const SOURCE_LABEL = {campanha: 'Campanhas', espelho: 'Espelhamento', manual: 'Envio manual'};
  let reportDays = 30;

  // Gráfico de colunas de uma série (SVG desenhado na largura real do painel): barras finas com topo
  // arredondado, grade discreta, dica ao passar o mouse/tocar e tabela com os mesmos números
  const charts = new Map(); // id → {rows, label, height}

  function columnChart({id, rows, label, height = 180}) {
    charts.set(id, {rows, label, height});
    return `
      <div class="chart" id="${id}" style="height:${height}px"><div class="chart-tip" role="status" hidden></div></div>
      <details class="chart-table"><summary>Ver tabela</summary>
        <table><thead><tr><th>${esc(rows.tableHead || 'Período')}</th><th>${esc(label)}</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.label)}</td><td>${esc(r.tip || fmtInt(r.value))}</td></tr>`).join('')}</tbody></table>
      </details>`;
  }

  function niceStep(max) {
    if (max <= 4) return 1;
    const raw = max / 4;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / pow;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * pow;
  }

  function drawChart(id) {
    const box = $(id);
    const spec = charts.get(id);
    if (!box || !spec) return;
    const {rows, label, height: H} = spec;
    const W = Math.max(260, box.clientWidth);
    const pad = {top: 10, right: 4, bottom: 22, left: 30};
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;
    const max = Math.max(0, ...rows.map(r => r.value));
    const step = niceStep(max);
    const top = Math.max(step, Math.ceil(max / step) * step);
    const ticks = [];
    for (let v = 0; v <= top; v += step) ticks.push(v);
    const band = innerW / rows.length;
    const barW = Math.min(24, Math.max(2, band - 2)); // 2px de ar entre colunas vizinhas
    const y = v => pad.top + innerH - (v / top) * innerH;
    const base = pad.top + innerH;
    const every = Math.max(1, Math.ceil(rows.length / Math.floor(innerW / 44))); // rótulos do eixo sem encavalar
    const bars = rows.map((r, i) => {
      const x = pad.left + i * band + (band - barW) / 2;
      const h = (r.value / top) * innerH;
      const rad = Math.min(4, h, barW / 2);
      const yt = base - h;
      const path = h > 0
        ? `M${x},${base}V${yt + rad}Q${x},${yt} ${x + rad},${yt}H${x + barW - rad}Q${x + barW},${yt} ${x + barW},${yt + rad}V${base}Z` : '';
      return `<g class="col" data-i="${i}">
        <rect class="hit" x="${pad.left + i * band}" y="${pad.top}" width="${band}" height="${innerH}"></rect>
        ${path ? `<path class="bar" d="${path}"></path>` : ''}
        ${i % every === 0 ? `<text class="axis-x" x="${pad.left + i * band + band / 2}" y="${H - 6}">${esc(r.short || r.label)}</text>` : ''}
      </g>`;
    }).join('');
    const old = box.querySelector('svg');
    if (old) old.remove();
    box.insertAdjacentHTML('afterbegin', `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}: gráfico de colunas, os números estão em Ver tabela">
      ${ticks.map(v => `<line class="grid" x1="${pad.left}" x2="${W - pad.right}" y1="${y(v)}" y2="${y(v)}"></line>
        <text class="axis-y" x="${pad.left - 6}" y="${y(v) + 4}">${fmtInt(v)}</text>`).join('')}
      ${bars}
    </svg>`);

    const tip = box.querySelector('.chart-tip');
    const hide = () => {
      tip.hidden = true;
      box.querySelectorAll('.col.on').forEach(x => x.classList.remove('on'));
    };
    box.querySelectorAll('.col').forEach(g => {
      const show = () => {
        const r = rows[Number(g.dataset.i)];
        tip.innerHTML = `<strong>${esc(r.label)}</strong><br>${esc(r.tip || fmtInt(r.value))}`;
        tip.hidden = false;
        const i = Number(g.dataset.i);
        const cx = pad.left + i * band + band / 2;
        tip.style.left = Math.min(Math.max(cx, 80), W - 80) + 'px';
        box.querySelectorAll('.col.on').forEach(x => x.classList.remove('on'));
        g.classList.add('on');
      };
      g.addEventListener('mouseenter', show);
      g.addEventListener('click', show);
    });
    box.onmouseleave = hide;
  }

  // Lista com barra fina proporcional (uma série)
  const rankRows = (items, valueKey, render) => {
    const max = Math.max(1, ...items.map(i => i[valueKey]));
    return items.map(i => `
      <li class="rank-row">
        <div class="rank-main">${render(i)}</div>
        <div class="rank-meter" aria-hidden="true"><span style="width:${(i[valueKey] / max) * 100}%"></span></div>
      </li>`).join('');
  };

  async function renderReports() {
    if (api.demo) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i><div>Os relatórios precisam do Supabase configurado.</div></div>`;
      return;
    }
    const {data: r, error} = await db.rpc('store_report', {p_store: state.storeId, p_days: reportDays});
    if (error) throw error;

    const t = r.totals;
    const perSend = t.sent ? (t.clicks / t.sent) : 0;
    const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit'});
    const sendRows = r.daily.map(d => ({
      label: new Date(d.day + 'T12:00:00').toLocaleDateString('pt-BR', {weekday: 'short', day: '2-digit', month: '2-digit'}),
      short: dayLabel(d.day), value: d.sent,
      tip: `${fmtInt(d.sent)} enviada${d.sent === 1 ? '' : 's'}${d.failed ? ` · ${fmtInt(d.failed)} falha${d.failed === 1 ? '' : 's'}` : ''}`
    }));
    sendRows.tableHead = 'Dia';
    const clickRows = r.daily.map(d => ({
      label: new Date(d.day + 'T12:00:00').toLocaleDateString('pt-BR', {weekday: 'short', day: '2-digit', month: '2-digit'}),
      short: dayLabel(d.day), value: d.clicks, tip: `${fmtInt(d.clicks)} clique${d.clicks === 1 ? '' : 's'}`
    }));
    clickRows.tableHead = 'Dia';
    const hourBy = t.clicks > 0 ? 'clicks' : 'sent';
    const hourRows = r.hours.map(h => ({
      label: `${String(h.hour).padStart(2, '0')}h às ${String(h.hour).padStart(2, '0')}h59`, short: `${h.hour}h`, value: h[hourBy],
      tip: hourBy === 'clicks' ? `${fmtInt(h.clicks)} clique${h.clicks === 1 ? '' : 's'} · ${fmtInt(h.sent)} enviada${h.sent === 1 ? '' : 's'}`
        : `${fmtInt(h.sent)} enviada${h.sent === 1 ? '' : 's'}`
    }));
    hourRows.tableHead = 'Horário';

    const mkLabel = k => (AF.MARKETPLACES[k] && AF.MARKETPLACES[k].label) || k;
    const empty = !t.sent && !t.failed && !t.clicks;

    view.innerHTML = `
      <section class="panel report-head">
        <div class="seg" role="group" aria-label="Período">
          ${[7, 30, 90].map(d => `<button type="button" class="seg-btn" data-days="${d}" aria-pressed="${d === reportDays}">${d} dias</button>`).join('')}
        </div>
        <label class="switch" style="margin:0"><input type="checkbox" id="rp-track"${r.tracking ? ' checked' : ''}> <span>Contar cliques nos links</span></label>
      </section>
      <p class="help report-note"><i class="fas fa-circle-info" aria-hidden="true"></i>
        ${r.tracking ? 'Os links da Shopee, Magalu e Mercado Livre saem como link curto da Ofertiva (ofertiva-wine.vercel.app/r/…), que conta o clique e leva direto ao seu link de afiliado. '
          : 'A contagem está desligada: as mensagens saem com os links originais e os cliques não aparecem aqui. '}
        Os links da <strong>Amazon</strong> nunca são trocados, porque as regras da Amazon Associados não permitem esconder o link de associado atrás de outro endereço; veja esses cliques no painel da Amazon (Associados → Relatórios).
        As comissões aparecem só no painel de cada loja.</p>

      <div class="stat-grid">
        <div class="stat-tile"><span class="stat-label">Ofertas enviadas</span><strong class="stat-value">${fmtInt(t.sent)}</strong><small>mensagens entregues nos grupos e canais</small></div>
        <div class="stat-tile"><span class="stat-label">Cliques</span><strong class="stat-value">${fmtInt(t.clicks)}</strong><small>${r.tracking ? 'pessoas que abriram os links' : 'contagem desligada'}</small></div>
        <div class="stat-tile"><span class="stat-label">Cliques por envio</span><strong class="stat-value">${perSend.toLocaleString('pt-BR', {maximumFractionDigits: 2})}</strong><small>média de cliques por mensagem</small></div>
        <div class="stat-tile${t.failed ? ' is-bad' : ''}"><span class="stat-label">Falhas</span><strong class="stat-value">${t.failed ? '<i class="fas fa-triangle-exclamation" aria-hidden="true"></i> ' : ''}${fmtInt(t.failed)}</strong><small>${t.failed ? 'veja os motivos no fim da página' : 'nenhum envio falhou'}</small></div>
      </div>

      ${empty ? `<div class="empty"><i class="fas fa-chart-line" aria-hidden="true"></i>Nenhum envio nos últimos ${r.days} dias. Quando suas campanhas publicarem, os números aparecem aqui.</div>` : `
      <div class="two-col">
        <section class="panel"><h2>Ofertas enviadas por dia</h2>${columnChart({id: 'ch-sent', rows: sendRows, label: 'Ofertas enviadas'})}</section>
        <section class="panel"><h2>Cliques por dia</h2>${t.clicks || r.tracking ? columnChart({id: 'ch-clicks', rows: clickRows, label: 'Cliques'})
          : '<p class="help">Ligue "Contar cliques nos links" para medir os cliques.</p>'}</section>
      </div>

      <section class="panel"><h2>${hourBy === 'clicks' ? 'Cliques por horário' : 'Envios por horário'}</h2>
        <p class="help" style="margin-top:0">${hourBy === 'clicks' ? 'Em que horas do dia as pessoas mais abrem suas ofertas (horário de Brasília).' : 'Ainda sem cliques no período: mostrando quando as ofertas saíram (horário de Brasília).'}</p>
        ${columnChart({id: 'ch-hours', rows: hourRows, label: hourBy === 'clicks' ? 'Cliques' : 'Ofertas enviadas', height: 150})}
      </section>

      <div class="two-col">
        <section class="panel"><h2>Ofertas ${t.clicks ? 'mais clicadas' : 'enviadas'}</h2>
          ${r.offers.length ? `<ol class="rank-list">${rankRows(r.offers, t.clicks ? 'clicks' : 'sent', o => `
            ${o.image_url ? `<img class="rank-thumb" src="${esc(o.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="rank-thumb"></span>'}
            <span class="rank-name">${mkIcon(o.marketplace)} ${esc(o.title || 'Oferta')}</span>
            <span class="rank-num"><strong>${fmtInt(o.clicks)}</strong> clique${o.clicks === 1 ? '' : 's'} · ${fmtInt(o.sent)} envio${o.sent === 1 ? '' : 's'}</span>`)}</ol>`
            : '<p class="help">Sem ofertas no período.</p>'}
        </section>
        <section class="panel"><h2>Grupos e canais</h2>
          ${r.destinations.length ? `<ol class="rank-list">${rankRows(r.destinations, t.clicks ? 'clicks' : 'sent', d => `
            <span class="rank-name">${destName(d)}</span>
            <span class="rank-num"><strong>${fmtInt(d.clicks)}</strong> clique${d.clicks === 1 ? '' : 's'} · ${fmtInt(d.sent)} envio${d.sent === 1 ? '' : 's'}${d.failed ? ` · ${fmtInt(d.failed)} falha${d.failed === 1 ? '' : 's'}` : ''}</span>`)}</ol>`
            : '<p class="help">Sem envios no período.</p>'}
        </section>
      </div>

      <div class="two-col">
        <section class="panel"><h2>Por loja</h2>
          ${r.marketplaces.length ? `<ol class="rank-list">${rankRows(r.marketplaces, 'sent', m => `
            <span class="rank-name">${mkIcon(m.marketplace)} ${esc(mkLabel(m.marketplace))}</span>
            <span class="rank-num"><strong>${fmtInt(m.sent)}</strong> envio${m.sent === 1 ? '' : 's'} · ${m.marketplace === 'amazon' ? 'cliques no painel da Amazon' : `${fmtInt(m.clicks)} clique${m.clicks === 1 ? '' : 's'}`}</span>`)}</ol>`
            : '<p class="help">As ofertas do espelhamento não ficam salvas como produto, por isso não entram aqui.</p>'}
        </section>
        <section class="panel"><h2>Por origem</h2>
          <ol class="rank-list">${rankRows(r.sources, 'sent', s => `
            <span class="rank-name">${esc(SOURCE_LABEL[s.source])}</span>
            <span class="rank-num"><strong>${fmtInt(s.sent)}</strong> envio${s.sent === 1 ? '' : 's'} · ${fmtInt(s.clicks)} clique${s.clicks === 1 ? '' : 's'}</span>`)}</ol>
        </section>
      </div>`}

      ${r.failures.length ? `
      <section class="panel"><h2><i class="fas fa-triangle-exclamation" aria-hidden="true" style="color:var(--danger)"></i> Falhas recentes</h2>
        <ul class="fail-list">${r.failures.map(f => `
          <li><span class="fail-when">${esc(new Date(f.created_at).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}))}</span>
            <span class="fail-dest">${f.destination ? destName({name: f.destination, channel: f.channel}) : 'Destino apagado'}</span>
            <span class="fail-why">${esc(f.error || 'Falha no envio')}</span>
            ${f.preview ? `<span class="fail-msg">${esc(f.preview)}</span>` : ''}</li>`).join('')}
        </ul>
      </section>` : ''}`;

    view.querySelectorAll('.seg-btn').forEach(b => b.addEventListener('click', () => {
      reportDays = Number(b.dataset.days);
      renderReports().catch(err => toast(err.message, 'error'));
    }));
    $('rp-track').addEventListener('change', async event => {
      const box = event.currentTarget;
      try {
        await api.update('stores', state.storeId, {track_clicks: box.checked});
        toast(box.checked ? 'Contagem de cliques ligada. Vale para as próximas mensagens.' : 'Contagem desligada. As próximas mensagens saem com os links originais.');
        renderReports();
      } catch (err) {
        box.checked = !box.checked;
        toast('Erro ao salvar: ' + (err.message || ''), 'error');
      }
    });
    if (cleanup) cleanup(); // troca de período: tira o listener da renderização anterior
    const drawAll = () => ['ch-sent', 'ch-clicks', 'ch-hours'].forEach(drawChart);
    drawAll();
    let resizeTimer = null;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(drawAll, 150);
    };
    window.addEventListener('resize', onResize);
    cleanup = () => window.removeEventListener('resize', onResize);
  }

  async function renderExtension() {
    const status = await extMessage({type: 'ping'});
    const installed = Boolean(status && status.ok);
    const pairedHere = installed && status.paired && status.email === state.user.email;

    view.innerHTML = `
      <section class="panel ext-hero">
        <img src="../extension/icons/icon128.png" alt="" width="64" height="64">
        <div>
          <h2>Extensão Ofertiva para Chrome</h2>
          <p>Capture produtos da <strong>Amazon, Magalu, Shopee e Mercado Livre</strong> enquanto navega e mande direto para a fila das suas campanhas.
            Ela também conecta sozinha a sua <strong>tag da Amazon</strong> e a sua <strong>loja do Magalu</strong>.</p>
        </div>
        <span class="tag ${pairedHere ? 'tag-ok' : installed ? 'tag-soon' : 'tag-off'}">${pairedHere ? '● Conectada' : installed ? 'Instalada, falta conectar' : 'Não instalada'}</span>
      </section>

      ${installed ? '' : `
      <section class="panel">
        <h2>1. Instale a extensão</h2>
        <p>Enquanto ela não está na Chrome Web Store, a instalação é feita em modo desenvolvedor (leva 1 minuto):</p>
        <ol class="ext-steps">
          <li><a class="btn btn-sm" href="../assets/ofertiva-extensao.zip" download><i class="fas fa-download" aria-hidden="true"></i> Baixar extensão (.zip)</a></li>
          <li>Descompacte o arquivo numa pasta que você <strong>não vai apagar</strong> (ex.: Documentos\\ofertiva-extensao).</li>
          <li>No Chrome, abra <code>chrome://extensions</code> (copie e cole na barra de endereço).</li>
          <li>Ligue o <strong>Modo do desenvolvedor</strong>, no canto superior direito.</li>
          <li>Clique em <strong>Carregar sem compactação</strong> e escolha a pasta descompactada.</li>
          <li>Fixe a extensão na barra: clique no ícone de quebra-cabeça 🧩 e no alfinete ao lado de <strong>Ofertiva</strong>.</li>
          <li>Volte para esta página e recarregue (F5).</li>
        </ol>
      </section>`}

      <section class="panel">
        <h2>${installed ? '1' : '2'}. Conecte à sua conta</h2>
        <p>${pairedHere ? `A extensão está conectada como <strong>${esc(state.user.email)}</strong>, na loja <strong>${esc((state.stores.find(s => s.id === state.storeId) || {}).name || '')}</strong>.`
          : installed && status.paired ? `A extensão está conectada a outra conta (${esc(status.email || '')}). Conecte de novo para usar esta.`
            : 'A extensão passa a usar a sua conta e a loja selecionada no menu lateral.'}</p>
        <div class="form-actions">
          <button class="btn" type="button" id="ext-pair"${installed ? '' : ' disabled'}><i class="fas fa-link" aria-hidden="true"></i> ${pairedHere ? 'Conectar de novo' : 'Conectar extensão'}</button>
          ${pairedHere ? '<button class="btn btn-outline" type="button" id="ext-unpair">Desconectar</button>' : ''}
        </div>
      </section>

      <section class="panel">
        <h2>Como usar</h2>
        <ul class="check-list">
          <li><i class="fas fa-check" aria-hidden="true"></i> Abra uma busca ou página de produto na Amazon, Magalu, Shopee ou Mercado Livre e clique no ícone da Ofertiva.</li>
          <li><i class="fas fa-check" aria-hidden="true"></i> Marque os produtos, escolha a campanha e clique em <strong>Colocar na fila</strong>.</li>
          <li><i class="fas fa-check" aria-hidden="true"></i> <strong>Amazon:</strong> abra <a href="https://associados.amazon.com.br/home/account/tag/manage" target="_blank" rel="noopener noreferrer" style="color:var(--brand)">IDs de rastreamento</a> e clique na extensão para conectar a tag.</li>
          <li><i class="fas fa-check" aria-hidden="true"></i> <strong>Magalu:</strong> abra a sua loja em magazinevoce.com.br e clique na extensão para conectar.</li>
          <li><i class="fas fa-check" aria-hidden="true"></i> <strong>Mercado Livre:</strong> gere o link na barra de afiliados do ML e cole no produto dentro da extensão.</li>
        </ul>
      </section>`;

    const pair = $('ext-pair');
    pair.addEventListener('click', async () => {
      pair.disabled = true;
      // O servidor emite um token só da extensão (separado da sua sessão no site)
      let issued;
      try {
        issued = await server('/extension/token', {body: {store_id: state.storeId}});
      } catch (error) {
        toast(error.message, 'error');
        pair.disabled = false;
        return;
      }
      const res = await extMessage({
        type: 'pair',
        token: issued.token,
        email: issued.email,
        store_id: state.storeId,
        server_url: SERVER_URL
      });
      if (res && res.ok) {
        toast('Extensão conectada!');
        renderExtension();
      } else {
        toast('Não consegui falar com a extensão. Ela está instalada neste Chrome?', 'error');
        pair.disabled = false;
      }
    });

    const unpair = $('ext-unpair');
    if (unpair) {
      unpair.addEventListener('click', async () => {
        await server('/extension/revoke').catch(() => null);
        await extMessage({type: 'unpair'});
        toast('Extensão desconectada.');
        renderExtension();
      });
    }
  }

  // ───────────────────────── Cupons ─────────────────────────
  function couponText(c) {
    const store = AF.siteLabel(c.marketplace);
    const lines = [
      `🎟️ *CUPOM ${store.toUpperCase()}*`,
      c.title ? `${c.title}` : '',
      '',
      `Código: *${c.code}*`,
      c.discount ? `💸 ${c.discount}` : '',
      c.min_purchase ? `🛒 Compra mínima: ${AF.brl(c.min_purchase)}` : '',
      c.expires_at ? `⏰ Válido até ${new Date(c.expires_at + 'T12:00:00').toLocaleDateString('pt-BR')}` : '',
      c.url ? `\n👉 ${c.url}` : ''
    ];
    return lines.filter((l, i) => l !== '' || i === 2).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  const siteTag = key => `<span class="tag tag-off tag-mk">${mkIcon(key)}${esc(AF.siteLabel(key))}</span>`;
  const fmtWhen = iso => new Date(iso).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'});

  // Cupons captados nas páginas oficiais das lojas, esperando aprovação desta loja
  async function mountAutoCoupons(box, campaigns, onChange) {
    const st = {items: [], sources: [], site: '', selected: new Set(), busy: false, campaignId: ''};
    try {
      st.campaignId = localStorage.getItem('ofertiva_coupon_campaign') || '';
    } catch {
      st.campaignId = '';
    }
    if (!campaigns.some(c => c.id === st.campaignId)) st.campaignId = '';

    if (api.demo || !SERVER_URL) {
      box.innerHTML = `<h2>Captados nas lojas</h2>
        <p>Com o servidor ligado, a Ofertiva lê sozinha as páginas oficiais de cupons da KaBuM!, Pichau e Magalu e traz tudo para você aprovar aqui.</p>`;
      return;
    }
    box.innerHTML = '<h2>Captados nas lojas</h2><p>Carregando cupons…</p>';
    try {
      const out = await server('/coupons/pending?store_id=' + encodeURIComponent(state.storeId), {method: 'GET'});
      st.items = out.items || [];
      st.sources = out.sources || [];
    } catch (error) {
      box.innerHTML = `<h2>Captados nas lojas</h2><div class="notice"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i><div>${esc(error.message)}</div></div>`;
      return;
    }

    const visible = () => st.items.filter(c => !st.site || c.site === st.site);
    const sourcesLine = () => st.sources.map(s => {
      if (s.ok === null) return `${esc(s.label)}: aguardando a primeira leitura`;
      if (!s.ok) return `<span style="color:var(--accent)">${esc(s.label)}: não consegui ler (${esc(s.error || 'erro')})</span>`;
      return `${esc(s.label)}: ${s.count} cupons · ${esc(fmtWhen(s.at))}`;
    }).join(' &nbsp;·&nbsp; ');

    const draw = () => {
      const list = visible();
      const counts = {};
      st.items.forEach(c => { counts[c.site] = (counts[c.site] || 0) + 1; });
      const sel = list.filter(c => st.selected.has(c.id)).length;
      box.innerHTML = `
        <h2>Captados nas lojas ${st.items.length ? `<span class="tag tag-soon">${st.items.length} para aprovar</span>` : ''}</h2>
        <p>A Ofertiva lê as páginas oficiais de cupons da KaBuM!, Pichau e Magalu a cada 3 horas. Aprove os que quer divulgar:
          eles entram em <b>Seus cupons</b> e, se você escolher uma campanha, na fila dela. Cupom que a loja tirar do ar ou que vencer não é publicado.</p>
        ${st.sources.length ? `<p class="help" style="margin:.2rem 0 .8rem">${sourcesLine()}</p>` : ''}
        ${st.items.length ? `
          <div class="select-bar" style="padding:.4rem 0 .9rem">
            <label class="select-all"><input type="checkbox" id="ac-all"${list.length && sel === list.length ? ' checked' : ''}>
              <span>${sel ? `${sel} selecionado${sel === 1 ? '' : 's'}` : 'Selecionar todos'}</span></label>
            <div class="select-actions">
              <select class="select" id="ac-site" aria-label="Filtrar por loja" style="width:auto;max-width:100%">
                <option value="">Todas as lojas (${st.items.length})</option>
                ${Object.keys(counts).map(k => `<option value="${esc(k)}"${st.site === k ? ' selected' : ''}>${esc(AF.siteLabel(k))} (${counts[k]})</option>`).join('')}
              </select>
              <select class="select" id="ac-camp" aria-label="O que fazer ao aprovar" style="width:auto;max-width:100%">
                <option value="">Ao aprovar: só salvar nos meus cupons</option>
                ${campaigns.map(c => `<option value="${esc(c.id)}"${st.campaignId === c.id ? ' selected' : ''}>Ao aprovar: fila de "${esc(c.name)}"${c.active ? '' : ' (pausada)'}</option>`).join('')}
              </select>
              <button class="btn btn-sm" type="button" data-bulk="approve"${sel && !st.busy ? '' : ' disabled'}><i class="fas fa-check" aria-hidden="true"></i> Aprovar</button>
              <button class="btn btn-outline btn-sm" type="button" data-bulk="dismiss"${sel && !st.busy ? '' : ' disabled'}>Ignorar</button>
            </div>
          </div>
          <div class="item-list">${list.slice(0, 300).map(c => `
            <article class="item no-thumb" style="grid-template-columns:auto 1fr auto">
              <input type="checkbox" data-pick="${esc(c.id)}"${st.selected.has(c.id) ? ' checked' : ''} aria-label="Selecionar ${esc(c.code)}">
              <div style="min-width:0">
                <h3>${siteTag(c.site)} <code class="coupon-code">${esc(c.code)}</code></h3>
                <p title="${esc(c.conditions || '')}">${esc([c.discount, c.title].filter(Boolean).join(' ') || 'Sem descrição')}
                  ${c.expires_at ? ` · até ${esc(fmtWhen(c.expires_at))}` : ''}</p>
              </div>
              <div class="actions">
                <button class="btn btn-sm" type="button" data-one="approve" data-id="${esc(c.id)}"${st.busy ? ' disabled' : ''}>Aprovar</button>
                <button class="icon-btn" type="button" data-one="dismiss" data-id="${esc(c.id)}" aria-label="Ignorar ${esc(c.code)}"${st.busy ? ' disabled' : ''}><i class="fas fa-xmark" aria-hidden="true"></i></button>
                ${c.url ? `<a class="icon-btn" href="${esc(c.url)}" target="_blank" rel="noopener" aria-label="Abrir na loja"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i></a>` : ''}
              </div>
            </article>`).join('')}</div>`
          : '<div class="empty"><i class="fas fa-circle-check" aria-hidden="true"></i>Nenhum cupom novo para aprovar.</div>'}`;
    };

    const decide = async (ids, action) => {
      if (!ids.length || st.busy) return;
      st.busy = true;
      draw();
      try {
        const out = await server('/coupons/review', {body: {
          store_id: state.storeId, catalog_ids: ids, action, campaign_id: action === 'approve' ? st.campaignId || null : null
        }});
        const ok = out.results.filter(r => r.ok && r.catalog_id);
        const done = new Set(ok.map(r => r.catalog_id));
        st.items = st.items.filter(c => !done.has(c.id));
        done.forEach(id => st.selected.delete(id));
        const queued = out.results.filter(r => r.queued).length;
        const failed = out.results.filter(r => !r.ok);
        if (action === 'approve') {
          toast(`${ok.length} cupom${ok.length === 1 ? '' : 's'} aprovado${ok.length === 1 ? '' : 's'}${st.campaignId ? ` · ${queued} na fila` : ''}.` +
            (failed.length ? ` ${failed.length} com erro: ${failed[0].error}` : ''), failed.length && !ok.length ? 'error' : undefined);
          if (ok.length) onChange();
        } else {
          toast(`${ok.length} ignorado${ok.length === 1 ? '' : 's'}.`);
        }
      } catch (error) {
        toast(error.message, 'error');
      }
      st.busy = false;
      draw();
    };

    box.addEventListener('change', event => {
      const t = event.target;
      if (t.id === 'ac-site') {
        st.site = t.value;
      } else if (t.id === 'ac-camp') {
        st.campaignId = t.value;
        try {
          localStorage.setItem('ofertiva_coupon_campaign', st.campaignId);
        } catch {
          // sem armazenamento
        }
      } else if (t.id === 'ac-all') {
        visible().forEach(c => (t.checked ? st.selected.add(c.id) : st.selected.delete(c.id)));
      } else if (t.dataset.pick) {
        if (t.checked) st.selected.add(t.dataset.pick);
        else st.selected.delete(t.dataset.pick);
      } else {
        return;
      }
      draw();
    });
    box.addEventListener('click', event => {
      const b = event.target.closest('[data-bulk], [data-one]');
      if (!b) return;
      if (b.dataset.one) decide([b.dataset.id], b.dataset.one);
      else decide(visible().filter(c => st.selected.has(c.id)).map(c => c.id), b.dataset.bulk);
    });
    draw();
  }

  async function renderCoupons(editId) {
    const [coupons, campaigns] = await Promise.all([
      api.list('coupons', {store_id: state.storeId}),
      api.list('campaigns', {store_id: state.storeId}, 'created_at', true)
    ]);
    const editing = coupons.find(c => c.id === editId) || null;
    const today = new Date().toISOString().slice(0, 10);

    view.innerHTML = `${demoNotice()}
      ${editing ? '' : '<section class="panel" id="auto-coupons"></section>'}
      <div class="two-col">
        <section class="panel">
          <h2>${editing ? 'Editar cupom' : 'Novo cupom'}</h2>
          <p>Cadastre os cupons das lojas e envie para os seus grupos com um clique.</p>
          <form id="coupon-form" class="form-grid" novalidate>
            <div class="field"><label for="cp-mkt">Loja</label>
              <select class="select" id="cp-mkt">${Object.entries(AF.COUPON_SITES).map(([k, m]) =>
                `<option value="${k}"${editing && editing.marketplace === k ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>
            <div class="field"><label for="cp-code">Código do cupom</label>
              <input class="input" id="cp-code" maxlength="60" required placeholder="EX.: OFERTA10" value="${esc(editing ? editing.code : '')}" style="text-transform:uppercase"></div>
            <div class="field full"><label for="cp-title">Descrição</label>
              <input class="input" id="cp-title" maxlength="120" placeholder="Ex.: Cupom para toda a loja de eletrônicos" value="${esc(editing ? editing.title || '' : '')}"></div>
            <div class="field"><label for="cp-disc">Desconto</label>
              <input class="input" id="cp-disc" maxlength="60" placeholder="Ex.: 10% OFF ou R$ 20 OFF" value="${esc(editing ? editing.discount || '' : '')}"></div>
            <div class="field"><label for="cp-min">Compra mínima (R$)</label>
              <input class="input" id="cp-min" inputmode="decimal" placeholder="Opcional" value="${editing && editing.min_purchase ? esc(String(editing.min_purchase).replace('.', ',')) : ''}"></div>
            <div class="field"><label for="cp-exp">Válido até</label>
              <input class="input" id="cp-exp" type="date" min="${today}" value="${esc(editing ? editing.expires_at || '' : '')}"></div>
            <div class="field"><label for="cp-url">Link (opcional)</label>
              <input class="input" id="cp-url" type="url" placeholder="https://…" value="${esc(editing ? editing.url || '' : '')}"></div>
            <div class="form-actions full">
              <button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> ${editing ? 'Salvar alterações' : 'Adicionar cupom'}</button>
              ${editing ? '<button class="btn btn-outline" type="button" id="cp-cancel">Cancelar</button>' : ''}
            </div>
          </form>
        </section>
        <section class="panel">
          <h2>Prévia da mensagem</h2>
          <p>Como o cupom aparece no grupo.</p>
          <div class="wa-preview"><div class="wa-bubble" id="cp-preview"></div></div>
        </section>
      </div>

      <section class="panel" id="my-coupons">
        <h2>Seus cupons (${coupons.length})</h2>
        ${coupons.length ? `<div class="item-list">${coupons.map(c => {
          const expired = c.expires_at && c.expires_at < today;
          return `
          <article class="item no-thumb${expired || !c.active ? ' is-muted' : ''}">
            <div style="min-width:0">
              <h3>${siteTag(c.marketplace)} <code class="coupon-code">${esc(c.code)}</code>
                ${expired ? '<span class="tag tag-soon">Vencido</span>' : !c.active ? '<span class="tag tag-soon">Fora do ar na loja</span>' : ''}
                ${c.catalog_id ? '<span class="tag tag-off">Captado</span>' : ''}</h3>
              <p>${esc([c.discount, c.title].filter(Boolean).join(' · ') || 'Sem descrição')}
                ${c.expires_at ? ` · até ${esc(new Date(c.expires_at + 'T12:00:00').toLocaleDateString('pt-BR'))}` : ''}</p>
            </div>
            <div class="actions">
              <button class="btn btn-sm" type="button" data-cact="send" data-id="${esc(c.id)}"><i class="fas fa-paper-plane" aria-hidden="true"></i> Enviar</button>
              ${campaigns.length && SERVER_URL && !api.demo ? `<button class="icon-btn" type="button" data-cact="queue" data-id="${esc(c.id)}" aria-label="Colocar na fila de uma campanha" title="Colocar na fila de uma campanha"><i class="fas fa-list-ol" aria-hidden="true"></i></button>` : ''}
              <button class="icon-btn" type="button" data-cact="copy" data-id="${esc(c.id)}" aria-label="Copiar código"><i class="fas fa-copy" aria-hidden="true"></i></button>
              <button class="icon-btn" type="button" data-cact="edit" data-id="${esc(c.id)}" aria-label="Editar"><i class="fas fa-pen" aria-hidden="true"></i></button>
              <button class="icon-btn danger" type="button" data-cact="del" data-id="${esc(c.id)}" aria-label="Excluir"><i class="fas fa-trash" aria-hidden="true"></i></button>
            </div>
          </article>`;
        }).join('')}</div>` : '<div class="empty"><i class="fas fa-ticket" aria-hidden="true"></i>Nenhum cupom cadastrado ainda.</div>'}
      </section>`;

    if (!editing) mountAutoCoupons($('auto-coupons'), campaigns, () => renderCoupons());

    const read = () => ({
      store_id: state.storeId,
      marketplace: $('cp-mkt').value,
      code: $('cp-code').value.trim().toUpperCase(),
      title: $('cp-title').value.trim() || null,
      discount: $('cp-disc').value.trim() || null,
      min_purchase: toNumber($('cp-min').value),
      expires_at: $('cp-exp').value || null,
      url: $('cp-url').value.trim() || null
    });
    const preview = () => {
      const c = read();
      $('cp-preview').innerHTML = waFormat(couponText({...c, code: c.code || 'SEUCUPOM'}));
    };
    preview();
    $('coupon-form').addEventListener('input', preview);

    $('coupon-form').addEventListener('submit', async event => {
      event.preventDefault();
      const c = read();
      if (!c.code) {
        toast('Informe o código do cupom.', 'error');
        $('cp-code').focus();
        return;
      }
      if (c.url && !/^https:\/\//i.test(c.url)) {
        toast('O link precisa começar com https://', 'error');
        return;
      }
      try {
        if (editing) {
          const {store_id: _s, ...patch} = c;
          await api.update('coupons', editing.id, patch);
        } else {
          await api.insert('coupons', c);
        }
        toast(editing ? 'Cupom atualizado!' : 'Cupom adicionado!');
        renderCoupons();
      } catch (error) {
        toast('Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });

    const cancel = $('cp-cancel');
    if (cancel) cancel.addEventListener('click', () => renderCoupons());

    const list = $('my-coupons').querySelector('.item-list');
    if (!list) return;
    list.addEventListener('click', async event => {
      const b = event.target.closest('[data-cact]');
      if (!b) return;
      const c = coupons.find(x => x.id === b.dataset.id);
      if (!c) return;
      if (b.dataset.cact === 'copy') copy(c.code);
      if (b.dataset.cact === 'edit') renderCoupons(c.id);
      if (b.dataset.cact === 'send') openSendModal([{product: {id: null, image_url: null, title: c.code}, text: couponText(c)}]);
      if (b.dataset.cact === 'queue') {
        const names = campaigns.map((x, n) => `${n + 1}. ${x.name}`).join('\n');
        const pick = campaigns.length === 1 ? '1' : prompt(`Colocar o cupom ${c.code} na fila de qual campanha?\n\n${names}\n\nDigite o número:`, '1');
        const camp = campaigns[parseInt(pick, 10) - 1];
        if (!camp) return;
        try {
          const out = await server('/coupons/review', {body: {store_id: state.storeId, coupon_ids: [c.id], action: 'approve', campaign_id: camp.id}});
          const r = out.results[0] || {};
          toast(r.queued ? `Cupom na fila de "${camp.name}".` : (r.error || 'Não entrou na fila.'), r.queued ? undefined : 'error');
        } catch (error) {
          toast(error.message, 'error');
        }
      }
      if (b.dataset.cact === 'del' && confirm(`Excluir o cupom ${c.code}?`)) {
        await api.remove('coupons', c.id);
        toast('Cupom excluído.');
        renderCoupons();
      }
    });
  }

  // ───────────────────────── Landing pages ─────────────────────────
  // Página pública que apresenta o grupo e leva o visitante para o primeiro grupo com vaga
  const PAGE_BASE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && SERVER_URL ? SERVER_URL + '/p/' : location.origin + '/p/';
  const slugify = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
  const LP_DEFAULT = {
    name: '', slug: '', headline: 'Ofertas com desconto todos os dias', subtitle: 'Entre no grupo e receba as melhores promoções da Amazon, Shopee, Magalu e Mercado Livre direto no seu WhatsApp.',
    benefits: ['Cupons e descontos de verdade', 'Ofertas selecionadas, sem spam', 'Grupo só de avisos: você sai quando quiser'],
    button_text: 'Entrar no grupo', photo_url: null, color: '#ffc928', theme: 'dark', pixel_id: null, active: true
  };
  const inkFor = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff';
  };

  // Reduz a foto para 512 px (WebP) antes de enviar
  async function shrinkPhoto(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Não consegui ler a imagem.'))), 'image/webp', 0.86));
  }

  async function renderLanding(selectedId) {
    if (api.demo) {
      view.innerHTML = `${demoNotice()}<div class="notice"><i class="fas fa-plug" aria-hidden="true"></i><div>As landing pages precisam do Supabase configurado.</div></div>`;
      return;
    }
    const [pages, waGroups] = await Promise.all([
      api.list('landing_pages', {store_id: state.storeId}, 'created_at', true),
      api.list('destinations', {store_id: state.storeId, channel: 'whatsapp'}, 'name', true)
    ]);
    let saved = null;
    try {
      saved = sessionStorage.getItem('ofertiva_landing');
    } catch {
      saved = null;
    }
    const current = selectedId === '__new' ? null : pages.find(p => p.id === (selectedId || saved)) || pages[0] || null;
    if (current) {
      try {
        sessionStorage.setItem('ofertiva_landing', current.id);
      } catch {
        // ignora
      }
    }
    const p = current ? {...current} : {...LP_DEFAULT};

    let groups = [];
    let stats = null;
    if (current) {
      const [g, s] = await Promise.all([
        db.from('landing_groups').select('*').eq('landing_id', current.id).order('position', {ascending: true}).order('created_at', {ascending: true}),
        db.rpc('landing_stats', {p_landing: current.id, p_days: 30})
      ]);
      if (g.error) throw g.error;
      if (s.error) throw s.error;
      groups = g.data;
      stats = s.data;
    }
    const groupName = g => {
      if (g.kind === 'whatsapp') {
        const d = waGroups.find(x => x.id === g.destination_id);
        return d ? destName(d) : `${destName({name: 'Grupo removido', channel: 'whatsapp'})}`;
      }
      const tg = /t\.me|telegram\.me/.test(g.invite_url);
      return destName({name: g.label || g.invite_url.replace(/^https:\/\//, ''), channel: tg ? 'telegram' : 'whatsapp'});
    };
    const link = current ? PAGE_BASE + current.slug : '';
    const conv = stats && stats.views ? Math.round((stats.joins / stats.views) * 1000) / 10 : 0;

    view.innerHTML = `
      <p class="view-intro">Uma página com a sua cara para divulgar no Instagram, TikTok ou anúncios. O botão leva cada visitante
        para o <strong>primeiro grupo da lista que ainda tem vaga</strong>, e você acompanha as visitas e os cliques.</p>

      <section class="panel campaign-switch">
        <div class="field" style="flex:1 1 240px">
          <label for="lp-pick">Página</label>
          <select class="select" id="lp-pick">
            ${pages.map(x => `<option value="${esc(x.id)}"${current && x.id === current.id ? ' selected' : ''}>${esc(x.name)}${x.active ? '' : ' (desativada)'}</option>`).join('')}
            <option value="__new"${current ? '' : ' selected'}>+ Nova página</option>
          </select>
        </div>
        ${current ? `<span class="tag ${current.active ? 'tag-ok' : 'tag-off'}">${current.active ? '● No ar' : 'Desativada'}</span>
          <div class="lp-link">
            <code id="lp-url">${esc(link)}</code>
            <button class="btn btn-outline btn-sm" type="button" id="lp-copy"><i class="fas fa-copy" aria-hidden="true"></i> Copiar</button>
            <a class="btn btn-outline btn-sm" href="${esc(link)}" target="_blank" rel="noopener"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i> Abrir</a>
          </div>` : ''}
      </section>

      <div class="two-col lp-cols">
        <section class="panel">
          <h2>${current ? 'Conteúdo da página' : 'Nova página'}</h2>
          <form id="lp-form" class="form-grid" novalidate>
            <div class="field"><label for="lp-name">Nome (só você vê)</label>
              <input class="input" id="lp-name" maxlength="80" required placeholder="Ex.: Instagram" value="${esc(p.name)}"></div>
            <div class="field"><label for="lp-slug">Endereço</label>
              <div class="lp-slug"><span>/p/</span><input class="input" id="lp-slug" maxlength="40" required placeholder="ofertas-da-ana" value="${esc(p.slug)}" autocomplete="off" spellcheck="false"></div></div>
            <div class="field full"><label for="lp-headline">Título</label>
              <input class="input" id="lp-headline" maxlength="120" required value="${esc(p.headline)}"></div>
            <div class="field full"><label for="lp-subtitle">Texto de apoio</label>
              <textarea class="input" id="lp-subtitle" maxlength="300" rows="3">${esc(p.subtitle || '')}</textarea></div>
            <div class="field full"><label for="lp-benefits">Vantagens (uma por linha, até 6)</label>
              <textarea class="input" id="lp-benefits" rows="4">${esc((p.benefits || []).join('\n'))}</textarea></div>
            <div class="field"><label for="lp-button">Texto do botão</label>
              <input class="input" id="lp-button" maxlength="40" required value="${esc(p.button_text)}"></div>
            <div class="field"><label for="lp-color">Cor</label>
              <div class="lp-color"><input type="color" id="lp-color" value="${esc(p.color)}"><select class="select" id="lp-theme">
                <option value="dark"${p.theme === 'dark' ? ' selected' : ''}>Fundo escuro</option>
                <option value="light"${p.theme === 'light' ? ' selected' : ''}>Fundo claro</option></select></div></div>
            <div class="field full"><label for="lp-photo">Foto ou logo</label>
              <div class="lp-photo">
                <img id="lp-photo-img" src="${esc(p.photo_url || '')}" alt="" width="56" height="56"${p.photo_url ? '' : ' hidden'}>
                <input type="file" id="lp-photo" accept="image/png,image/jpeg,image/webp">
                <button class="btn btn-outline btn-sm" type="button" id="lp-photo-del"${p.photo_url ? '' : ' hidden'}>Remover</button>
              </div></div>
            <div class="field full"><label for="lp-pixel">Pixel do Meta (opcional)</label>
              <input class="input" id="lp-pixel" inputmode="numeric" maxlength="20" placeholder="Só os números do ID do pixel" value="${esc(p.pixel_id || '')}">
              <p class="help">Registra a visita (PageView) e o clique no botão (Lead) para os seus anúncios no Instagram e Facebook.</p></div>
            <div class="field full"><label class="switch" style="margin-top:0"><input type="checkbox" id="lp-active"${p.active ? ' checked' : ''}> <span>Página no ar</span></label></div>
            <div class="form-actions full">
              <button class="btn" type="submit"><i class="fas fa-floppy-disk" aria-hidden="true"></i> ${current ? 'Salvar' : 'Criar página'}</button>
              ${current ? '<button class="btn btn-danger" type="button" id="lp-del"><i class="fas fa-trash" aria-hidden="true"></i> Excluir</button>' : ''}
            </div>
          </form>
        </section>

        <section class="panel lp-preview-panel">
          <h2>Prévia</h2>
          <div class="lp-phone"><div class="lp-screen" id="lp-preview"></div></div>
        </section>
      </div>

      ${current ? `
      <section class="panel">
        <div class="lp-groups-head">
          <div><h2>Grupos (${groups.length})</h2>
            <p class="help" style="margin-top:.2rem">Em ordem: quando um enche, os visitantes vão para o próximo. Nos grupos do WhatsApp conectado, a Ofertiva gera o convite
              e conta os membros de verdade (o seu número precisa ser <strong>administrador</strong>). Nos links colados, a vaga é contada pelos cliques.</p></div>
          ${groups.length ? '<button class="btn btn-outline btn-sm" type="button" id="lp-check"><i class="fas fa-stethoscope" aria-hidden="true"></i> Verificar grupos</button>' : ''}
        </div>
        ${groups.length ? `<ul class="lp-groups" id="lp-groups">${groups.map((g, i) => `
          <li data-id="${esc(g.id)}">
            <span class="lp-order">${i + 1}</span>
            <span class="lp-gname"><span class="lp-gtitle">${groupName(g)}</span>
              <small>${g.kind === 'whatsapp'
                ? (g.members != null ? `${fmtInt(g.members)} de ${fmtInt(g.member_limit)} membros` : 'membros ainda não lidos')
                : `${fmtInt(g.joins)} de ${fmtInt(g.member_limit)} cliques`}
                · ${fmtInt(g.joins)} entrada${g.joins === 1 ? '' : 's'} pela página${g.status ? ` · <span class="${/vaga/i.test(g.status) ? 'ok' : 'warn'}">${esc(g.status)}</span>` : ''}</small></span>
            <label class="lp-limit">Limite <input class="input" type="number" min="1" max="100000" value="${esc(g.member_limit)}" data-limit="${esc(g.id)}" aria-label="Limite de ${g.kind === 'whatsapp' ? 'membros' : 'cliques'}"></label>
            <span class="lp-actions">
              <button class="icon-btn" type="button" data-move="-1" aria-label="Subir"${i === 0 ? ' disabled' : ''}><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
              <button class="icon-btn" type="button" data-move="1" aria-label="Descer"${i === groups.length - 1 ? ' disabled' : ''}><i class="fas fa-arrow-down" aria-hidden="true"></i></button>
              <button class="icon-btn" type="button" data-remove aria-label="Remover"><i class="fas fa-xmark" aria-hidden="true"></i></button>
            </span>
          </li>`).join('')}</ul>` : '<div class="empty"><i class="fas fa-users" aria-hidden="true"></i>Adicione pelo menos um grupo para o botão funcionar.</div>'}

        <div class="lp-add">
          <form id="lp-add-wa" class="lp-add-row">
            <select class="select" id="lp-wa" aria-label="Grupo do WhatsApp conectado"${waGroups.length ? '' : ' disabled'}>
              ${waGroups.length ? waGroups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('') : '<option>Conecte o WhatsApp para escolher um grupo</option>'}
            </select>
            <button class="btn btn-outline" type="submit"${waGroups.length ? '' : ' disabled'}><i class="fas fa-plus" aria-hidden="true"></i> Adicionar grupo</button>
          </form>
          <form id="lp-add-link" class="lp-add-row">
            <input class="input" id="lp-link" placeholder="Ou cole um convite: https://chat.whatsapp.com/… ou https://t.me/…" autocomplete="off">
            <input class="input lp-link-label" id="lp-link-label" maxlength="80" placeholder="Nome (opcional)">
            <button class="btn btn-outline" type="submit"><i class="fas fa-link" aria-hidden="true"></i> Adicionar link</button>
          </form>
        </div>
      </section>

      <section class="panel">
        <h2>Últimos 30 dias</h2>
        <div class="stat-grid">
          <div class="stat-tile"><span class="stat-label">Visitas</span><strong class="stat-value">${fmtInt(stats.views)}</strong><small>pessoas que abriram a página</small></div>
          <div class="stat-tile"><span class="stat-label">Cliques no botão</span><strong class="stat-value">${fmtInt(stats.joins)}</strong><small>foram levadas a um grupo</small></div>
          <div class="stat-tile"><span class="stat-label">Conversão</span><strong class="stat-value">${conv.toLocaleString('pt-BR')}%</strong><small>cliques a cada 100 visitas</small></div>
        </div>
        ${stats.views || stats.joins ? columnChart({id: 'ch-lp', rows: Object.assign(stats.daily.map(d => ({
          label: new Date(d.day + 'T12:00:00').toLocaleDateString('pt-BR', {weekday: 'short', day: '2-digit', month: '2-digit'}),
          short: new Date(d.day + 'T12:00:00').toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit'}),
          value: d.joins, tip: `${fmtInt(d.views)} visita${d.views === 1 ? '' : 's'} · ${fmtInt(d.joins)} clique${d.joins === 1 ? '' : 's'}`
        })), {tableHead: 'Dia'}), label: 'Cliques no botão', height: 160})
          : '<p class="help">Assim que alguém abrir a página, as visitas e os cliques aparecem aqui. Robôs e prévias de link não contam.</p>'}
      </section>` : ''}`;

    // ── Prévia ao vivo ──
    const form = $('lp-form');
    const read = () => ({
      name: $('lp-name').value.trim(),
      slug: $('lp-slug').value.trim(),
      headline: $('lp-headline').value.trim(),
      subtitle: $('lp-subtitle').value.trim() || null,
      benefits: $('lp-benefits').value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 6),
      button_text: $('lp-button').value.trim(),
      color: $('lp-color').value,
      theme: $('lp-theme').value,
      pixel_id: $('lp-pixel').value.replace(/\D/g, '') || null,
      active: $('lp-active').checked,
      photo_url: p.photo_url || null
    });
    const paint = () => {
      const v = read();
      const box = $('lp-preview');
      box.className = 'lp-screen ' + (v.theme === 'light' ? 'is-light' : 'is-dark');
      box.style.setProperty('--lp-accent', v.color);
      box.style.setProperty('--lp-ink', inkFor(v.color));
      box.innerHTML = `<div class="lp-card">
        ${v.photo_url ? `<img class="lp-avatar" src="${esc(v.photo_url)}" alt="">` : ''}
        <h3>${esc(v.headline || 'Seu título')}</h3>
        ${v.subtitle ? `<p>${esc(v.subtitle)}</p>` : ''}
        ${v.benefits.length ? `<ul>${v.benefits.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
        <span class="lp-cta">${esc(v.button_text || 'Entrar no grupo')} <i class="fas fa-arrow-right" aria-hidden="true"></i></span>
        <small>Grupo gratuito de ofertas · você sai quando quiser</small>
      </div>`;
    };
    paint();
    form.addEventListener('input', paint);
    // Endereço sugerido a partir do nome, enquanto o usuário não digitou um
    let slugTouched = !!p.slug;
    $('lp-slug').addEventListener('input', () => { slugTouched = true; });
    $('lp-name').addEventListener('input', () => {
      if (!slugTouched) $('lp-slug').value = slugify($('lp-name').value);
    });
    $('lp-slug').addEventListener('blur', () => { $('lp-slug').value = slugify($('lp-slug').value); });

    $('lp-pick').addEventListener('change', event => renderLanding(event.target.value));
    if ($('lp-copy')) $('lp-copy').addEventListener('click', () => copy(link));

    // ── Foto ──
    $('lp-photo').addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const blob = await shrinkPhoto(file);
        const path = `${state.user.id}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.webp`;
        const {error} = await db.storage.from('landing').upload(path, blob, {contentType: 'image/webp', cacheControl: '31536000'});
        if (error) throw error;
        p.photo_url = db.storage.from('landing').getPublicUrl(path).data.publicUrl;
        $('lp-photo-img').src = p.photo_url;
        $('lp-photo-img').hidden = false;
        $('lp-photo-del').hidden = false;
        paint();
        toast(current ? 'Foto carregada. Clique em Salvar para usar.' : 'Foto carregada.');
      } catch (error) {
        toast('Não consegui enviar a foto: ' + (error.message || ''), 'error');
      }
      event.target.value = '';
    });
    $('lp-photo-del').addEventListener('click', () => {
      p.photo_url = null;
      $('lp-photo-img').hidden = true;
      $('lp-photo-del').hidden = true;
      paint();
    });

    // ── Salvar ──
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const v = read();
      v.slug = slugify(v.slug);
      $('lp-slug').value = v.slug;
      if (!v.name) return toast('Dê um nome para a página.', 'error');
      if (!SLUG_RE.test(v.slug)) return toast('O endereço precisa ter de 3 a 40 letras, números ou hífens.', 'error');
      if (!v.headline) return toast('Escreva o título da página.', 'error');
      if (!v.button_text) return toast('Escreva o texto do botão.', 'error');
      if (v.pixel_id && !/^\d{5,20}$/.test(v.pixel_id)) return toast('O ID do pixel tem só números.', 'error');
      const btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const row = {...v, store_id: state.storeId, updated_at: new Date().toISOString()};
        const out = current ? await api.update('landing_pages', current.id, row) : await api.insert('landing_pages', row);
        if (current) server(`/landing/${current.id}/check`).catch(() => {}); // atualiza a página publicada na hora
        toast(current ? 'Página salva.' : 'Página criada! Agora adicione os grupos.');
        renderLanding(out.id);
      } catch (error) {
        btn.disabled = false;
        const taken = error.code === '23505' || /duplicate|unique/i.test(error.message || '');
        toast(taken ? 'Esse endereço já está em uso. Escolha outro.' : 'Erro ao salvar: ' + (error.message || ''), 'error');
      }
    });

    if (!current) return;

    $('lp-del').addEventListener('click', async () => {
      if (!confirm(`Excluir a página "${current.name}"? O endereço deixa de funcionar e as métricas são apagadas.`)) return;
      try {
        await api.remove('landing_pages', current.id);
        toast('Página excluída.');
        renderLanding('__new');
      } catch (error) {
        toast('Erro ao excluir: ' + (error.message || ''), 'error');
      }
    });

    // ── Grupos ──
    const nextPos = groups.length ? Math.max(...groups.map(g => g.position)) + 1 : 0;
    $('lp-add-wa').addEventListener('submit', async event => {
      event.preventDefault();
      const id = $('lp-wa').value;
      if (groups.some(g => g.destination_id === id)) return toast('Esse grupo já está na lista.', 'error');
      try {
        await api.insert('landing_groups', {landing_id: current.id, kind: 'whatsapp', destination_id: id, position: nextPos, member_limit: 1000});
        await server(`/landing/${current.id}/check`).catch(error => toast(error.message, 'error'));
        renderLanding(current.id);
      } catch (error) {
        toast('Erro ao adicionar: ' + (error.message || ''), 'error');
      }
    });
    $('lp-add-link').addEventListener('submit', async event => {
      event.preventDefault();
      const url = $('lp-link').value.trim();
      if (!/^https:\/\/(chat\.whatsapp\.com|(www\.)?whatsapp\.com\/channel|t\.me|telegram\.me)\/\S+$/.test(url)) {
        return toast('Cole um convite de grupo do WhatsApp (chat.whatsapp.com/…) ou do Telegram (t.me/…).', 'error');
      }
      try {
        await api.insert('landing_groups', {landing_id: current.id, kind: 'link', invite_url: url, label: $('lp-link-label').value.trim() || null,
          position: nextPos, member_limit: 1000});
        await server(`/landing/${current.id}/check`).catch(() => {});
        renderLanding(current.id);
      } catch (error) {
        toast('Erro ao adicionar: ' + (error.message || ''), 'error');
      }
    });

    const list = $('lp-groups');
    if (list) {
      list.addEventListener('click', async event => {
        const li = event.target.closest('li[data-id]');
        if (!li) return;
        const idx = groups.findIndex(g => g.id === li.dataset.id);
        const move = event.target.closest('[data-move]');
        try {
          if (move) {
            const j = idx + Number(move.dataset.move);
            if (j < 0 || j >= groups.length) return;
            const order = groups.map(g => g.id);
            [order[idx], order[j]] = [order[j], order[idx]];
            for (const [pos, id] of order.entries()) await api.update('landing_groups', id, {position: pos});
          } else if (event.target.closest('[data-remove]')) {
            if (!confirm('Tirar este grupo da página?')) return;
            await api.remove('landing_groups', li.dataset.id);
          } else {
            return;
          }
          await server(`/landing/${current.id}/check`).catch(() => {});
          renderLanding(current.id);
        } catch (error) {
          toast('Erro ao salvar: ' + (error.message || ''), 'error');
        }
      });
      list.addEventListener('change', async event => {
        const input = event.target.closest('[data-limit]');
        if (!input) return;
        const value = Math.round(Number(input.value));
        if (!(value >= 1 && value <= 100000)) return toast('Use um limite entre 1 e 100.000.', 'error');
        try {
          await api.update('landing_groups', input.dataset.limit, {member_limit: value});
          await server(`/landing/${current.id}/check`).catch(() => {});
          toast('Limite salvo.');
        } catch (error) {
          toast('Erro ao salvar: ' + (error.message || ''), 'error');
        }
      });
    }
    if ($('lp-check')) {
      $('lp-check').addEventListener('click', async event => {
        const btn = event.currentTarget;
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Verificando';
        try {
          const {groups: out} = await server(`/landing/${current.id}/check`);
          const ok = out.filter(g => g.ok).length;
          toast(ok ? `${ok} de ${out.length} grupo${out.length === 1 ? '' : 's'} com vaga e convite funcionando.` : 'Nenhum grupo pronto para receber visitantes. Veja o motivo em cada grupo.', ok ? '' : 'error');
        } catch (error) {
          toast(error.message, 'error');
        }
        renderLanding(current.id);
      });
    }

    if (cleanup) cleanup(); // re-renderização da mesma tela: tira o listener anterior
    cleanup = null;
    if ($('ch-lp')) {
      drawChart('ch-lp');
      const onResize = () => drawChart('ch-lp');
      window.addEventListener('resize', onResize);
      cleanup = () => window.removeEventListener('resize', onResize);
    }
  }

  // ───────────────────────── Em breve ─────────────────────────
  const SOON = {
    whatsapp: {
      icon: 'fab fa-whatsapp', phase: 'Fase 2',
      title: 'Conecte seu WhatsApp por QR code',
      text: 'Você vai escanear um QR code com o WhatsApp do celular e a Ofertiva passa a enxergar seus grupos para publicar as ofertas.',
      items: ['Conexão por QR code', 'Lista dos seus grupos', 'Envio de teste com foto']
    },
    campanhas: {
      icon: 'fas fa-calendar-check', phase: 'Fase 4',
      title: 'Campanhas com fila e horários',
      text: 'Escolha os grupos, os dias, a janela de horário e o intervalo entre mensagens. As ofertas da fila saem sozinhas.',
      items: ['Destinos por campanha', 'Dias e janela de publicação', 'Intervalo entre mensagens']
    },
    landing: {
      icon: 'fas fa-window-maximize', phase: 'Em breve',
      title: 'Landing pages para captar membros',
      text: 'Páginas com a sua identidade para apresentar o grupo, medir visitas e levar o visitante para o WhatsApp.',
      items: ['Página com seu nome e cores', 'Link que encontra grupo com vaga', 'Pixel e métricas de visita']
    },
    'bot-nicho': {
      icon: 'fas fa-robot', phase: 'Em breve',
      title: 'Bot por nicho',
      text: 'Escolha categorias e lojas e o bot busca ofertas sozinho, monta a mensagem e coloca na fila dos grupos daquele nicho.',
      items: ['Categorias e faixa de preço', 'Comissão mínima', 'Envio automático na fila']
    },
    espelhamento: {
      icon: 'fas fa-clone', phase: 'Em breve',
      title: 'Espelhamento de grupos',
      text: 'Monitore um grupo de ofertas de origem e repasse as ofertas para os seus grupos já com os seus links de afiliado.',
      items: ['Grupo de origem', 'Lojas aceitas', 'Conversão automática do link']
    }
  };

  function renderSoon(key) {
    const s = SOON[key];
    view.innerHTML = `
      <div class="soon">
        <i class="${s.icon}" aria-hidden="true"></i>
        <span class="tag tag-soon" style="margin-bottom:.8rem">${esc(s.phase)}</span>
        <h2>${esc(s.title)}</h2>
        <p>${esc(s.text)}</p>
        <ul>${s.items.map(i => `<li><i class="fas fa-check" aria-hidden="true"></i>${esc(i)}</li>`).join('')}</ul>
      </div>`;
  }

  boot().catch(error => {
    console.error(error);
    $('app-loading').innerHTML = `Não foi possível abrir o painel. <a href="${esc(LOGIN_URL)}" style="color:var(--brand);margin-left:.4rem">Entrar de novo</a>`;
  });
})();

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
    marketplace: 'amazon'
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
    conversor: {title: 'Conversor de links', render: renderConverter},
    ofertas: {title: 'Ofertas', render: renderOffers},
    modelos: {title: 'Modelos de mensagem', render: renderTemplates},
    campanhas: {title: 'Campanhas', render: () => renderSoon('campanhas')},
    whatsapp: {title: 'WhatsApp', render: renderWhatsApp},
    lojas: {title: 'Contas de afiliado', render: renderAccounts},
    relatorios: {title: 'Relatórios', render: () => renderSoon('relatorios')}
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
    document.querySelectorAll('.side-nav a').forEach(a =>
      a.toggleAttribute('aria-current', a.dataset.route === current) && a.setAttribute('aria-current', 'page'));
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
      {done: instances > 0, title: 'Conecte seu WhatsApp', sub: 'Leia o QR code com o celular do chip da operação.', href: '#/whatsapp'},
      {done: campaigns > 0, title: 'Crie uma campanha', sub: 'Disponível em breve.', href: '#/campanhas'}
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
      <p class="view-intro">Cole o link de um produto. Amazon e Magalu são convertidos na hora com a sua conta de afiliado.
        Shopee e Mercado Livre chegam com o servidor.</p>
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
      coupon: $('of-coupon').value.trim()
    });

    const updatePreview = () => {
      if (!current || !template) return;
      const text = AF.renderTemplate(template.body, product());
      preview.innerHTML = waFormat(text);
      copyMsg.disabled = false;
      copyMsg.onclick = () => copy(text);
    };
    offerForm.addEventListener('input', updatePreview);

    $('conv-form').addEventListener('submit', event => {
      event.preventDefault();
      const marketplace = AF.detectMarketplace(urlInput.value);
      if (!marketplace) {
        result.innerHTML = '<div class="notice" style="margin-top:1rem"><i class="fas fa-circle-info" aria-hidden="true"></i><div>Não reconheci a loja desse link. Use um link da Amazon, Magalu, Shopee ou Mercado Livre.</div></div>';
        offerForm.hidden = true;
        return;
      }
      const account = accounts[marketplace];
      const out = AF.convert(urlInput.value, marketplace, account && account.identifier);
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
            <p><span class="tag tag-off">${esc(AF.MARKETPLACES[p.marketplace].label)}</span>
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
        openSendModal(p, AF.renderTemplate(template.body, p));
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
    const vars = ['titulo', 'preco', 'preco_antigo', 'desconto', 'cupom', 'link', 'loja'];

    view.innerHTML = `${demoNotice()}
      <p class="view-intro">Modelos definem como a oferta aparece no grupo. Use as variáveis abaixo; linhas cuja variável estiver vazia (ex.: sem cupom) somem sozinhas.
        Formatação do WhatsApp: <code>*negrito*</code>, <code>_itálico_</code>, <code>~riscado~</code>.</p>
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
          <p>Com um produto de exemplo.</p>
          <div class="wa-preview"><div class="wa-bubble" id="tpl-preview"></div></div>
        </section>
      </div>`;

    const body = $('tpl-body');
    const preview = () => { $('tpl-preview').innerHTML = waFormat(AF.renderTemplate(body.value, SAMPLE_PRODUCT)); };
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
            <span class="mkt-badge" style="background:${m.color}">${esc(m.label.charAt(0))}</span>
            <div>
              <strong>${esc(m.label)}</strong> <span class="program">${esc(m.program)}</span>
              <form data-mkt="${key}" novalidate>
                <input class="input" name="identifier" placeholder="${esc(m.placeholder)}" aria-label="${esc(m.field)}"
                  value="${esc(acc ? acc.identifier : '')}" maxlength="200">
                <button class="btn btn-sm" type="submit">Salvar</button>
                ${acc ? `<button class="btn btn-danger btn-sm" type="button" data-remove="${esc(acc.id)}">Remover</button>` : ''}
              </form>
              <p class="help">${esc(m.field)}. ${m.help}</p>
              <details class="howto"${acc ? '' : ' open'}>
                <summary><i class="fas fa-circle-question" aria-hidden="true"></i> Passo a passo: onde conseguir no site ${['magalu', 'mercadolivre'].includes(key) ? 'do' : 'da'} ${esc(m.label)}</summary>
                <div class="howto-links">
                  ${m.links.map(l => `<a class="btn btn-outline btn-sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
                    <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i> ${esc(l.label)}</a>`).join('')}
                </div>
                <ol>${m.steps.map(s => `<li>${s}</li>`).join('')}</ol>
              </details>
            </div>
            ${tag}
          </div>`;
        }).join('')}
      </section>`;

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
        <i class="fab fa-whatsapp wa-big" aria-hidden="true"></i>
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

  // ───────────────────────── Enviar oferta agora ─────────────────────────
  async function openSendModal(product, text) {
    const modal = $('send-modal');
    if (api.demo || !SERVER_URL) {
      toast('O envio precisa do Supabase e do servidor configurados.', 'error');
      return;
    }
    const groups = (await api.list('destinations', {store_id: state.storeId, channel: 'whatsapp', active: true}, 'name', true));

    modal.innerHTML = `
      <form method="dialog" class="modal-body" id="send-form">
        <header class="modal-head">
          <h2 id="send-title">Enviar oferta agora</h2>
          <button class="icon-btn" value="cancel" aria-label="Fechar"><i class="fas fa-xmark" aria-hidden="true"></i></button>
        </header>
        <div class="wa-preview"><div class="wa-bubble">${product.image_url ? '<i class="fas fa-image" aria-hidden="true"></i> <em>[imagem do produto]</em>\n' : ''}${waFormat(text)}</div></div>
        ${groups.length ? `
          <fieldset class="send-groups">
            <legend>Grupos (${groups.length})</legend>
            <label class="all"><input type="checkbox" id="send-all" checked> Todos</label>
            ${groups.map(g => `<label><input type="checkbox" name="g" value="${esc(g.id)}" checked> ${esc(g.name)}</label>`).join('')}
          </fieldset>` : `<div class="notice"><i class="fas fa-circle-info" aria-hidden="true"></i>
            <div>Nenhum grupo ativo. <a href="#/whatsapp" style="color:var(--brand)">Conecte o WhatsApp e marque os grupos</a>.</div></div>`}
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
      $('send-msg').textContent = `Enviando para ${ids.length} grupo${ids.length > 1 ? 's' : ''}… (há uma pausa de alguns segundos entre grupos)`;
      try {
        const out = await server('/send', {
          body: {destination_ids: ids, text, image_url: product.image_url || null, product_id: product.id}
        });
        const ok = out.results.filter(r => r.status === 'sent').length;
        const failed = out.results.filter(r => r.status !== 'sent');
        $('send-msg').innerHTML = `<strong>${ok} de ${out.results.length} enviados.</strong>` +
          (out.imageError ? `<br>A imagem não foi usada: ${esc(out.imageError)}` : '') +
          failed.map(f => `<br>✗ ${esc(f.name)}: ${esc(f.error)}`).join('');
        btn.hidden = true;
      } catch (error) {
        $('send-msg').textContent = error.message;
        btn.disabled = false;
      }
    });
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
    relatorios: {
      icon: 'fas fa-chart-line', phase: 'Fase 5',
      title: 'Relatórios de cliques',
      text: 'Cada link enviado passa por um link curto que conta os cliques por grupo, oferta e loja.',
      items: ['Cliques por grupo', 'Ofertas mais clicadas', 'Comparativo por loja']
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

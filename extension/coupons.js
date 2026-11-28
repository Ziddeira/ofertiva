// Aviso de cupons: nas páginas das lojas, mostra um botão discreto com os cupons disponíveis
// daquele site (captados pela Ofertiva nas páginas oficiais e os cadastrados por você).
// Fica dentro de um Shadow DOM para o CSS da loja não interferir.
(() => {
  'use strict';
  if (window.__ofertivaCoupons || window.top !== window) return;
  window.__ofertivaCoupons = true;

  const SITES = {
    amazon: /(^|\.)amazon\.com\.br$/,
    magalu: /(^|\.)(magazineluiza|magazinevoce)\.com\.br$/,
    shopee: /(^|\.)shopee\.com\.br$/,
    mercadolivre: /(^|\.)mercadolivre\.com\.br$/,
    kabum: /(^|\.)kabum\.com\.br$/,
    pichau: /(^|\.)pichau\.com\.br$/
  };
  const host = location.hostname.replace(/^www\./, '');
  const site = Object.keys(SITES).find(k => SITES[k].test(host));
  if (!site) return;

  const HIDE_KEY = 'ofertiva_cupons_fechado';
  try {
    if (sessionStorage.getItem(HIDE_KEY)) return; // fechado nesta aba
  } catch {
    // sem sessionStorage: segue
  }

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const when = iso => {
    if (!iso) return '';
    const d = new Date(String(iso).length === 10 ? iso + 'T23:59:00' : iso);
    return isNaN(d) ? '' : 'até ' + d.toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  };

  const CSS = `
    :host{all:initial}
    *{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
    .pill{position:fixed;left:16px;bottom:16px;z-index:2147483646;display:flex;align-items:center;gap:8px;padding:9px 14px 9px 10px;
      border:0;border-radius:999px;background:#0b1526;color:#ecf3ff;font-size:13px;font-weight:700;cursor:pointer;
      box-shadow:0 6px 20px rgba(0,0,0,.35)}
    .pill img{width:22px;height:22px;border-radius:6px}
    .pill b{color:#ffc727}
    .box{position:fixed;left:16px;bottom:16px;z-index:2147483647;width:min(340px,calc(100vw - 32px));max-height:min(480px,70vh);
      display:flex;flex-direction:column;border-radius:14px;background:#0b1526;color:#ecf3ff;box-shadow:0 12px 36px rgba(0,0,0,.45);overflow:hidden}
    header{display:flex;align-items:center;gap:8px;padding:12px 12px 10px 14px;border-bottom:1px solid rgba(255,255,255,.08)}
    header img{width:22px;height:22px;border-radius:6px}
    header strong{flex:1;font-size:14px}
    header button{width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#9fb0c8;font-size:16px;cursor:pointer}
    header button:hover{background:rgba(255,255,255,.08);color:#fff}
    ul{list-style:none;margin:0;padding:8px;overflow:auto}
    li{display:flex;align-items:center;gap:10px;padding:9px 8px;border-radius:10px}
    li+li{border-top:1px solid rgba(255,255,255,.06)}
    .info{flex:1;min-width:0}
    .code{display:inline-block;padding:2px 7px;border:1px dashed rgba(255,199,39,.6);border-radius:6px;color:#ffc727;font-size:13px;font-weight:800;letter-spacing:.02em}
    .desc{margin-top:4px;font-size:12px;color:#c7d3e6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .meta{margin-top:2px;font-size:11px;color:#8597b3}
    .copy{flex:0 0 auto;padding:7px 10px;border:0;border-radius:8px;background:#ffc727;color:#1d1400;font-size:12px;font-weight:800;cursor:pointer}
    .copy.ok{background:#34d399;color:#04261a}
    footer{display:flex;gap:8px;padding:10px 12px;border-top:1px solid rgba(255,255,255,.08);font-size:11px;color:#8597b3}
    footer button{margin-left:auto;padding:0;border:0;background:none;color:#ffc727;font-size:12px;font-weight:700;cursor:pointer}`;

  let root = null;
  let data = null;
  let open = false;

  function mount() {
    if (root) return;
    const hostEl = document.createElement('div');
    hostEl.id = 'ofertiva-cupons';
    document.documentElement.appendChild(hostEl);
    root = hostEl.attachShadow({mode: 'closed'});
    root.addEventListener('click', onClick);
  }

  function render() {
    const items = (data && data.items) || [];
    if (!items.length) {
      if (root) root.innerHTML = '';
      return;
    }
    mount();
    const icon = chrome.runtime.getURL('icons/icon32.png');
    const label = data.label || site;
    if (!open) {
      root.innerHTML = `<style>${CSS}</style>
        <button class="pill" type="button" data-act="open" title="Ver cupons ${esc(label)}">
          <img src="${icon}" alt=""> <span><b>${items.length}</b> cupo${items.length === 1 ? 'm' : 'ns'} ${esc(label)}</span>
        </button>`;
      return;
    }
    root.innerHTML = `<style>${CSS}</style>
      <section class="box" role="dialog" aria-label="Cupons ${esc(label)}">
        <header><img src="${icon}" alt=""><strong>Cupons ${esc(label)} (${items.length})</strong>
          <button type="button" data-act="min" title="Minimizar" aria-label="Minimizar">–</button>
          <button type="button" data-act="close" title="Não mostrar nesta aba" aria-label="Fechar">✕</button></header>
        <ul>${items.map((c, n) => `
          <li>
            <div class="info">
              <span class="code">${esc(c.code)}</span>
              <div class="desc" title="${esc(c.conditions || '')}">${esc([c.discount, c.title].filter(Boolean).join(' ') || 'Cupom da loja')}</div>
              ${c.expires_at ? `<div class="meta">${esc(when(c.expires_at))}</div>` : ''}
            </div>
            <button class="copy" type="button" data-copy="${n}">Copiar</button>
          </li>`).join('')}</ul>
        <footer><span>Ofertiva · confira as regras na loja</span><button type="button" data-act="panel">Mandar p/ grupos</button></footer>
      </section>`;
  }

  async function onClick(event) {
    const el = event.target.closest('[data-act], [data-copy]');
    if (!el) return;
    if (el.dataset.copy != null) {
      const c = data.items[Number(el.dataset.copy)];
      try {
        await navigator.clipboard.writeText(c.code);
        el.textContent = 'Copiado!';
        el.classList.add('ok');
        setTimeout(() => {
          el.textContent = 'Copiar';
          el.classList.remove('ok');
        }, 1600);
      } catch {
        el.textContent = c.code;
      }
      return;
    }
    const act = el.dataset.act;
    if (act === 'open') open = true;
    if (act === 'min') open = false;
    if (act === 'close') {
      try {
        sessionStorage.setItem(HIDE_KEY, '1');
      } catch {
        // ignora
      }
      data = null;
    }
    if (act === 'panel') chrome.runtime.sendMessage({type: 'openPanel'});
    render();
  }

  chrome.runtime.sendMessage({type: 'getCoupons', site}).then(res => {
    if (!res || !res.ok) return;
    data = res;
    render();
  }).catch(() => {});
})();

// Landing pages de captação: página pública em /p/<endereço> e o botão /p/<endereço>/entrar,
// que leva o visitante para o primeiro grupo da lista que ainda tem vaga.
import crypto from 'node:crypto';
import {db, must} from './db.js';
import {groupInvite} from './whatsapp.js';
import {BOT_UA, clientIp} from './tracking.js';

const PAGE_CACHE_MS = 30000;
const GROUP_CACHE_MS = 5 * 60000;
const pageCache = new Map(); // slug → {at, page, groups}
const groupCache = new Map(); // landing_group.id → {at, members, inviteUrl, error}
const seen = new Map(); // tipo|slug|ip → hora (não conta a mesma pessoa várias vezes seguidas)

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

export function forgetPage(slug) {
  if (slug) pageCache.delete(slug);
  else pageCache.clear();
}

async function loadPage(slug) {
  const hit = pageCache.get(slug);
  if (hit && Date.now() - hit.at < PAGE_CACHE_MS) return hit;
  const [page] = must(await db.from('landing_pages').select('*').eq('slug', slug).limit(1));
  let groups = [];
  if (page) {
    groups = must(await db.from('landing_groups')
      .select('id, kind, invite_url, label, member_limit, position, joins, members, destination_id, destinations (external_id, instance_id, name)')
      .eq('landing_id', page.id).order('position', {ascending: true}).order('created_at', {ascending: true}));
  }
  const entry = {at: Date.now(), page: page || null, groups};
  pageCache.set(slug, entry);
  if (pageCache.size > 2000) pageCache.delete(pageCache.keys().next().value);
  return entry;
}

// Membros e convite de um grupo conectado (com cache de 5 min)
async function whatsappInfo(group, {fresh = false} = {}) {
  const hit = groupCache.get(group.id);
  if (!fresh && hit && Date.now() - hit.at < GROUP_CACHE_MS) return hit;
  const dest = group.destinations;
  let info;
  try {
    if (!dest || !dest.instance_id) throw new Error('Grupo não encontrado no WhatsApp conectado.');
    const out = await groupInvite(dest.instance_id, dest.external_id);
    info = {members: out.members, inviteUrl: out.inviteUrl,
      error: out.inviteUrl ? null : 'O seu número precisa ser administrador do grupo para gerar o convite.'};
  } catch (err) {
    info = {members: null, inviteUrl: null, error: err.message || 'Não consegui ler o grupo.'};
  }
  info.at = Date.now();
  groupCache.set(group.id, info);
  return info;
}

// Situação de cada grupo: tem vaga? qual o link?
async function groupState(group, opts) {
  if (group.kind === 'link') {
    const full = group.joins >= group.member_limit;
    return {url: group.invite_url, members: null, full, error: null};
  }
  const info = await whatsappInfo(group, opts);
  const full = info.members != null && info.members >= group.member_limit;
  return {url: info.inviteUrl, members: info.members, full, error: info.error};
}

function onceFor(kind, slug, req, windowMs) {
  const key = kind + '|' + slug + '|' + crypto.createHash('sha256').update(clientIp(req)).digest('base64').slice(0, 16);
  const last = seen.get(key);
  if (last && Date.now() - last < windowMs) return false;
  seen.set(key, Date.now());
  if (seen.size > 50000) seen.clear();
  return true;
}

const isPerson = req => {
  const ua = String(req.headers['user-agent'] || '');
  return req.method === 'GET' && ua && !BOT_UA.test(ua);
};

async function logEvent(landingId, kind, groupId = null) {
  const {error} = await db.from('landing_events').insert({landing_id: landingId, kind, group_id: groupId});
  if (error) console.error('[landing]', error.message);
}

function htmlHeaders(res, status, maxAge = 0) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  });
}

// Cor do texto sobre a cor da página (preto ou branco, o que tiver mais contraste)
function inkFor(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? '#111111' : '#ffffff';
}

function shell({title, description, image, theme, color, body, pixelId, url}) {
  const dark = theme !== 'light';
  const ink = inkFor(color);
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${url ? `<meta property="og:url" content="${esc(url)}">` : ''}
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<meta name="theme-color" content="${dark ? '#0f0f0e' : '#f6f5f1'}">
<style>
:root{--bg:${dark ? '#0f0f0e' : '#f6f5f1'};--card:${dark ? '#1a1a18' : '#ffffff'};--line:${dark ? '#2b2a26' : '#e7e4da'};
--text:${dark ? '#f3f1ea' : '#1b1a17'};--muted:${dark ? '#a8a395' : '#6c675a'};--accent:${color};--ink:${ink};color-scheme:${dark ? 'dark' : 'light'}}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{min-height:100dvh}
body{background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
display:grid;place-items:center;padding:max(24px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
.card{width:100%;max-width:440px;background:var(--card);border:1px solid var(--line);border-radius:24px;padding:32px 24px 26px;text-align:center;
box-shadow:0 20px 60px rgba(0,0,0,${dark ? '.45' : '.08'})}
.avatar{width:104px;height:104px;border-radius:50%;object-fit:cover;display:block;margin:0 auto 18px;border:4px solid var(--accent)}
h1{font-size:clamp(1.5rem,6vw,1.9rem);line-height:1.2;margin:0 0 10px;text-wrap:balance;letter-spacing:-.01em}
.sub{color:var(--muted);margin:0 0 20px}
ul{list-style:none;padding:0;margin:0 0 24px;text-align:left;display:grid;gap:10px}
li{position:relative;display:grid;grid-template-columns:24px 1fr;gap:10px;align-items:start}
li::before{content:"";width:22px;height:22px;border-radius:50%;background:var(--accent);margin-top:1px}
li::after{content:"";position:absolute;left:7px;top:6px;width:6px;height:11px;border:solid var(--ink);border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}
.cta{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:56px;padding:14px 20px;border-radius:16px;
background:var(--accent);color:var(--ink);font-weight:700;font-size:1.08rem;text-decoration:none;transition:transform .15s,filter .15s}
.cta:hover{filter:brightness(1.05);transform:translateY(-1px)}
.cta:focus-visible{outline:3px solid var(--text);outline-offset:3px}
.cta svg{width:22px;height:22px;flex:none}
.proof{margin:14px 0 0;color:var(--muted);font-size:.92rem}
.foot{margin:18px 0 0;color:var(--muted);font-size:.78rem}
@media (prefers-reduced-motion:reduce){.cta{transition:none}}
</style>
${pixelId ? `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${esc(pixelId)}');fbq('track','PageView');</script>` : ''}
</head>
<body>
${body}
</body>
</html>`;
}

const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

function notFound(res) {
  htmlHeaders(res, 404);
  res.end(shell({
    title: 'Página não encontrada', description: '', theme: 'dark', color: '#ffc928',
    body: '<main class="card"><h1>Página não encontrada</h1><p class="sub">Confira o endereço que você recebeu.</p></main>'
  }));
}

function formatMembers(n) {
  return n.toLocaleString('pt-BR');
}

// GET /p/:slug
export async function renderPage(req, res, slug, base) {
  const {page, groups} = await loadPage(slug);
  if (!page || !page.active) return notFound(res);

  // Prova social: soma dos membros já conhecidos dos grupos conectados (sem esperar o WhatsApp)
  const known = groups.map(g => groupCache.get(g.id)).filter(i => i && i.members != null);
  const members = known.reduce((sum, i) => sum + i.members, 0);
  const url = base + encodeURIComponent(page.slug);
  const benefits = (page.benefits || []).filter(Boolean);

  htmlHeaders(res, 200);
  res.end(shell({
    title: page.headline,
    description: page.subtitle || page.headline,
    image: page.photo_url,
    theme: page.theme,
    color: page.color,
    pixelId: page.pixel_id,
    url,
    body: `<main class="card">
  ${page.photo_url ? `<img class="avatar" src="${esc(page.photo_url)}" alt="" width="104" height="104">` : ''}
  <h1>${esc(page.headline)}</h1>
  ${page.subtitle ? `<p class="sub">${esc(page.subtitle)}</p>` : ''}
  ${benefits.length ? `<ul>${benefits.map(b => `<li><span>${esc(b)}</span></li>`).join('')}</ul>` : ''}
  <a class="cta" href="/p/${esc(page.slug)}/entrar" rel="nofollow"${page.pixel_id ? ' onclick="try{fbq(\'track\',\'Lead\')}catch(e){}"' : ''}>${esc(page.button_text)} ${ARROW}</a>
  ${members >= 30 ? `<p class="proof">Mais de ${esc(formatMembers(Math.floor(members / 10) * 10))} pessoas já participam</p>` : ''}
  <p class="foot">Grupo gratuito de ofertas · você sai quando quiser</p>
</main>`
  }));

  if (isPerson(req) && onceFor('view', slug, req, 30 * 60000)) await logEvent(page.id, 'view');
  // Aquece o cache dos grupos para o clique ser rápido
  for (const g of groups.filter(x => x.kind === 'whatsapp')) whatsappInfo(g).catch(() => {});
}

// GET /p/:slug/entrar
export async function join(req, res, slug) {
  const {page, groups} = await loadPage(slug);
  if (!page || !page.active) return notFound(res);

  let chosen = null;
  let target = null;
  for (const group of groups) {
    const state = await groupState(group);
    if (state.url && !state.full) {
      chosen = group;
      target = state.url;
      break;
    }
  }

  if (!target) {
    htmlHeaders(res, 200);
    res.end(shell({
      title: page.headline, description: page.subtitle || '', theme: page.theme, color: page.color,
      body: `<main class="card">
  <h1>Os grupos estão cheios agora</h1>
  <p class="sub">Estamos abrindo vagas. Tente de novo em alguns minutos.</p>
  <a class="cta" href="/p/${esc(page.slug)}">Voltar</a>
</main>`
    }));
    return;
  }

  res.writeHead(302, {Location: target, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
  res.end();
  if (isPerson(req) && onceFor('join', slug, req, 60000)) {
    await logEvent(page.id, 'join', chosen.id);
    chosen.joins += 1; // o contador do banco sobe pelo gatilho; mantém o cache coerente
  }
}

// Painel: confere cada grupo (membros, convite, se tem vaga) e grava o resultado
export async function checkGroups(landingId, userId) {
  const [page] = must(await db.from('landing_pages').select('id, slug').eq('id', landingId).eq('user_id', userId).limit(1));
  if (!page) throw Object.assign(new Error('Página não encontrada.'), {status: 404});
  forgetPage(page.slug);
  const {groups} = await loadPage(page.slug);
  const out = [];
  for (const group of groups) {
    const state = await groupState(group, {fresh: true});
    const status = state.error ? state.error : state.full ? 'Cheio' : 'Com vaga';
    must(await db.from('landing_groups').update({members: state.members, status, checked_at: new Date().toISOString()}).eq('id', group.id));
    out.push({id: group.id, members: state.members, status, ok: !!state.url && !state.full, error: state.error});
  }
  return {groups: out};
}

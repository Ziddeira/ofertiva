// Leitores das páginas oficiais de cupons de cada loja. Cada um devolve uma lista de cupons
// no mesmo formato. As funções parse* são puras (recebem o texto baixado) para dar para testar.
//
// Onde cada loja publica os cupons (conferido em nov/2026):
// - Kabum: a página /hotsite/cupons/ lê uma planilha pública do Google (gviz), com início e fim de cada cupom
// - Pichau: /promocao/cupons já vem com os cupons no HTML (dados do Next.js, objetos "PublicCoupon")
// - Magalu: especiais.magazineluiza.com.br/cupom-de-desconto/ lista "Use o cupom: CÓDIGO" no texto
// Mercado Livre, Shopee e Amazon só mostram cupons para quem está logado: não dá para captar daqui.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const KABUM_SHEET = '1Hi1d81MW60rycvtmE8jFaFdekrlgndbvXrWglu33RtA';

const clean = (v, max) => {
  const s = String(v == null ? '' : v).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};
const code = v => String(v || '').replace(/\s+/g, '').toUpperCase().slice(0, 60);
const httpsUrl = v => {
  try {
    const u = new URL(String(v || ''));
    return u.protocol === 'https:' ? u.href.slice(0, 2000) : null;
  } catch {
    return null;
  }
};
const date = v => {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d) ? null : d.toISOString();
};

async function download(url, {timeout = 20000} = {}) {
  const response = await fetch(url, {
    headers: {'User-Agent': UA, Accept: 'text/html,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'pt-BR,pt;q=0.9'},
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

// ── Kabum ──
export function parseKabumSheet(text, now = new Date()) {
  const start = text.indexOf('(');
  const end = text.lastIndexOf(')');
  if (start < 0 || end <= start) throw new Error('Planilha da Kabum em formato inesperado.');
  const rows = JSON.parse(text.slice(start + 1, end)).table.rows;
  const out = [];
  // A primeira linha é o cabeçalho (Data inicial, Data final, Cupom…)
  for (const row of rows.slice(1)) {
    const c = (row.c || []).map(cell => (cell ? cell.v : null));
    const starts = date(c[1]);
    const expires = date(c[2]);
    const cupom = code(c[3]);
    if (!cupom || cupom.length < 2) continue;
    if (expires && new Date(expires) <= now) continue; // já acabou
    if (starts && new Date(starts) > now) continue;    // ainda não começou
    out.push({
      site: 'kabum',
      code: cupom,
      discount: clean(c[4], 60),
      title: clean(c[5], 160),
      url: httpsUrl(c[6]) || 'https://www.kabum.com.br/hotsite/cupons/',
      conditions: clean(c[7], 1500),
      image_url: httpsUrl(c[0]),
      starts_at: starts,
      expires_at: expires
    });
  }
  return out;
}

async function kabum() {
  // A página aponta para a planilha; se a Kabum trocar de planilha, pega o endereço novo dela
  let sheet = KABUM_SHEET;
  try {
    const js = await download('https://www.kabum.com.br/hotsite/cupons/js/script.js', {timeout: 8000});
    const found = js.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/);
    if (found) sheet = found[1];
  } catch {
    // site da Kabum bloqueou ou caiu: segue com a planilha conhecida
  }
  return parseKabumSheet(await download(`https://docs.google.com/spreadsheets/d/${sheet}/gviz/tq?`));
}

// ── Pichau ──
export function parsePichau(html) {
  const text = html.replace(/\\"/g, '"');
  const seen = new Map();
  for (const m of text.matchAll(/\{"code":"[^"]{1,80}"[^{}]*"__typename":"PublicCoupon"\}/g)) {
    let obj;
    try {
      obj = JSON.parse(m[0]);
    } catch {
      continue;
    }
    if (obj.bucket && obj.bucket !== 'ACTIVE') continue; // "em breve" ainda não vale
    const cupom = code(obj.code);
    if (!cupom || cupom.length < 2 || seen.has(cupom)) continue;
    const percent = Number(obj.percent);
    seen.set(cupom, {
      site: 'pichau',
      code: cupom,
      discount: percent > 0 ? `${percent}% OFF` : null,
      title: obj.target_type === 'CATEGORY' ? 'em categorias selecionadas' : 'em produtos selecionados',
      url: `https://www.pichau.com.br/promocao/cupons/${encodeURIComponent(String(obj.code))}`,
      conditions: null,
      image_url: httpsUrl(obj.image),
      starts_at: null,
      expires_at: date(obj.valid_until)
    });
  }
  return [...seen.values()];
}

const pichau = async () => parsePichau(await download('https://www.pichau.com.br/promocao/cupons'));

// ── Magalu ──
export function parseMagalu(html) {
  const seen = new Map();
  const re = /<a[^>]*href="([^"]+)"[^>]*>\s*•?\s*([^<]{3,200})<\/a>\s*(?:<\/b>)?\s*(?:<br\s*\/?>\s*)*Use o cupom:\s*(?:<b>)?\s*([A-Za-z0-9]{3,40})/gi;
  for (const m of html.matchAll(re)) {
    const cupom = code(m[3]);
    if (seen.has(cupom)) continue;
    const label = clean(m[2], 200) || '';
    const off = label.match(/((?:até\s+)?(?:R\$\s*[\d.]+(?:,\d{2})?|\d{1,2}\s*%)\s*OFF)/i);
    const url = httpsUrl(m[1].startsWith('//') ? 'https:' + m[1] : m[1]);
    seen.set(cupom, {
      site: 'magalu',
      code: cupom,
      discount: off ? off[1].replace(/\s+/g, ' ') : null,
      title: clean(off ? label.replace(off[1], '') : label, 160),
      url: url && /(^|\.)magazineluiza\.com\.br$/.test(new URL(url).hostname) ? url : 'https://especiais.magazineluiza.com.br/cupom-de-desconto/',
      conditions: null,
      image_url: null,
      starts_at: null,
      expires_at: null
    });
  }
  return [...seen.values()];
}

const magalu = async () => parseMagalu(await download('https://especiais.magazineluiza.com.br/cupom-de-desconto/'));

export const SOURCES = {kabum, pichau, magalu};
export const SITE_LABELS = {
  kabum: 'KaBuM!', pichau: 'Pichau', magalu: 'Magalu', amazon: 'Amazon', shopee: 'Shopee', mercadolivre: 'Mercado Livre'
};

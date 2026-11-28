// Mesma regra de modelos do painel (js/affiliate.js → renderTemplate), usada pelo agendador.
const LABELS = {amazon: 'Amazon', shopee: 'Shopee', mercadolivre: 'Mercado Livre', magalu: 'Magalu', kabum: 'KaBuM!', pichau: 'Pichau'};

const brl = value => (value == null || value === '' || isNaN(value))
  ? ''
  : Number(value).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

const siteLabel = key => LABELS[key] || '';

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

export function pickHook(pct, random = Math.random) {
  const pool = pct >= 50 ? HOOKS.half : pct >= 30 ? HOOKS.big : pct > 0 ? HOOKS.mid : HOOKS.none;
  return pool[Math.floor(random() * pool.length) % pool.length];
}

// Tira do fim do título o nome da loja do afiliado que o Magalu cola (" - Magazine Fulano")
export const cleanTitle = title => String(title || '')
  .replace(/\s*[-–|]\s*Magazine\s?[\wÀ-ú]+\s*$/i, '')
  .replace(/\s+/g, ' ')
  .trim();

// Substitui {variaveis}. Linhas cuja variável ficou vazia somem (ex.: sem cupom).
// Trechos entre colchetes com variável, ex. "[ - *{desconto} OFF*]", somem sozinhos quando ela está vazia,
// sem levar o resto da linha junto.
export function renderTemplate(body, product, {random = Math.random} = {}) {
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

export const DEFAULT_TEMPLATE = '🔥 *{titulo}*\n\nDe ~{preco_antigo}~\n💰 Por *{preco}*\n📉 {desconto} OFF\n🏷️ Cupom: *{cupom}*\n\n👉 {link}';

// Mesma mensagem de cupom do painel (js/app.js → couponText)
export function couponText(c) {
  const store = LABELS[c.marketplace] || '';
  const lines = [
    `🎟️ *CUPOM ${store.toUpperCase()}*`,
    c.title ? `${c.title}` : '',
    '',
    `Código: *${c.code}*`,
    c.discount ? `💸 ${c.discount}` : '',
    c.min_purchase ? `🛒 Compra mínima: ${brl(c.min_purchase)}` : '',
    c.expires_at ? `⏰ Válido até ${new Date(c.expires_at + 'T12:00:00').toLocaleDateString('pt-BR', {timeZone: 'America/Sao_Paulo'})}` : '',
    c.url ? `\n👉 ${c.url}` : ''
  ];
  return lines.filter((l, i) => l !== '' || i === 2).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

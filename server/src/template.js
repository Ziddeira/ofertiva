// Mesma regra de modelos do painel (js/affiliate.js → renderTemplate), usada pelo agendador.
const LABELS = {amazon: 'Amazon', shopee: 'Shopee', mercadolivre: 'Mercado Livre', magalu: 'Magalu', kabum: 'KaBuM!', pichau: 'Pichau'};

const brl = value => (value == null || value === '' || isNaN(value))
  ? ''
  : Number(value).toLocaleString('pt-BR', {style: 'currency', currency: 'BRL'});

function discount(price, oldPrice) {
  if (!price || !oldPrice || Number(oldPrice) <= Number(price)) return '';
  return Math.round((1 - Number(price) / Number(oldPrice)) * 100) + '%';
}

export function renderTemplate(body, product) {
  const vars = {
    titulo: product.title || '',
    preco: brl(product.price),
    preco_antigo: brl(product.old_price),
    desconto: discount(product.price, product.old_price),
    cupom: product.coupon || '',
    link: product.affiliate_url || product.original_url || '',
    loja: LABELS[product.marketplace] || ''
  };
  return body
    .split('\n')
    .filter(line => ![...line.matchAll(/\{(\w+)\}/g)].some(m => m[1] in vars && !vars[m[1]]))
    .join('\n')
    .replace(/\{(\w+)\}/g, (all, key) => (key in vars ? vars[key] : all))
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

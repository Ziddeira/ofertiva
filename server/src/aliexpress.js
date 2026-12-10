// AliExpress Portals — API de afiliados (Open Platform, gateway /sync).
// Assinatura: HMAC-SHA256(App Secret, parâmetros em ordem alfabética "chave+valor" concatenados), hex maiúsculo.
import crypto from 'node:crypto';

const GATEWAY = 'https://api-sg.aliexpress.com/sync';

// Ordenações aceitas pelo aliexpress.affiliate.product.query
export const SORTS = {
  relevancia: null,
  vendidos: 'LAST_VOLUME_DESC',
  menor_preco: 'SALE_PRICE_ASC',
  maior_preco: 'SALE_PRICE_DESC',
  comissao: 'LAST_VOLUME_DESC'
};

export function sign(secret, params) {
  const base = Object.keys(params).sort().map(k => `${k}${params[k]}`).join('');
  return crypto.createHmac('sha256', secret).update(base, 'utf8').digest('hex').toUpperCase();
}

const fail = (message, status = 400) => Object.assign(new Error(message), {status});

function friendly(code, msg) {
  const c = String(code || '');
  if (/InvalidApiKey|InvalidAppKey|AppKey|app_key/i.test(c + msg)) return 'App Key do AliExpress inválido.';
  if (/IncompleteSignature|InvalidSignature|sign/i.test(c)) return 'App Secret do AliExpress inválido.';
  if (/AppCallLimited|Frequency|Limit/i.test(c + msg)) return 'Limite de consultas do AliExpress atingido. Tente em alguns minutos.';
  if (/InsufficientPermission|Permission|unauthorized/i.test(c + msg)) return 'Este app não tem acesso à API de afiliados do AliExpress. Confira se o app é do tipo Affiliates API e se já foi aprovado.';
  if (/tracking/i.test(msg)) return 'Tracking ID do AliExpress não encontrado. Confira o nome no Portals (menu Tracking ID).';
  return `AliExpress recusou (${msg || c || 'erro desconhecido'}).`;
}

async function call({appId, secret}, method, business) {
  const params = {
    app_key: appId,
    method,
    sign_method: 'sha256',
    timestamp: String(Date.now()),
    ...Object.fromEntries(Object.entries(business).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]))
  };
  params.sign = sign(secret, params);
  const response = await fetch(GATEWAY, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8'},
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(15000)
  });
  const json = await response.json().catch(() => null);
  if (!json) throw fail(`AliExpress respondeu HTTP ${response.status}.`, 502);
  const err = json.error_response || (json.code && json.code !== '0' && !json[`${method.replace(/\./g, '_')}_response`] ? json : null);
  if (err) throw fail(friendly(err.code, err.msg || err.message || err.sub_msg));
  const body = json[`${method.replace(/\./g, '_')}_response`];
  const result = body && body.resp_result;
  if (!result) throw fail('Resposta inesperada do AliExpress.', 502);
  if (Number(result.resp_code) !== 200) throw fail(friendly(result.resp_code, result.resp_msg));
  return result.result || {};
}

const num = v => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace('%', '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export async function searchProducts(cred, trackingId, {keyword, sort = 'relevancia', page = 1, limit = 24}) {
  const result = await call(cred, 'aliexpress.affiliate.product.query', {
    keywords: keyword,
    page_no: page,
    page_size: limit,
    sort: SORTS[sort] || null,
    target_currency: 'BRL',
    target_language: 'PT',
    ship_to_country: 'BR',
    tracking_id: trackingId,
    fields: 'product_id,product_title,product_main_image_url,target_sale_price,target_original_price,discount,commission_rate,lastest_volume,evaluate_rate,shop_name,promotion_link,product_detail_url'
  });
  const list = (result.products && result.products.product) || [];
  const total = Number(result.total_record_count || 0);
  return {
    hasNextPage: page * limit < total,
    items: list.map(p => {
      const price = num(p.target_sale_price ?? p.sale_price);
      const old = num(p.target_original_price ?? p.original_price);
      return {
        external_id: String(p.product_id),
        title: p.product_title,
        image_url: p.product_main_image_url,
        price,
        old_price: old && price && old > price ? old : null,
        discount_pct: num(p.discount) || null,
        commission_rate: num(p.commission_rate),
        sales: num(p.lastest_volume),
        shop_name: p.shop_name || null,
        original_url: p.product_detail_url || `https://pt.aliexpress.com/item/${p.product_id}.html`,
        affiliate_url: p.promotion_link || null
      };
    })
  };
}

// Converte links de produto em links de afiliado (s.click.aliexpress.com)
export async function links(cred, trackingId, urls) {
  const result = await call(cred, 'aliexpress.affiliate.link.generate', {
    promotion_link_type: 0,
    source_values: urls.join(','),
    tracking_id: trackingId
  });
  const list = (result.promotion_links && result.promotion_links.promotion_link) || [];
  return list.map(l => ({source: l.source_value, link: l.promotion_link})).filter(l => l.link);
}

export async function shortLink(cred, trackingId, url) {
  const [first] = await links(cred, trackingId, [url]);
  if (!first) throw fail('O AliExpress não gerou o link para esse produto (ele pode não participar do programa de afiliados).');
  return first.link;
}

// Teste barato para validar App Key, Secret e Tracking ID antes de salvar
export async function verify(cred, trackingId) {
  await searchProducts(cred, trackingId, {keyword: 'fone', limit: 1});
}

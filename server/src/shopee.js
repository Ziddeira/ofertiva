// Shopee Afiliados — Open API (GraphQL). Autenticação:
// Authorization: SHA256 Credential={AppId}, Timestamp={ts}, Signature=sha256(AppId + ts + corpo + Secret)
import crypto from 'node:crypto';

const ENDPOINT = 'https://open-api.affiliate.shopee.com.br/graphql';

// Ordenações aceitas pelo productOfferV2
export const SORTS = {relevancia: 1, vendidos: 2, maior_preco: 3, menor_preco: 4, comissao: 5};

async function call({appId, secret}, query, variables) {
  const body = JSON.stringify({query, variables});
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto.createHash('sha256').update(`${appId}${timestamp}${body}${secret}`).digest('hex');

  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`
    },
    body,
    signal: AbortSignal.timeout(15000)
  });
  const json = await response.json().catch(() => ({}));
  if (json.errors && json.errors.length) {
    const err = json.errors[0];
    const code = err.extensions && err.extensions.code;
    const friendly = {
      10020: 'App ID ou Secret da Shopee inválidos.',
      10030: 'Limite de consultas da Shopee atingido. Tente em alguns minutos.',
      10031: 'Sua conta de afiliado Shopee ainda não tem acesso a essa API.',
      10035: 'Este App ID não tem acesso à Open API de afiliados da Shopee. Confira o App ID ou solicite o acesso no painel da Shopee (menu Open API).'
    }[code];
    throw Object.assign(new Error(friendly || `Shopee: ${err.message || 'erro desconhecido'}`), {status: 400});
  }
  if (!response.ok) {
    throw Object.assign(new Error(`Shopee respondeu HTTP ${response.status}.`), {status: 502});
  }
  return json.data;
}

const toNumber = v => (v == null || v === '' ? null : Number(v));

export async function searchProducts(cred, {keyword, sort = 'relevancia', page = 1, limit = 24}) {
  const data = await call(cred, `
    query ($keyword: String, $sortType: Int, $page: Int, $limit: Int) {
      productOfferV2(keyword: $keyword, sortType: $sortType, page: $page, limit: $limit) {
        nodes {
          itemId productName imageUrl price priceMin priceMax priceDiscountRate
          commissionRate sales ratingStar shopName productLink offerLink
        }
        pageInfo { page limit hasNextPage }
      }
    }`, {keyword, sortType: SORTS[sort] || 1, page, limit});

  const result = data.productOfferV2 || {nodes: [], pageInfo: {}};
  return {
    hasNextPage: Boolean(result.pageInfo && result.pageInfo.hasNextPage),
    items: result.nodes.map(n => {
      const price = toNumber(n.priceMin ?? n.price);
      const discount = toNumber(n.priceDiscountRate) || 0;
      return {
        external_id: String(n.itemId),
        title: n.productName,
        image_url: n.imageUrl,
        price,
        old_price: discount > 0 && price ? Math.round((price / (1 - discount / 100)) * 100) / 100 : null,
        discount_pct: discount || null,
        commission_rate: toNumber(n.commissionRate),
        sales: toNumber(n.sales),
        rating: toNumber(n.ratingStar),
        shop_name: n.shopName,
        original_url: n.productLink,
        affiliate_url: n.offerLink
      };
    })
  };
}

export async function shortLink(cred, url, subId) {
  const data = await call(cred, `
    mutation ($url: String!, $subIds: [String]) {
      generateShortLink(input: {originUrl: $url, subIds: $subIds}) { shortLink }
    }`, {url, subIds: subId ? [subId] : []});
  return data.generateShortLink.shortLink;
}

// Teste barato para validar credenciais antes de salvar
export async function verify(cred) {
  await searchProducts(cred, {keyword: 'fone', limit: 1});
}

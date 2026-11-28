// Sites onde a extensão mostra cupons (e, nas quatro primeiras, captura produtos).
export const COUPON_SITES = {
  amazon: {label: 'Amazon', test: /(^|\.)amazon\.com\.br$/},
  magalu: {label: 'Magalu', test: /(^|\.)(magazineluiza|magazinevoce)\.com\.br$/},
  shopee: {label: 'Shopee', test: /(^|\.)shopee\.com\.br$/},
  mercadolivre: {label: 'Mercado Livre', test: /(^|\.)mercadolivre\.com\.br$/},
  kabum: {label: 'KaBuM!', test: /(^|\.)kabum\.com\.br$/},
  pichau: {label: 'Pichau', test: /(^|\.)pichau\.com\.br$/}
};

export function siteOf(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return Object.keys(COUPON_SITES).find(k => COUPON_SITES[k].test.test(host)) || null;
  } catch {
    return null;
  }
}

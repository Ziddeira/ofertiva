// Trechos reais das páginas das lojas (nov/2026), reduzidos, para testar os leitores.
export const kabumSheet = `/*O_o*/
google.visualization.Query.setResponse({"version":"0.6","reqId":"0","status":"ok","sig":"1","table":{"cols":[{"id":"A","label":"","type":"string"}],"rows":[` +
  `{"c":[{"v":"-"},{"v":"Data inicial"},{"v":"Data final"},{"v":"Cupom"},{"v":"Desconto"},{"v":"Condição"},{"v":"Link"},{"v":"IMPORTANTE"},{"v":"Não"}]},` +
  `{"c":[{"v":"https://images.kabum.com.br/produtos/fotos/747518/monitor.jpg"},{"v":"2026-10-26T08:00:00-03:00"},{"v":"2026-12-31T23:59:00-03:00"},{"v":"TONOKABUM"},{"v":"5% OFF"},{"v":"em produtos selecionados "},{"v":"https://www.kabum.com.br/"},{"v":"IMPORTANTE: Cupom válido para a PRIMEIRA COMPRA."},{"v":"Não"}]},` +
  `{"c":[{"v":"-"},{"v":"2026-11-28T11:00:00-03:00"},{"v":"2026-11-30T23:00:00-03:00"},{"v":"GUS12"},{"v":"12% OFF"},{"v":"em Monitores selecionados "},{"v":"https://www.kabum.com.br/promocao/GUS12"},{"v":"IMPORTANTE"},{"v":"Sim"}]},` +
  `{"c":[{"v":"-"},{"v":"2026-11-01T00:00:00-03:00"},{"v":"2026-11-10T23:00:00-03:00"},{"v":"VENCIDO10"},{"v":"10% OFF"},{"v":"em tudo"},{"v":"https://www.kabum.com.br/"},{"v":"x"},{"v":"Não"}]},` +
  `{"c":[{"v":"-"},{"v":"2026-12-05T00:00:00-03:00"},{"v":"2026-12-10T23:00:00-03:00"},{"v":"FUTURO"},{"v":"10% OFF"},{"v":"em tudo"},{"v":"https://www.kabum.com.br/"},{"v":"x"},{"v":"Não"}]},` +
  `{"c":[null,null,null,null,null,null,null,null,null]}` +
  `]}});`;

// No HTML da Pichau os dados vêm dentro de uma string JS, com aspas escapadas (\\")
const pichauJson = JSON.stringify({active: {items: [
  {code: 'ff10', percent: 10, tipo: 'OUTRO', image: 'https://media.pichau.com.br/media/catalog/product/a.jpg', valid_until: null, bucket: 'ACTIVE', target_type: 'SKU', __typename: 'PublicCoupon'},
  {code: 'PRUMO5OFF', percent: 5, tipo: 'CATEGORIA', image: null, valid_until: '2026-12-01T23:59:00-03:00', bucket: 'ACTIVE', target_type: 'CATEGORY', __typename: 'PublicCoupon'},
  {code: 'FF10', percent: 10, tipo: 'OUTRO', image: null, valid_until: null, bucket: 'ACTIVE', target_type: 'SKU', __typename: 'PublicCoupon'}
]}, upcoming: {items: [
  {code: 'NATAL20', percent: 20, tipo: 'OUTRO', image: null, valid_until: null, bucket: 'UPCOMING', target_type: 'SKU', __typename: 'PublicCoupon'}
]}});
export const pichauHtml = `<html><body><button aria-label="Copiar cupom ff10">ff10</button>` +
  `<script>self.__next_f.push([1,"1d:[\\"$\\",\\"$L29\\",null,${pichauJson.replace(/"/g, '\\"')}]"])</script></body></html>`;

export const magaluHtml = `<p data-css-s9bjzd="">Quer economizar?<br/><br/><b>Cupons de R$ 100, R$ 200 e R$ 350 OFF</b><br/><br/>` +
  `<b><a href="https://magazineluiza.com.br/selecao/lu100">• R$ 100 OFF em ofertas selecionadas</a></b><br/>Use o cupom: <b>LU100</b><br/><br/>` +
  `<b><a href="https://magazineluiza.com.br/selecao/lu350">• R$ 350 OFF em ofertas selecionadas</a></b><br/>Use o cupom: <b>LU350</b><br/><br/>` +
  `<b><a href="https://www.magazineluiza.com.br/selecao/tecno100200300">• R$ 100 OFF</a></b><br/><br/>` +
  `<b><a href="https://magazineluiza.com.br/selecao/pet10off">• 10% OFF em produtos PET</a></b><br/>Use o cupom: <b>PET10OFF</b><br/><br/>` +
  `<b><a href="https://golpe.example.com/x">• 50% OFF</a></b><br/>Use o cupom: <b>FORA</b></p>`;

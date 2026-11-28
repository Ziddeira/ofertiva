import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseKabumSheet, parseMagalu, parsePichau} from '../src/coupon-sources.js';
import {couponText} from '../src/template.js';
import {kabumSheet, magaluHtml, pichauHtml} from './fixtures.js';

const NOW = new Date('2026-11-28T15:00:00Z');

test('Kabum: só cupons que já começaram e ainda não acabaram', () => {
  const items = parseKabumSheet(kabumSheet, NOW);
  assert.deepEqual(items.map(i => i.code), ['TONOKABUM', 'GUS12']);
  const gus = items[1];
  assert.equal(gus.discount, '12% OFF');
  assert.equal(gus.title, 'em Monitores selecionados');
  assert.equal(gus.url, 'https://www.kabum.com.br/promocao/GUS12');
  assert.equal(gus.expires_at, '2026-12-01T02:00:00.000Z');
  assert.equal(items[0].image_url, 'https://images.kabum.com.br/produtos/fotos/747518/monitor.jpg');
});

test('Kabum: resposta estranha vira erro', () => {
  assert.throws(() => parseKabumSheet('<html>bloqueado</html>'));
});

test('Pichau: lê os cupons ativos, sem repetir e sem os "em breve"', () => {
  const items = parsePichau(pichauHtml);
  assert.deepEqual(items.map(i => i.code), ['FF10', 'PRUMO5OFF']);
  assert.equal(items[0].discount, '10% OFF');
  assert.equal(items[0].url, 'https://www.pichau.com.br/promocao/cupons/ff10');
  assert.equal(items[1].title, 'em categorias selecionadas');
  assert.ok(items[1].expires_at);
});

test('Magalu: código + desconto, e só links do próprio Magalu', () => {
  const items = parseMagalu(magaluHtml);
  assert.deepEqual(items.map(i => i.code), ['LU100', 'LU350', 'PET10OFF', 'FORA']);
  assert.equal(items[0].discount, 'R$ 100 OFF');
  assert.equal(items[0].title, 'em ofertas selecionadas');
  assert.equal(items[2].discount, '10% OFF');
  assert.equal(items[3].url, 'https://especiais.magazineluiza.com.br/cupom-de-desconto/');
});

test('Mensagem do cupom', () => {
  const text = couponText({marketplace: 'kabum', code: 'GUS12', title: 'em Monitores selecionados', discount: '12% OFF', expires_at: '2026-11-30', url: 'https://www.kabum.com.br/promocao/GUS12'});
  assert.equal(text, '🎟️ *CUPOM KABUM!*\nem Monitores selecionados\n\nCódigo: *GUS12*\n💸 12% OFF\n⏰ Válido até 30/11/2026\n\n👉 https://www.kabum.com.br/promocao/GUS12');
});

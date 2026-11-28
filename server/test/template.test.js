import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {cleanTitle, renderTemplate as render} from '../src/template.js';

// toLocaleString usa espaço não separável depois do R$
const renderTemplate = (...a) => render(...a).replace(/\u00a0/g, ' ');

// Carrega o js/affiliate.js do painel para garantir que painel e servidor montam a mesma mensagem
const sandbox = {window: {}, URL};
vm.runInNewContext(fs.readFileSync(new URL('../../js/affiliate.js', import.meta.url), 'utf8'), sandbox);
const AF = sandbox.window.OfertivaAffiliate;
const fixed = {random: () => 0};

const RACK = {title: 'Bancada Rack Para TV até 55 Polegadas Marrom Frost Caemmun - Bancada de Cozinha - Magazine Vemdeprecobaixoo',
  price: 306.58, old_price: 668.33, marketplace: 'magalu', affiliate_url: 'https://www.magazinevoce.com.br/magazinevemdeprecobaixoo/p/cgf0b17166/'};
const MONITOR = {title: 'Monitor Gamer Curvo AOC AGON G4Z 27" 300Hz 0,3ms HDR10 Base Ajustável C27G4Z/P Preto',
  price: 1149, marketplace: 'mercadolivre', affiliate_url: 'https://meli.la/1hZq6uH', free_shipping: true};
const CUPOM = {title: 'Fone JBL', price: 199.9, old_price: 249.9, coupon: 'FONE10', marketplace: 'amazon', affiliate_url: 'https://amzn.to/x'};

test('painel e servidor geram exatamente a mesma mensagem em todos os modelos prontos', () => {
  assert.ok(AF.TEMPLATE_PRESETS.length >= 6);
  for (const preset of AF.TEMPLATE_PRESETS) {
    for (const p of [RACK, MONITOR, CUPOM, {title: 'Sem nada', price: 10, original_url: 'https://a.b'}]) {
      assert.equal(AF.renderTemplate(preset.body, p, fixed), render(preset.body, p, fixed), `${preset.key} / ${p.title}`);
    }
  }
});

test('exemplo 1 do Zidd: preço riscado, desconto na mesma linha e sem o nome da loja no título', () => {
  const body = AF.TEMPLATE_PRESETS.find(t => t.key === 'relampago').body;
  assert.equal(renderTemplate(body, RACK, fixed),
    '*🤯 METADE DO PREÇO!*\n\n🔥 *Bancada Rack Para TV até 55 Polegadas Marrom Frost Caemmun - Bancada de Cozinha*\n\n' +
    '💸 De ~R$ 668,33~\n✅ Por *R$ 306,58* - *54% OFF*\n\n🛒 *Garanta o seu antes que acabe:*\nhttps://www.magazinevoce.com.br/magazinevemdeprecobaixoo/p/cgf0b17166/');
});

test('exemplo 2 do Zidd: sem desconto o preço continua aparecendo, com frete grátis', () => {
  const body = AF.TEMPLATE_PRESETS.find(t => t.key === 'direto').body;
  assert.equal(renderTemplate(body, MONITOR, fixed),
    '🔥 *Monitor Gamer Curvo AOC AGON G4Z 27" 300Hz 0,3ms HDR10 Base Ajustável C27G4Z/P Preto*\n\n✅ Por *R$ 1.149,00*\n\n' +
    '🚚 Frete grátis\n\n🛒 *Garanta o seu antes que acabe:*\nhttps://meli.la/1hZq6uH');
});

test('chamada respeita o desconto real', () => {
  const hooks = n => new Set(Array.from({length: 40}, (_, i) => AF.pickHook(n, () => i / 40)));
  assert.ok([...hooks(20)].every(h => !/METADE|50%/.test(h)));
  assert.ok([...hooks(0)].every(h => !/PREÇO CAIU|BAIXOU/.test(h)));
  assert.ok([...hooks(60)].some(h => /METADE/.test(h)));
});

test('modelos antigos continuam iguais', () => {
  const old = '🔥 *{titulo}*\n\nDe ~{preco_antigo}~\n💰 Por *{preco}*\n📉 {desconto} OFF\n🏷️ Cupom: *{cupom}*\n\n👉 {link}';
  assert.equal(renderTemplate(old, CUPOM), '🔥 *Fone JBL*\n\nDe ~R$ 249,90~\n💰 Por *R$ 199,90*\n📉 20% OFF\n🏷️ Cupom: *FONE10*\n\n👉 https://amzn.to/x');
});

test('limpa só o sufixo de loja do Magalu', () => {
  assert.equal(cleanTitle('Geladeira Brastemp - Magazine Ofertasdaju'), 'Geladeira Brastemp');
  assert.equal(cleanTitle('Smart TV 50" - Preto'), 'Smart TV 50" - Preto');
});

test('sorteio de modelo não repete o anterior', async () => {
  process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x';
  const {chooseTemplate} = await import('../src/scheduler.js');
  const ts = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  for (let i = 0; i < 30; i += 1) assert.notEqual(chooseTemplate(ts, 'b', () => i / 30).id, 'b');
  assert.equal(chooseTemplate([{id: 'a'}], 'a').id, 'a');
  assert.equal(chooseTemplate([], 'a'), null);
});

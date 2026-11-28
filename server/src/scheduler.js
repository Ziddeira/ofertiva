// Agendador das campanhas: a cada 30 s, publica o próximo produto da fila de cada campanha ativa,
// respeitando dias da semana, janela de horário (no fuso da campanha) e intervalo entre envios.
import {db, must} from './db.js';
import {sendToDestinations, sessionStatus} from './whatsapp.js';
import {DEFAULT_TEMPLATE, couponText, renderTemplate} from './template.js';
import {runDueBots} from './bots.js';
import {CAPTURE_EVERY_MS, captureAll, todaySp} from './coupons.js';

const TICK_MS = 30000;
const WEEKDAYS = {Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6};
let running = false;

function localNow(timezone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timezone || 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return {day: WEEKDAYS[parts.weekday], minutes: Number(parts.hour) * 60 + Number(parts.minute)};
}

const toMinutes = time => {
  const [h, m] = String(time).split(':').map(Number);
  return h * 60 + (m || 0);
};

export function isInsideWindow(campaign) {
  const {day, minutes} = localNow(campaign.timezone);
  if (!campaign.days.includes(day)) return false;
  const start = toMinutes(campaign.window_start);
  const end = toMinutes(campaign.window_end);
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end; // janela que vira a noite
}

async function processCampaign(campaign) {
  if (!isInsideWindow(campaign)) return;
  if (campaign.last_sent_at && Date.now() - new Date(campaign.last_sent_at).getTime() < campaign.interval_minutes * 60000) return;

  const links = must(await db.from('campaign_destinations')
    .select('destination_id, destinations (id, instance_id, channel)').eq('campaign_id', campaign.id));
  const destinations = links.map(l => l.destinations).filter(d => d && d.channel === 'whatsapp');
  if (!destinations.length) return;
  // Sem WhatsApp conectado não consome a fila: espera reconectar
  if (!destinations.some(d => sessionStatus(d.instance_id) === 'connected')) return;

  const [item] = must(await db.from('campaign_queue')
    .select('id, product_id, coupon_id, products (*), coupons (*)').eq('campaign_id', campaign.id).eq('status', 'pending')
    .order('position', {ascending: true}).limit(1));
  if (!item || (!item.products && !item.coupons)) return;

  // Cupom vencido ou retirado pela loja não é publicado: sai da fila e o próximo vai no ciclo seguinte
  if (item.coupons && (!item.coupons.active || (item.coupons.expires_at && item.coupons.expires_at < todaySp()))) {
    must(await db.from('campaign_queue').update({status: 'removed', error: 'Cupom vencido ou retirado pela loja.'}).eq('id', item.id));
    return;
  }

  // Reserva o item (evita envio duplo se dois ciclos se cruzarem)
  const claimed = must(await db.from('campaign_queue').update({status: 'sending'})
    .eq('id', item.id).eq('status', 'pending').select('id'));
  if (!claimed.length) return;

  let text;
  if (item.coupons) {
    text = couponText(item.coupons);
  } else {
    let body = DEFAULT_TEMPLATE;
    const templateQuery = campaign.template_id
      ? db.from('message_templates').select('body').eq('id', campaign.template_id).limit(1)
      : db.from('message_templates').select('body').eq('store_id', campaign.store_id).eq('is_default', true).limit(1);
    const [template] = must(await templateQuery);
    if (template) body = template.body;
    text = renderTemplate(body, item.products);
  }
  let status = 'failed';
  let error = null;
  try {
    const out = await sendToDestinations(campaign.user_id, {
      destinationIds: destinations.map(d => d.id),
      text,
      imageUrl: item.products ? item.products.image_url : null,
      productId: item.product_id || null,
      campaignId: campaign.id
    });
    const sent = out.results.filter(r => r.status === 'sent').length;
    status = sent > 0 ? 'sent' : 'failed';
    if (!sent) error = (out.results[0] && out.results[0].error) || 'Nenhum grupo recebeu.';
  } catch (err) {
    error = err.message;
  }

  must(await db.from('campaign_queue').update({
    status, error, sent_at: status === 'sent' ? new Date().toISOString() : null
  }).eq('id', item.id));
  must(await db.from('campaigns').update({last_sent_at: new Date().toISOString()}).eq('id', campaign.id));
  console.log(`[campanha] ${campaign.id} → ${status}${error ? ': ' + error : ''}`);
}

const BOTS_EVERY_MS = 5 * 60000;
let lastBotsCheck = 0;
// Primeira captura de cupons 1 min depois de ligar; depois a cada 3 h
let lastCapture = Date.now() - CAPTURE_EVERY_MS + 60000;

async function tick() {
  if (running) return;
  running = true;
  try {
    // Bots por nicho: confere a cada 5 min se algum precisa rodar
    if (Date.now() - lastBotsCheck >= BOTS_EVERY_MS) {
      lastBotsCheck = Date.now();
      await runDueBots().catch(err => console.error('[bots]', err.message));
    }
    // Cupons das lojas: roda em paralelo para não atrasar as campanhas
    if (Date.now() - lastCapture >= CAPTURE_EVERY_MS) {
      lastCapture = Date.now();
      captureAll().catch(err => console.error('[cupons]', err.message));
    }
    const campaigns = must(await db.from('campaigns').select('*').eq('active', true));
    for (const campaign of campaigns) {
      await processCampaign(campaign).catch(err => console.error('[campanha]', campaign.id, err.message));
    }
  } catch (err) {
    console.error('[agendador]', err.message);
  } finally {
    running = false;
  }
}

export function startScheduler() {
  // Itens que ficaram "sending" num reinício voltam para a fila
  db.from('campaign_queue').update({status: 'pending'}).eq('status', 'sending')
    .then(() => console.log('Agendador de campanhas ligado (a cada 30 s).'));
  setInterval(tick, TICK_MS);
  setTimeout(tick, 5000);
}

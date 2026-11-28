// Telegram: o usuário cria um bot no @BotFather, cola o token e coloca o bot como administrador dos canais/grupos.
// O servidor descobre esses canais (getUpdates) e publica as ofertas pela API oficial (Bot API).
import {db, must} from './db.js';
import {decrypt, encrypt} from './vault.js';

const API = 'https://api.telegram.org';
const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,50}$/;
const tokens = new Map(); // telegram_bots.id → token (evita descriptografar a cada envio)

const fail = (status, message) => Object.assign(new Error(message), {status});

// Erros da API em português (a descrição original fica no fim, para diagnóstico)
function friendly(method, out) {
  const d = String(out.description || '');
  if (out.error_code === 401 || (out.error_code === 404 && method === 'getMe')) return 'Token inválido. Copie de novo o token que o @BotFather enviou.';
  if (/bot was kicked|bot is not a member|chat not found/i.test(d)) return 'O bot não está mais neste canal/grupo. Adicione-o de novo.';
  if (/not enough rights|have no rights|need administrator rights/i.test(d)) return 'O bot precisa ser administrador com permissão para publicar.';
  if (/terminated by other getUpdates|webhook is active/i.test(d)) return 'Este bot está sendo usado por outro sistema. Crie um bot só para a Ofertiva.';
  return `Telegram recusou (${d || 'erro ' + out.error_code}).`;
}

async function call(token, method, params, {form} = {}) {
  const init = form
    ? {method: 'POST', body: form}
    : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(params || {})};
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetch(`${API}/bot${token}/${method}`, {...init, signal: AbortSignal.timeout(20000)});
    const out = await res.json().catch(() => ({ok: false, description: `HTTP ${res.status}`}));
    if (out.ok) return out.result;
    const wait = out.parameters && out.parameters.retry_after;
    if (out.error_code === 429 && wait && wait <= 10 && attempt === 0) {
      await new Promise(r => setTimeout(r, wait * 1000));
      continue;
    }
    throw Object.assign(fail(out.error_code === 401 ? 400 : 409, friendly(method, out)), {tg: out});
  }
  throw fail(409, 'Telegram ocupado. Tente de novo em instantes.');
}

// ── Conexão do bot ──

export async function botStatus(storeId) {
  const [bot] = must(await db.from('telegram_bots').select('id, username, created_at').eq('store_id', storeId).limit(1));
  return bot || null;
}

export async function connectBot(userId, storeId, rawToken) {
  const token = String(rawToken || '').trim();
  if (!TOKEN_RE.test(token)) throw fail(400, 'Token inválido. Ele tem o formato 123456789:ABC… e vem do @BotFather.');
  const me = await call(token, 'getMe');
  if (!me.is_bot) throw fail(400, 'Esse token não é de um bot.');
  // Sem webhook, o servidor consegue ler as entradas do bot em canais (getUpdates)
  await call(token, 'deleteWebhook', {drop_pending_updates: false});

  const [old] = must(await db.from('telegram_bots').select('id, bot_id').eq('store_id', storeId).limit(1));
  if (old && Number(old.bot_id) !== me.id) {
    must(await db.from('telegram_bots').delete().eq('id', old.id)); // outro bot: canais do anterior saem junto
  }
  const [row] = must(await db.from('telegram_bots').upsert({
    user_id: userId, store_id: storeId, bot_id: me.id, username: me.username, token_enc: encrypt(token),
    ...(old && Number(old.bot_id) === me.id ? {} : {update_offset: 0})
  }, {onConflict: 'store_id'}).select('id, username'));
  tokens.set(row.id, token);
  const found = await syncChats(storeId).catch(() => ({count: 0}));
  return {username: row.username, chats: found.count};
}

export async function disconnectBot(storeId) {
  const [bot] = must(await db.from('telegram_bots').select('id').eq('store_id', storeId).limit(1));
  if (!bot) return;
  tokens.delete(bot.id);
  must(await db.from('telegram_bots').delete().eq('id', bot.id)); // destinos do Telegram saem em cascata
}

async function loadBot(storeId) {
  const [bot] = must(await db.from('telegram_bots').select('*').eq('store_id', storeId).limit(1));
  if (!bot) throw fail(409, 'Conecte o bot do Telegram primeiro.');
  if (!tokens.has(bot.id)) tokens.set(bot.id, decrypt(bot.token_enc));
  return {...bot, token: tokens.get(bot.id)};
}

async function tokenFor(botRowId) {
  if (!tokens.has(botRowId)) {
    const [bot] = must(await db.from('telegram_bots').select('token_enc').eq('id', botRowId).limit(1));
    if (!bot) throw new Error('Bot do Telegram desconectado.');
    tokens.set(botRowId, decrypt(bot.token_enc));
  }
  return tokens.get(botRowId);
}

// ── Canais e grupos ──

const CHAT_TYPES = new Set(['channel', 'group', 'supergroup']);
const TYPE_LABEL = {channel: 'Canal', group: 'Grupo', supergroup: 'Grupo'};

function canPost(chat, member) {
  if (!member) return false;
  if (chat.type === 'channel') return member.status === 'administrator' && member.can_post_messages !== false;
  if (member.status === 'administrator' || member.status === 'creator') return true;
  if (member.status === 'member') return true;
  return member.status === 'restricted' && member.can_send_messages !== false;
}

async function saveChat(bot, chat) {
  const externalId = String(chat.id);
  const name = (chat.title || chat.username || 'Sem nome').slice(0, 200);
  const [existing] = must(await db.from('destinations').select('id').eq('store_id', bot.store_id)
    .eq('channel', 'telegram').eq('external_id', externalId).limit(1));
  if (existing) {
    must(await db.from('destinations').update({name, telegram_bot_id: bot.id}).eq('id', existing.id));
    return existing.id;
  }
  const [row] = must(await db.from('destinations').insert({
    user_id: bot.user_id, store_id: bot.store_id, channel: 'telegram', external_id: externalId,
    name, telegram_bot_id: bot.id, active: true
  }).select('id'));
  return row.id;
}

async function removeChat(bot, chatId) {
  must(await db.from('destinations').delete().eq('store_id', bot.store_id)
    .eq('channel', 'telegram').eq('external_id', String(chatId)));
}

// Lê as entradas/saídas do bot em canais e grupos desde a última leitura (o Telegram guarda por 24 h)
export async function syncChats(storeId) {
  const bot = await loadBot(storeId);
  let offset = Number(bot.update_offset) || 0;
  let changes = 0;
  for (let round = 0; round < 10; round += 1) {
    const updates = await call(bot.token, 'getUpdates', {offset, limit: 100, timeout: 0, allowed_updates: ['my_chat_member']});
    if (!updates.length) break;
    for (const u of updates) {
      offset = u.update_id + 1;
      const ev = u.my_chat_member;
      if (!ev || !CHAT_TYPES.has(ev.chat.type)) continue;
      if (canPost(ev.chat, ev.new_chat_member)) await saveChat(bot, ev.chat);
      else await removeChat(bot, ev.chat.id);
      changes += 1;
    }
    if (updates.length < 100) break;
  }
  if (offset !== Number(bot.update_offset)) {
    must(await db.from('telegram_bots').update({update_offset: offset}).eq('id', bot.id));
  }
  const count = must(await db.from('destinations').select('id').eq('store_id', storeId).eq('channel', 'telegram')).length;
  return {count, changes};
}

// Adiciona um canal pelo @nome, link t.me ou ID (para canais em que o bot entrou há mais de 24 h)
export async function addChat(storeId, ref) {
  const bot = await loadBot(storeId);
  let id = String(ref || '').trim()
    .replace(/^https?:\/\/(www\.)?(t|telegram)\.me\//i, '@').replace(/\/.*$/, '');
  if (/^[A-Za-z][\w]{3,}$/.test(id)) id = '@' + id;
  if (!/^@[A-Za-z][\w]{3,}$|^-?\d{5,20}$/.test(id)) {
    throw fail(400, 'Informe o @ do canal (ex.: @meucanal), o link t.me/meucanal ou o ID numérico.');
  }
  const chat = await call(bot.token, 'getChat', {chat_id: id}).catch(err => {
    throw fail(409, /chat not found/i.test(err.tg?.description || '') ? 'Canal não encontrado. Confira o @ e se o bot já foi adicionado nele.' : err.message);
  });
  if (!CHAT_TYPES.has(chat.type)) throw fail(400, 'Esse endereço não é de um canal ou grupo.');
  const member = await call(bot.token, 'getChatMember', {chat_id: chat.id, user_id: Number(bot.bot_id)}).catch(() => null);
  if (!canPost(chat, member)) {
    throw fail(409, chat.type === 'channel'
      ? `O @${bot.username} precisa ser administrador do canal com permissão para publicar.`
      : `Adicione o @${bot.username} ao grupo (de preferência como administrador).`);
  }
  await saveChat(bot, chat);
  return {name: chat.title, type: TYPE_LABEL[chat.type]};
}

// ── Envio ──

const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Converte a formatação do WhatsApp (*negrito*, _itálico_, ~riscado~, ```mono```) para HTML do Telegram,
// sem mexer dentro dos links
export function toTelegramHtml(text) {
  const parts = String(text || '').split(/(https?:\/\/[^\s<>"']+)/g);
  return parts.map((part, i) => {
    if (i % 2 === 1) return escHtml(part);
    return escHtml(part)
      .replace(/```([\s\S]+?)```/g, '<code>$1</code>')
      .replace(/(^|[\s(])\*([^*\n]+?)\*(?=$|[\s).,!?:;])/gm, '$1<b>$2</b>')
      .replace(/(^|[\s(])_([^_\n]+?)_(?=$|[\s).,!?:;])/gm, '$1<i>$2</i>')
      .replace(/(^|[\s(])~([^~\n]+?)~(?=$|[\s).,!?:;])/gm, '$1<s>$2</s>');
  }).join('');
}

const CAPTION_MAX = 1024;

// Publica em um destino do Telegram. image = Buffer (opcional)
export async function sendTo(dest, text, image) {
  const token = await tokenFor(dest.telegram_bot_id);
  const html = toTelegramHtml(text);
  const post = async chatId => {
    if (image) {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('photo', new Blob([image]), 'oferta.jpg');
      if (html.length <= CAPTION_MAX) {
        form.append('caption', html);
        form.append('parse_mode', 'HTML');
        return call(token, 'sendPhoto', null, {form});
      }
      await call(token, 'sendPhoto', null, {form});
    }
    return call(token, 'sendMessage', {chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: {is_disabled: !!image}});
  };
  try {
    await post(dest.external_id);
  } catch (err) {
    // Grupo virou supergrupo: o Telegram informa o novo ID
    const moved = err.tg && err.tg.parameters && err.tg.parameters.migrate_to_chat_id;
    if (!moved) throw err;
    must(await db.from('destinations').update({external_id: String(moved)}).eq('id', dest.id));
    await post(String(moved));
  }
}

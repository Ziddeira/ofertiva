// Gerencia as conexões de WhatsApp (uma por instância), sincroniza grupos e envia mensagens.
import makeWASocket, {Browsers, DisconnectReason, fetchLatestBaileysVersion} from 'baileys';
import pino from 'pino';
import {db, must} from './db.js';
import {hasSavedSession, useSupabaseAuthState} from './auth-state.js';
import {fetchImage} from './safe-fetch.js';
import {onIncoming} from './mirror.js';
import * as telegram from './telegram.js';
import * as tracking from './tracking.js';

const logger = pino({level: process.env.BAILEYS_LOG_LEVEL || 'silent'});
const MAX_QR_ROUNDS = 6; // ~2 minutos esperando a leitura do QR
const sessions = new Map(); // instanceId -> {sock, status, instance, qrRounds, stopping}

let waVersion;
async function getVersion() {
  if (!waVersion) {
    try {
      waVersion = (await fetchLatestBaileysVersion()).version;
    } catch {
      waVersion = undefined; // Baileys usa a versão embutida
    }
  }
  return waVersion;
}

async function setInstance(id, patch) {
  must(await db.from('whatsapp_instances').update(patch).eq('id', id));
}

export function sessionStatus(id) {
  return sessions.get(id)?.status || 'disconnected';
}

export function activeSessions() {
  return sessions.size;
}

export async function startSession(instance, attempt = 0) {
  const current = sessions.get(instance.id);
  if (current && !current.stopping) {
    return current.status;
  }

  const {state, saveCreds, clear} = await useSupabaseAuthState(instance.id);
  const sock = makeWASocket({
    version: await getVersion(),
    auth: state,
    logger,
    browser: Browsers.ubuntu('Ofertiva'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false
  });

  const session = {sock, status: 'connecting', instance, qrRounds: 0, stopping: false};
  sessions.set(instance.id, session);
  await setInstance(instance.id, {status: 'connecting'});

  sock.ev.on('creds.update', saveCreds);

  // Espelhamento: mensagens novas dos grupos de origem
  sock.ev.on('messages.upsert', ({messages, type}) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      onIncoming(instance.id, sock, msg, sendToDestinations).catch(err => console.error('[espelho]', err.message));
    }
  });

  sock.ev.on('connection.update', async update => {
    const {connection, lastDisconnect, qr} = update;
    try {
      if (qr) {
        session.qrRounds += 1;
        if (session.qrRounds > MAX_QR_ROUNDS) {
          // Ninguém leu o QR: desiste para não ficar gerando QR para sempre
          session.stopping = true;
          sock.end(undefined);
          sessions.delete(instance.id);
          await clear();
          await setInstance(instance.id, {status: 'disconnected', qr_code: null});
          return;
        }
        session.status = 'qr';
        await setInstance(instance.id, {status: 'qr', qr_code: qr});
      }

      if (connection === 'open') {
        session.status = 'connected';
        const phone = (sock.user?.id || '').split(':')[0].split('@')[0] || null;
        await setInstance(instance.id, {
          status: 'connected', qr_code: null, phone, last_seen_at: new Date().toISOString()
        });
        syncGroups(instance.id).catch(err => console.error('[grupos]', instance.id, err.message));
      }

      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        sessions.delete(instance.id);
        if (session.stopping) return;

        if (code === DisconnectReason.loggedOut) {
          // Desconectado pelo celular (Aparelhos conectados → Sair)
          await clear();
          await setInstance(instance.id, {status: 'disconnected', qr_code: null});
          return;
        }
        // Reinício pedido pelo WhatsApp (ex.: logo após ler o QR) ou queda de rede: reconecta
        const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5));
        await setInstance(instance.id, {status: 'connecting'});
        setTimeout(() => {
          startSession(instance, code === DisconnectReason.restartRequired ? 0 : attempt + 1)
            .catch(err => console.error('[reconexão]', instance.id, err.message));
        }, code === DisconnectReason.restartRequired ? 0 : delay);
      }
    } catch (err) {
      console.error('[conexão]', instance.id, err.message);
    }
  });

  return session.status;
}

export async function stopSession(instanceId, {logout}) {
  const session = sessions.get(instanceId);
  if (session) {
    session.stopping = true;
    try {
      if (logout) {
        await session.sock.logout();
      } else {
        session.sock.end(undefined);
      }
    } catch {
      // a conexão pode já ter caído
    }
    sessions.delete(instanceId);
  }
  if (logout) {
    must(await db.from('whatsapp_auth').delete().eq('instance_id', instanceId));
    await setInstance(instanceId, {status: 'disconnected', qr_code: null, phone: null});
  }
}

// Lê os grupos do número conectado e grava como destinos da loja
export async function syncGroups(instanceId) {
  const session = sessions.get(instanceId);
  if (!session || session.status !== 'connected') {
    throw Object.assign(new Error('WhatsApp não está conectado.'), {status: 409});
  }
  const {sock} = session;
  // Lê o dono atual no banco (a conexão pode ter sido transferida de conta/loja)
  const [instance] = must(await db.from('whatsapp_instances').select('id, user_id, store_id').eq('id', instanceId).limit(1));
  if (!instance) throw Object.assign(new Error('Conexão não encontrada.'), {status: 404});
  session.instance = {...session.instance, ...instance};
  const groups = Object.values(await sock.groupFetchAllParticipating());
  const rows = groups.map(g => ({
    user_id: instance.user_id,
    store_id: instance.store_id,
    channel: 'whatsapp',
    instance_id: instance.id,
    external_id: g.id,
    name: (g.subject || 'Grupo sem nome').slice(0, 200)
  }));
  for (let i = 0; i < rows.length; i += 200) {
    must(await db.from('destinations').upsert(rows.slice(i, i + 200), {onConflict: 'store_id,channel,external_id'}));
  }
  return rows.length;
}

// Landing pages: número de membros e link de convite de um grupo (o número precisa ser admin para o convite)
export async function groupInvite(instanceId, jid) {
  const session = sessions.get(instanceId);
  if (!session || session.status !== 'connected') throw new Error('WhatsApp desconectado.');
  const meta = await session.sock.groupMetadata(jid);
  let code = null;
  try {
    code = await session.sock.groupInviteCode(jid);
  } catch {
    code = null;
  }
  return {
    members: Array.isArray(meta.participants) ? meta.participants.length : null,
    inviteUrl: code ? `https://chat.whatsapp.com/${code}` : null
  };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Envia texto (com imagem opcional) para destinos do usuário (grupos do WhatsApp e canais do Telegram),
// com pausa entre grupos do WhatsApp
export async function sendToDestinations(userId, {destinationIds, text, imageUrl, imageBuffer, productId, campaignId, mirrorId}) {
  const destinations = must(await db.from('destinations')
    .select('id, name, external_id, channel, instance_id, telegram_bot_id, user_id, store_id')
    .in('id', destinationIds).eq('user_id', userId));

  let image = imageBuffer || null;
  let imageError = null;
  if (!image && imageUrl) {
    try {
      image = await fetchImage(imageUrl);
    } catch (err) {
      imageError = err.message;
    }
  }

  const results = [];
  for (const [index, dest] of destinations.entries()) {
    let status = 'sent';
    let error = null;
    // Links curtos por grupo/canal (Relatórios); se der erro, publica com os links originais
    const body = await tracking.trackText(text, {
      userId, storeId: dest.store_id, destinationId: dest.id, productId, campaignId, mirrorId
    }).catch(err => {
      console.error('[links]', err.message);
      return text;
    });
    try {
      if (dest.channel === 'telegram') {
        await telegram.sendTo(dest, body, image);
      } else {
        const session = sessions.get(dest.instance_id);
        if (!session || session.status !== 'connected') {
          throw new Error('WhatsApp desconectado.');
        }
        const content = image ? {image, caption: body} : {text: body};
        await session.sock.sendMessage(dest.external_id, content);
      }
    } catch (err) {
      status = 'failed';
      error = (err.message || 'Falha no envio').slice(0, 500);
    }

    results.push({destination_id: dest.id, name: dest.name, status, error});
    must(await db.from('queue_items').insert({
      user_id: userId,
      store_id: dest.store_id,
      campaign_id: campaignId || null,
      mirror_id: mirrorId || null,
      product_id: productId || null,
      destination_id: dest.id,
      status,
      error,
      message: text.slice(0, 4000),
      scheduled_at: new Date().toISOString(),
      sent_at: status === 'sent' ? new Date().toISOString() : null
    }));

    // Evita disparos em rajada no WhatsApp; o Telegram aceita envios seguidos
    if (dest.channel === 'whatsapp' && destinations.slice(index + 1).some(d => d.channel === 'whatsapp')) {
      await sleep(2500 + Math.random() * 3000);
    } else if (index < destinations.length - 1) {
      await sleep(400);
    }
  }

  const missing = destinationIds.filter(id => !destinations.some(d => d.id === id));
  return {results, missing, imageError};
}

// Ao subir o servidor, reabre as sessões que já estavam conectadas
export async function restoreSessions() {
  const instances = must(await db.from('whatsapp_instances')
    .select('*').in('status', ['connected', 'connecting', 'qr']));
  let restored = 0;
  for (const instance of instances) {
    if (await hasSavedSession(instance.id) && instance.phone) {
      await startSession(instance).catch(err => console.error('[restaurar]', instance.id, err.message));
      restored += 1;
    } else {
      await setInstance(instance.id, {status: 'disconnected', qr_code: null});
    }
  }
  return restored;
}

export function closeAll() {
  for (const session of sessions.values()) {
    session.stopping = true;
    try {
      session.sock.end(undefined);
    } catch {
      // ignora
    }
  }
  sessions.clear();
}

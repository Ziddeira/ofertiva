// Cofre de credenciais: criptografa segredos (ex.: Secret da Shopee) com AES-256-GCM antes de gravar no banco.
// A chave vem de ENCRYPTION_KEY (32 bytes em base64) e só existe no servidor.
import crypto from 'node:crypto';
import {db, must} from './db.js';

function key() {
  const raw = process.env.ENCRYPTION_KEY || '';
  const buf = Buffer.from(raw, 'base64');
  if (buf.length !== 32) {
    throw Object.assign(new Error('Servidor sem ENCRYPTION_KEY configurada.'), {status: 503});
  }
  return buf;
}

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function decrypt(payload) {
  const [version, iv, tag, data] = String(payload).split('.');
  if (version !== 'v1') throw new Error('Formato de segredo desconhecido.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

export async function saveCredential({userId, storeId, marketplace, appId, secret}) {
  must(await db.from('affiliate_secrets').upsert({
    user_id: userId,
    store_id: storeId,
    marketplace,
    app_id: appId,
    secret_enc: encrypt(secret),
    verified_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }));
}

export async function loadCredential(storeId, marketplace) {
  const rows = must(await db.from('affiliate_secrets').select('app_id, secret_enc, verified_at, user_id')
    .eq('store_id', storeId).eq('marketplace', marketplace).limit(1));
  if (!rows.length) return null;
  return {appId: rows[0].app_id, secret: decrypt(rows[0].secret_enc), verifiedAt: rows[0].verified_at, userId: rows[0].user_id};
}

export async function credentialStatus(storeId) {
  const rows = must(await db.from('affiliate_secrets').select('marketplace, app_id, verified_at').eq('store_id', storeId));
  return Object.fromEntries(rows.map(r => [r.marketplace, {appId: r.app_id, verifiedAt: r.verified_at}]));
}

export async function deleteCredential(storeId, marketplace) {
  must(await db.from('affiliate_secrets').delete().eq('store_id', storeId).eq('marketplace', marketplace));
}

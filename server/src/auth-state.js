// Estado de autenticação do Baileys guardado no Postgres (tabela whatsapp_auth),
// para a sessão sobreviver a reinícios e deploys no Railway.
import {BufferJSON, initAuthCreds, proto} from 'baileys';
import {db, must} from './db.js';

const encode = value => JSON.parse(JSON.stringify(value, BufferJSON.replacer));
const decode = value => JSON.parse(JSON.stringify(value), BufferJSON.reviver);

export async function useSupabaseAuthState(instanceId) {
  const read = async key => {
    const rows = must(await db.from('whatsapp_auth').select('value')
      .eq('instance_id', instanceId).eq('key', key).limit(1));
    return rows.length ? decode(rows[0].value) : null;
  };

  const write = async (key, value) => {
    must(await db.from('whatsapp_auth').upsert({
      instance_id: instanceId, key, value: encode(value), updated_at: new Date().toISOString()
    }));
  };

  const remove = async keys => {
    if (!keys.length) return;
    must(await db.from('whatsapp_auth').delete().eq('instance_id', instanceId).in('key', keys));
  };

  const creds = (await read('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        async get(type, ids) {
          const result = {};
          if (!ids.length) return result;
          const keys = ids.map(id => `${type}-${id}`);
          const rows = must(await db.from('whatsapp_auth').select('key, value')
            .eq('instance_id', instanceId).in('key', keys));
          const byKey = new Map(rows.map(r => [r.key, r.value]));
          for (const id of ids) {
            let value = byKey.has(`${type}-${id}`) ? decode(byKey.get(`${type}-${id}`)) : null;
            if (value && type === 'app-state-sync-key') {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            result[id] = value;
          }
          return result;
        },
        async set(data) {
          const upserts = [];
          const deletes = [];
          for (const type of Object.keys(data)) {
            for (const id of Object.keys(data[type])) {
              const value = data[type][id];
              const key = `${type}-${id}`;
              if (value) {
                upserts.push({instance_id: instanceId, key, value: encode(value), updated_at: new Date().toISOString()});
              } else {
                deletes.push(key);
              }
            }
          }
          for (let i = 0; i < upserts.length; i += 200) {
            must(await db.from('whatsapp_auth').upsert(upserts.slice(i, i + 200)));
          }
          await remove(deletes);
        }
      }
    },
    saveCreds: () => write('creds', creds),
    clear: async () => {
      must(await db.from('whatsapp_auth').delete().eq('instance_id', instanceId));
    }
  };
}

export async function hasSavedSession(instanceId) {
  const rows = must(await db.from('whatsapp_auth').select('key')
    .eq('instance_id', instanceId).eq('key', 'creds').limit(1));
  return rows.length > 0;
}

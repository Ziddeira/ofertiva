// Recebe a conexão vinda do painel da Ofertiva (só das origens permitidas) e guarda a sessão.
import {CONFIG} from './config.js';

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
  if (!CONFIG.allowedOrigins.includes(origin)) {
    sendResponse({ok: false, error: 'Origem não permitida.'});
    return false;
  }

  if (message && message.type === 'ping') {
    chrome.storage.local.get('session').then(({session}) => {
      sendResponse({ok: true, version: chrome.runtime.getManifest().version, paired: Boolean(session), email: session ? session.email : null});
    });
    return true;
  }

  if (message && message.type === 'pair') {
    const {token, email, store_id, server_url} = message;
    if (!/^ofx_[\w-]{40,}$/.test(token || '') || !store_id) {
      sendResponse({ok: false, error: 'Dados de conexão incompletos.'});
      return false;
    }
    // Em desenvolvimento (painel local) a extensão fala com o servidor local
    const serverUrl = origin === 'http://localhost:5187' && server_url === 'http://localhost:8080' ? server_url : null;
    chrome.storage.local.set({session: {token, email, store_id, serverUrl}})
      .then(() => sendResponse({ok: true}));
    return true;
  }

  if (message && message.type === 'unpair') {
    chrome.storage.local.remove('session').then(() => sendResponse({ok: true}));
    return true;
  }

  sendResponse({ok: false, error: 'Mensagem desconhecida.'});
  return false;
});

// Configuração pública do Supabase.
// A "publishable key" (ou anon key) é feita para ficar no navegador: o acesso aos dados
// é protegido pelas regras RLS do banco. NUNCA coloque a service_role key aqui.
window.OFERTIVA_CONFIG = {
  supabaseUrl: 'https://hjrqulvsxlxcpgmznfdm.supabase.co',
  supabaseKey: 'sb_publishable_IeGlb1Mch3c-fyQfhoQePg_13gYpiFi',
  // ID fixo da extensão do Chrome (definido pela chave pública em extension/manifest.json)
  extensionId: 'infmglddncpkjmbnmiekakomcompafde',
  // Endereço do servidor de envio (pasta server/). Local: http://localhost:8090 · Produção: URL do Railway
  serverUrl: (['localhost', '127.0.0.1'].includes(location.hostname))
    ? 'http://localhost:8090'
    : 'https://ofertiva-production.up.railway.app'
};

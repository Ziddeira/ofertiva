// Cria o cliente Supabase compartilhado (window.ofertivaDb).
// Fica null enquanto js/config.js não estiver preenchido; as telas mostram um aviso nesse caso.
(function () {
  'use strict';

  const cfg = window.OFERTIVA_CONFIG || {};
  const ready = Boolean(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);

  window.ofertivaDb = ready
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
        auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}
      })
    : null;

  // URL absoluta do painel, usada nos redirecionamentos de login
  window.OFERTIVA_APP_URL = new URL('app/', document.baseURI.replace(/app\/?[^/]*$/, '')).href;
})();

// Repassa parâmetros de campanha (utm_*, gclid, fbclid) da URL atual para os links de cadastro.
// Não envia nada para terceiros; só preserva a origem do visitante até a tela de cadastro.
(function () {
  'use strict';

  const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
  const STORAGE_KEY = 'ofertiva_campaign';

  const fromUrl = {};
  const params = new URLSearchParams(window.location.search);
  KEYS.forEach(key => {
    const value = params.get(key);
    if (value) {
      fromUrl[key] = value.slice(0, 256);
    }
  });

  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (Object.keys(fromUrl).length) {
      saved = {...saved, ...fromUrl};
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    }
  } catch {
    saved = fromUrl;
  }

  if (!Object.keys(saved).length) {
    return;
  }

  document.querySelectorAll('a[data-signup]').forEach(link => {
    const url = new URL(link.getAttribute('href'), window.location.href);
    Object.entries(saved).forEach(([key, value]) => {
      if (!url.searchParams.has(key)) {
        url.searchParams.set(key, value);
      }
    });
    link.href = url.toString();
  });
})();

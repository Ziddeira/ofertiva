// Interações gerais da landing: menu mobile, âncoras, FAQ, animação de entrada, topbar.
(function () {
  'use strict';

  // ── Menu mobile ──
  function setupMobileMenu() {
    const button = document.getElementById('menu-btn');
    const menu = document.getElementById('mobile-menu');
    if (!button || !menu) {
      return;
    }

    const icon = button.querySelector('i');
    const isOpen = () => menu.classList.contains('is-open');
    const setOpen = open => {
      menu.classList.toggle('is-open', open);
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
      if (icon) {
        icon.className = open ? 'fas fa-xmark' : 'fas fa-bars';
      }
    };

    button.addEventListener('click', () => setOpen(!isOpen()));
    menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && isOpen()) {
        setOpen(false);
        button.focus();
      }
    });
    // Fecha ao voltar para o layout de desktop
    window.matchMedia('(min-width: 861px)').addEventListener('change', e => e.matches && setOpen(false));
  }

  // ── Âncoras: move o foco para a seção (acessibilidade) ──
  function setupAnchors() {
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
      const id = anchor.getAttribute('href').slice(1);
      const target = id && document.getElementById(id);
      if (!target) {
        return;
      }
      if (!target.hasAttribute('tabindex')) {
        target.tabIndex = -1;
      }
      anchor.addEventListener('click', event => {
        if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
          target.focus({preventScroll: true});
        }
      });
    });
  }

  // ── FAQ: uma resposta aberta por vez ──
  function setupFaq() {
    const items = Array.from(document.querySelectorAll('.faq-item'));
    items.forEach(item => {
      const button = item.querySelector('.faq-q');
      if (!button) {
        return;
      }
      button.addEventListener('click', () => {
        const willOpen = !item.classList.contains('is-open');
        items.forEach(other => {
          other.classList.remove('is-open');
          const otherButton = other.querySelector('.faq-q');
          if (otherButton) {
            otherButton.setAttribute('aria-expanded', 'false');
          }
        });
        item.classList.toggle('is-open', willOpen);
        button.setAttribute('aria-expanded', String(willOpen));
      });
    });
  }

  // ── Animação de entrada ──
  function setupReveal() {
    const items = document.querySelectorAll('.reveal');
    if (!items.length || typeof IntersectionObserver !== 'function') {
      return;
    }
    document.documentElement.classList.add('reveal-ready');

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, {threshold: 0.12, rootMargin: '0px 0px -40px 0px'});

    items.forEach(item => observer.observe(item));
  }

  // ── Sombra na topbar ao rolar ──
  function setupTopbar() {
    const topbar = document.getElementById('topbar');
    if (!topbar) {
      return;
    }
    const update = () => topbar.classList.toggle('is-scrolled', window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, {passive: true});
  }

  function setupYear() {
    const el = document.getElementById('current-year');
    if (el) {
      el.textContent = String(new Date().getFullYear());
    }
  }

  setupMobileMenu();
  setupAnchors();
  setupFaq();
  setupReveal();
  setupTopbar();
  setupYear();
})();

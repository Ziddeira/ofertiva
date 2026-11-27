// Carrossel acessível das lojas: autoplay com pausa, setas, bolinhas e anúncio para leitores de tela.
(function () {
  'use strict';

  const INTERVAL_MS = 3500;
  const carousel = document.getElementById('stores-carousel');
  if (!carousel) {
    return;
  }

  const section = carousel.closest('section');
  const cards = Array.from(carousel.querySelectorAll('.carousel-card'));
  const names = cards.map(card => card.querySelector('h3').textContent.trim());
  const prev = carousel.querySelector('.carousel-arrow.prev');
  const next = carousel.querySelector('.carousel-arrow.next');
  const toggle = section.querySelector('.carousel-toggle');
  const dotsWrap = section.querySelector('.carousel-dots');
  const status = document.getElementById('stores-status');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let current = 1;
  let playing = false;
  let paused = false; // mouse em cima
  let timer = null;

  const dots = names.map((name, index) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'carousel-dot';
    dot.setAttribute('aria-label', 'Mostrar ' + name);
    dot.addEventListener('click', () => choose(index));
    dotsWrap.appendChild(dot);
    return dot;
  });

  function show(index) {
    current = (index + cards.length) % cards.length;
    cards.forEach((card, i) => {
      const active = i === current;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-hidden', String(!active && window.innerWidth <= 640));
    });
    dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === current)));
  }

  function restart() {
    clearInterval(timer);
    if (playing && !paused) {
      timer = setInterval(() => show(current + 1), INTERVAL_MS);
    }
  }

  function setPlaying(value) {
    playing = value;
    toggle.textContent = value ? 'Pausar' : 'Reproduzir';
    toggle.setAttribute('aria-pressed', String(!value));
    restart();
  }

  // Escolha manual pausa o autoplay e anuncia a loja
  function choose(index) {
    setPlaying(false);
    show(index);
    status.textContent = `${names[current]}, ${current + 1} de ${cards.length}.`;
  }

  prev.addEventListener('click', () => choose(current - 1));
  next.addEventListener('click', () => choose(current + 1));
  toggle.addEventListener('click', () => setPlaying(!playing));
  cards.forEach((card, i) => card.addEventListener('click', () => choose(i)));

  carousel.addEventListener('mouseenter', () => { paused = true; restart(); });
  carousel.addEventListener('mouseleave', () => { paused = false; restart(); });
  section.addEventListener('focusin', event => {
    if (event.target.matches(':focus-visible')) {
      setPlaying(false);
    }
  });
  reducedMotion.addEventListener('change', event => event.matches && setPlaying(false));
  window.addEventListener('resize', () => show(current));

  show(current);
  carousel.dataset.ready = '';
  prev.hidden = next.hidden = toggle.hidden = false;
  setPlaying(!reducedMotion.matches);
})();

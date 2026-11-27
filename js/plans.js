// Edite os planos aqui; os cards são gerados a partir deste array.
(function () {
  'use strict';

  const PLANS = [
    {
      id: 'inicial',
      name: 'Inicial',
      price: '29,90',
      desc: 'Para colocar o primeiro grupo no automático.',
      features: [
        '4 lojas integradas',
        '1 número de WhatsApp (1 grupo)',
        '1 canal do Telegram',
        '1 bot por nicho',
        '1 campanha com horários',
        'Relatório de cliques'
      ],
      cta: 'Começar teste grátis'
    },
    {
      id: 'crescimento',
      name: 'Crescimento',
      price: '59,90',
      desc: 'Mais grupos e automações para crescer.',
      features: [
        '4 lojas integradas',
        '1 número de WhatsApp (até 4 grupos)',
        '1 canal do Telegram',
        'Até 3 bots por nicho',
        'Até 3 campanhas ativas',
        'Link anti-lotação'
      ],
      cta: 'Escolher Crescimento'
    },
    {
      id: 'pro',
      name: 'Pro',
      price: '119',
      desc: 'Operação completa com vários canais e Instagram.',
      featured: true,
      badge: 'Mais escolhido',
      features: [
        '4 lojas integradas',
        '2 números de WhatsApp (até 10 grupos cada)',
        '2 canais do Telegram',
        'Até 10 bots por nicho',
        'Automação de Instagram ilimitada',
        'Relatórios avançados',
        'Suporte via WhatsApp'
      ],
      cta: 'Escolher Pro'
    }
  ];

  const grid = document.getElementById('plans-grid');
  if (!grid) {
    return;
  }

  const esc = value => String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  grid.innerHTML = PLANS.map(plan => `
    <article class="plan-card${plan.featured ? ' is-featured' : ''}">
      ${plan.badge ? `<span class="plan-badge">${esc(plan.badge)}</span>` : ''}
      <h3 class="plan-name">${esc(plan.name)}</h3>
      <p class="plan-price">R$ ${esc(plan.price)} <small>/mês</small></p>
      <p class="plan-desc">${esc(plan.desc)}</p>
      <ul class="check-list">
        ${plan.features.map(f => `<li><i class="fas fa-check" aria-hidden="true"></i> ${esc(f)}</li>`).join('')}
      </ul>
      <a class="btn btn-block${plan.featured ? '' : ' btn-outline'}" data-signup
         href="login.html?cadastrar=true&plano=${encodeURIComponent(plan.id)}">${esc(plan.cta)}</a>
    </article>
  `).join('');
})();

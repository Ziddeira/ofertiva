// Tela de acesso: alterna entrar/cadastrar (?cadastrar=true), link mágico ou senha, validação e envio.
(function () {
  'use strict';

  // Configure aqui quando tiver um backend. Com null, o envio é simulado no navegador.
  const AUTH_ENDPOINTS = {
    magicLink: null,       // ex.: 'https://api.seudominio.com/auth/magic-link'  (POST {email})
    login: null,           // ex.: 'https://api.seudominio.com/auth/login'       (POST {email, password})
    signup: null,          // ex.: 'https://api.seudominio.com/auth/signup'      (POST {email, password, plan})
    google: null           // ex.: 'https://api.seudominio.com/auth/google'      (redirecionamento OAuth)
  };

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const params = new URLSearchParams(window.location.search);

  const state = {
    signup: params.get('cadastrar') === 'true',
    mode: 'link', // 'link' | 'password'
    plan: params.get('plano') || null,
    loading: false
  };

  const $ = id => document.getElementById(id);
  const el = {
    eyebrow: $('auth-eyebrow'),
    title: $('auth-title'),
    sub: $('auth-sub'),
    form: $('auth-form'),
    email: $('email'),
    emailError: $('email-error'),
    passwordField: $('password-field'),
    password: $('password'),
    passwordError: $('password-error'),
    togglePassword: $('toggle-password'),
    forgotRow: $('forgot-row'),
    forgot: $('forgot-link'),
    submit: $('submit-btn'),
    submitLabel: $('submit-label'),
    submitIcon: $('submit-icon'),
    hint: $('mode-hint'),
    message: $('form-message'),
    switchMode: $('switch-mode'),
    google: $('google-btn'),
    modeButtons: Array.from(document.querySelectorAll('.segmented [data-mode]'))
  };

  const touched = {email: false, password: false};

  // ── Validação ──
  function validate() {
    const email = el.email.value.trim();
    const password = el.password.value;
    const errors = {email: '', password: ''};

    if (!email) {
      errors.email = 'Informe seu e-mail.';
    } else if (!EMAIL_RE.test(email)) {
      errors.email = 'Digite um e-mail válido.';
    }

    if (state.mode === 'password') {
      if (!password) {
        errors.password = 'Informe sua senha.';
      } else if (password.length < 8) {
        errors.password = 'A senha precisa ter pelo menos 8 caracteres.';
      }
    }
    return errors;
  }

  function showErrors(errors) {
    const apply = (input, output, message, wasTouched) => {
      const visible = wasTouched ? message : '';
      output.textContent = visible;
      input.setAttribute('aria-invalid', String(Boolean(visible)));
    };
    apply(el.email, el.emailError, errors.email, touched.email);
    apply(el.password, el.passwordError, errors.password, touched.password);
  }

  function refresh() {
    const errors = validate();
    showErrors(errors);
    el.submit.disabled = state.loading || Boolean(errors.email || errors.password);
  }

  // ── Textos conforme modo ──
  function render() {
    const {signup, mode} = state;

    el.eyebrow.textContent = signup ? 'Comece seu teste grátis' : 'Bem-vindo de volta';
    el.title.textContent = signup ? 'Crie sua conta' : 'Entre na sua conta';
    el.sub.textContent = signup
      ? '3 dias grátis, sem cartão. Use o Google ou seu e-mail.'
      : 'Use sua conta Google ou continue com seu e-mail.';
    document.title = (signup ? 'Criar conta' : 'Entrar') + ' | Ofertiva';

    el.modeButtons.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode)));

    const isPassword = mode === 'password';
    el.passwordField.hidden = !isPassword;
    el.forgotRow.hidden = !isPassword || signup;
    el.password.required = isPassword;
    el.password.autocomplete = signup ? 'new-password' : 'current-password';

    if (isPassword) {
      el.submitLabel.textContent = signup ? 'Criar conta' : 'Entrar';
      el.hint.hidden = true;
    } else {
      el.submitLabel.textContent = 'Receber link de acesso';
      el.hint.hidden = false;
    }

    const query = new URLSearchParams(window.location.search);
    if (signup) {
      query.delete('cadastrar');
    } else {
      query.set('cadastrar', 'true');
    }
    const href = 'login.html' + (query.toString() ? '?' + query.toString() : '');
    el.switchMode.innerHTML = signup
      ? `Já tem conta? <a href="${href}" data-switch>Entrar</a>`
      : `Ainda não tem conta? <a href="${href}" data-switch>Criar conta grátis</a>`;

    hideMessage();
    refresh();
  }

  // ── Mensagens ──
  function showMessage(text, type) {
    el.message.textContent = text;
    el.message.className = 'form-message ' + (type === 'error' ? 'is-error' : 'is-success');
    el.message.hidden = false;
  }

  function hideMessage() {
    el.message.hidden = true;
  }

  function setLoading(loading) {
    state.loading = loading;
    el.submit.setAttribute('aria-busy', String(loading));
    el.submitIcon.className = loading ? 'spinner' : 'fas fa-arrow-right';
    el.form.querySelectorAll('input').forEach(input => { input.readOnly = loading; });
    refresh();
  }

  // ── Envio ──
  async function post(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.json()).message || '';
      } catch {
        // resposta sem JSON
      }
      throw new Error(detail || `Erro ${response.status}`);
    }
    return response.json().catch(() => ({}));
  }

  const simulate = () => new Promise(resolve => setTimeout(resolve, 900));

  async function submit(event) {
    event.preventDefault();
    touched.email = touched.password = true;
    const errors = validate();
    showErrors(errors);
    if (errors.email || errors.password) {
      (errors.email ? el.email : el.password).focus();
      return;
    }

    const email = el.email.value.trim();
    const password = el.password.value;
    hideMessage();
    setLoading(true);

    try {
      if (state.mode === 'link') {
        const url = AUTH_ENDPOINTS.magicLink;
        url ? await post(url, {email, signup: state.signup, plan: state.plan}) : await simulate();
        showMessage(`Enviamos um link de acesso para ${email}. Confira sua caixa de entrada.`, 'success');
      } else if (state.signup) {
        const url = AUTH_ENDPOINTS.signup;
        url ? await post(url, {email, password, plan: state.plan}) : await simulate();
        showMessage('Conta criada! Seu teste de 3 dias já começou.', 'success');
      } else {
        const url = AUTH_ENDPOINTS.login;
        url ? await post(url, {email, password}) : await simulate();
        showMessage('Login realizado. Redirecionando…', 'success');
      }
    } catch (error) {
      showMessage(error.message || 'Não foi possível concluir. Tente novamente.', 'error');
    } finally {
      setLoading(false);
    }
  }

  // ── Eventos ──
  el.modeButtons.forEach(btn => btn.addEventListener('click', () => {
    if (state.mode === btn.dataset.mode) {
      return;
    }
    state.mode = btn.dataset.mode;
    touched.password = false;
    render();
    (state.mode === 'password' && EMAIL_RE.test(el.email.value.trim()) ? el.password : el.email).focus();
  }));

  el.email.addEventListener('input', refresh);
  el.password.addEventListener('input', refresh);
  el.email.addEventListener('blur', () => { touched.email = Boolean(el.email.value); refresh(); });
  el.password.addEventListener('blur', () => { touched.password = Boolean(el.password.value); refresh(); });

  el.togglePassword.addEventListener('click', () => {
    const show = el.password.type === 'password';
    el.password.type = show ? 'text' : 'password';
    el.togglePassword.setAttribute('aria-pressed', String(show));
    el.togglePassword.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    el.togglePassword.querySelector('i').className = show ? 'fas fa-eye-slash' : 'fas fa-eye';
  });

  el.forgot.addEventListener('click', event => {
    event.preventDefault();
    state.mode = 'link';
    render();
    el.email.focus();
    showMessage('Sem problema: receba um link de acesso por e-mail e defina uma nova senha depois.', 'success');
  });

  // Alterna entrar/cadastrar sem recarregar a página
  el.switchMode.addEventListener('click', event => {
    const link = event.target.closest('[data-switch]');
    if (!link) {
      return;
    }
    event.preventDefault();
    state.signup = !state.signup;
    history.replaceState(null, '', link.getAttribute('href'));
    render();
  });

  el.google.addEventListener('click', () => {
    if (AUTH_ENDPOINTS.google) {
      window.location.href = AUTH_ENDPOINTS.google;
    } else {
      showMessage('Login com Google ainda não configurado (defina AUTH_ENDPOINTS.google em js/login.js).', 'error');
    }
  });

  el.form.addEventListener('submit', submit);

  render();
})();

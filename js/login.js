// Tela de acesso: entrar/cadastrar (?cadastrar=true), link mágico, senha ou Google — via Supabase Auth.
// Sem js/config.js preenchido, o envio é apenas simulado.
(function () {
  'use strict';

  const db = window.ofertivaDb;
  const APP_URL = window.OFERTIVA_APP_URL;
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

  // Já logado? Vai direto para o painel.
  if (db) {
    db.auth.getSession().then(({data}) => {
      if (data.session) {
        window.location.replace(APP_URL);
      }
    });
  }

  // ── Mensagens de erro do Supabase em português ──
  function translateError(error) {
    const msg = (error && error.message ? error.message : String(error || '')).toLowerCase();
    if (msg.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
    if (msg.includes('email not confirmed')) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
    if (msg.includes('already registered')) return 'Este e-mail já tem conta. Use "Entrar".';
    if (msg.includes('rate limit') || msg.includes('too many')) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
    if (msg.includes('password should be')) return 'A senha é fraca demais. Use pelo menos 8 caracteres.';
    if (msg.includes('provider is not enabled')) return 'Login com Google ainda não está ativado no Supabase.';
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'Sem conexão com o servidor. Verifique sua internet.';
    return 'Não foi possível concluir. Tente novamente.';
  }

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

  const simulate = () => new Promise(resolve => setTimeout(resolve, 900));
  const metadata = () => (state.plan ? {plan: state.plan} : {});

  // ── Envio ──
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
      if (!db) {
        await simulate();
        showMessage('Modo demonstração: configure o Supabase em js/config.js para criar contas de verdade.', 'success');
        return;
      }

      if (state.mode === 'link') {
        const {error} = await db.auth.signInWithOtp({
          email,
          options: {emailRedirectTo: APP_URL, shouldCreateUser: true, data: metadata()}
        });
        if (error) throw error;
        showMessage(`Enviamos um link de acesso para ${email}. Confira sua caixa de entrada (e o spam).`, 'success');
      } else if (state.signup) {
        const {data, error} = await db.auth.signUp({
          email,
          password,
          options: {emailRedirectTo: APP_URL, data: metadata()}
        });
        if (error) throw error;
        if (data.session) {
          window.location.assign(APP_URL);
        } else {
          showMessage(`Conta criada! Confirme pelo link que enviamos para ${email}.`, 'success');
        }
      } else {
        const {error} = await db.auth.signInWithPassword({email, password});
        if (error) throw error;
        showMessage('Login realizado. Abrindo o painel…', 'success');
        window.location.assign(APP_URL);
      }
    } catch (error) {
      showMessage(translateError(error), 'error');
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
    showMessage('Sem problema: receba um link de acesso por e-mail e entre sem senha.', 'success');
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

  el.google.addEventListener('click', async () => {
    if (!db) {
      showMessage('Modo demonstração: configure o Supabase em js/config.js para entrar com Google.', 'error');
      return;
    }
    const {error} = await db.auth.signInWithOAuth({
      provider: 'google',
      options: {redirectTo: APP_URL, queryParams: {prompt: 'select_account'}}
    });
    if (error) {
      showMessage(translateError(error), 'error');
    }
  });

  el.form.addEventListener('submit', submit);

  render();
})();

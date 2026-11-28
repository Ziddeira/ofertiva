# Ofertiva

Plataforma de automação de ofertas para afiliados: gera links de afiliado (Shopee, Amazon, Mercado Livre, Magalu), monta mensagens a partir de modelos e publica em grupos de WhatsApp e canais do Telegram por campanhas com horários.

## Estado atual (Fase 1)

| Parte | Status |
|---|---|
| Landing (`index.html`) | Pronta |
| Login/cadastro (`login.html`) | **Real** via Supabase Auth: senha, link mágico e Google (Google precisa ser ativado no Supabase) |
| Painel (`app/`) | Início, conversor de links (Amazon e Magalu), ofertas, modelos de mensagem, contas de afiliado, várias lojas |
| Banco (`supabase/migrations`) | Aplicado no projeto Supabase `ofertiva` (sa-east-1), com RLS em todas as tabelas |
| WhatsApp, campanhas, Shopee/ML, relatórios | Próximas fases (servidor Node no Railway) |

## Rodar localmente

```bash
python -m http.server 5187 --directory .
# abra http://localhost:5187
```

Sem `js/config.js` preenchido, o painel roda em **modo demonstração** (dados no localStorage).

## Configuração do Supabase que falta fazer no painel do Supabase

1. **Authentication → URL Configuration**: defina o *Site URL* (o domínio onde o site ficar hospedado) e adicione em *Redirect URLs* `http://localhost:5187/app/` e `https://SEU-DOMINIO/app/`. Sem isso, o link mágico e o Google voltam para o endereço errado.
2. **Authentication → SMTP Settings**: configure um SMTP próprio (Resend, Brevo, etc.). O SMTP padrão do Supabase só envia e-mails para membros da equipe do projeto e tem limite baixo por hora.
3. **Authentication → Providers → Google**: ative e informe o Client ID/Secret do Google Cloud para o botão "Continuar com o Google".

## Estrutura

```
index.html · login.html · app/index.html
assets/   logo.svg · celular-3d.webp
css/      tokens.css · base.css · components.css · sections.css · login.css · app.css
js/       main.js · carousel.js · plans.js · tracking.js       (landing)
          config.js · supa.js · login.js                         (auth)
          affiliate.js · app.js                                  (painel)
supabase/migrations/   0001_init.sql · 0002_private_owns.sql
```

`js/config.js` contém só a chave **publicável** do Supabase (feita para o navegador). Nunca coloque a `service_role` no front.

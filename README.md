# Ofertiva

Plataforma de automação de ofertas para afiliados: gera links de afiliado (Shopee, Amazon, Mercado Livre, Magalu), monta mensagens a partir de modelos e publica em grupos de WhatsApp e canais do Telegram por campanhas com horários.

## Estado atual (Fase 1)

| Parte | Status |
|---|---|
| Landing (`index.html`) | Pronta |
| Login/cadastro (`login.html`) | **Real** via Supabase Auth: senha, link mágico e Google (Google precisa ser ativado no Supabase) |
| Painel (`app/`) | Início, conversor de links (Amazon e Magalu), ofertas, modelos de mensagem, contas de afiliado, várias lojas |
| Banco (`supabase/migrations`) | Aplicado no projeto Supabase `ofertiva` (sa-east-1), com RLS em todas as tabelas |
| WhatsApp (`server/`) | **Fase 2**: conexão por QR code (Baileys), sincronização de grupos, envio de oferta com foto para grupos escolhidos |
| Cupons automáticos (`server/src/coupon-sources.js`) | O servidor lê a cada 3 h as páginas oficiais de cupons da KaBuM!, Pichau e Magalu; o painel tem a fila "Captados nas lojas" para aprovar e mandar para a fila das campanhas; a extensão mostra os cupons do site aberto |
| Campanhas com fila, Shopee/ML, relatórios | Próximas fases |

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

## Servidor de envio (`server/`)

Node 22+, roda 24h para manter o WhatsApp conectado. A sessão fica salva no banco (`whatsapp_auth`), então sobrevive a reinícios.

```bash
cd server
cp .env.example .env   # preencha SUPABASE_SERVICE_ROLE_KEY (chave secreta, NUNCA no front nem no git)
npm install
npm run dev            # http://localhost:8090/health
```

**Deploy no Railway:** New Project → Deploy from GitHub repo → `ofertiva`, com **Root Directory = `server`**.
Em *Variables*: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_ORIGINS` (endereços do site, separados por vírgula).
Em *Settings → Networking*, gere um domínio e coloque-o em `serverUrl` no `js/config.js`.
Mantenha **1 réplica** e não rode o servidor local ao mesmo tempo: duas cópias brigam pela mesma sessão do WhatsApp.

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

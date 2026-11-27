# Ofertiva

Plataforma de automação de ofertas para afiliados: gera links de afiliado (Shopee, Amazon, Mercado Livre, Magalu), monta mensagens a partir de modelos e publica em grupos de WhatsApp e canais do Telegram por campanhas com horários.

## Estado atual

| Parte | Status |
|---|---|
| Landing page (`index.html`) | Pronta (HTML/CSS/JS puro) |
| Tela de login/cadastro (`login.html`) | Pronta no front; envio **simulado** até haver backend (`AUTH_ENDPOINTS` em `js/login.js`) |
| Backend, painel, WhatsApp, extensão Chrome | Ainda não implementados |

## Rodar localmente

```bash
python -m http.server 5185 --directory .
# abra http://localhost:5185
```

## Estrutura

```
index.html · login.html
assets/   logo.svg · celular-3d.webp (tela transparente; conversa projetada com matrix3d)
css/      tokens.css (cores/fontes) · base.css · components.css · sections.css · login.css
js/       main.js · carousel.js · plans.js (planos editáveis) · tracking.js (UTMs) · login.js
```

Cores e fontes: `css/tokens.css`. Planos e preços: array em `js/plans.js`.

# ClubPay

SaaS multiempresa de **cartões de fidelidade digitais** para Apple Wallet e Google Wallet.
Cada empresa cria o próprio programa (marca, regras e recompensas), cadastra clientes, registra compras
e valida resgates. O cliente guarda o cartão na carteira do celular e o usa na loja física.

* Arquitetura e plano: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md)
* Certificados, contas e credenciais das carteiras: [`docs/WALLETS.md`](docs/WALLETS.md)
* Custos externos e limitações: [`docs/CUSTOS-E-LIMITES.md`](docs/CUSTOS-E-LIMITES.md)

## Status das integrações

| Recurso | Situação |
|---|---|
| Painel, clientes, pontos, resgates, relatórios, equipe, auditoria | Funcional |
| Apple Wallet (geração/assinatura do `.pkpass`, web service, push APNs) | Implementado com o formato oficial; **requer certificado da Apple** e HTTPS. Testado com certificados de teste, ainda não em iPhone real |
| Google Wallet (JWT “Save”, atualização REST, mensagens) | Implementado com a API oficial; **requer emissor aprovado e conta de serviço**. Assinatura testada localmente, ainda não em Android real |

Sem credenciais, os botões das carteiras aparecem **desativados com explicação**. O cliente ainda pode usar o cartão
pela página web, que mostra o QR.

## Requisitos
* Node.js **22.5 ou superior** (usa `node:sqlite`, nativo)
* Para produção: hospedagem com HTTPS e disco persistente (ver [`docs/DEPLOY.md`](docs/DEPLOY.md))

## Instalação local

```bash
npm install
```

```bash
cp .env.example .env
```

No `.env`, para desenvolvimento, basta `NODE_ENV=development`, `PORT=3000` e `BASE_URL=http://localhost:3000`
(apague as variáveis de Apple e Google que não for usar).

```bash
npm run dev
```

Acesse http://localhost:3000 → **Começar agora** → cadastre a empresa.

### Testes

```bash
npm test
```

Cobrem regras de pontos, idempotência, limites antifraude, uso único dos códigos de resgate, isolamento entre empresas,
geração e assinatura do `.pkpass` (verificada com OpenSSL), web service PassKit, JWT da Google Wallet e cabeçalhos de segurança.

## Como usar

**Empresa (painel `/app`)**
1. **Programa**: nome, cores, logotipo (PNG), tipo (**pontos** proporcionais ao valor ou **selos**, a cartela clássica em que cada compra vale um selo), pontos por R$ ou selos por compra, compra mínima, bônus de boas-vindas e limites antifraude.
2. **Recompensas**: nome, custo em pontos (ou em selos) e estoque opcional.
   No modo selos, a página do cliente e as carteiras mostram a cartela (uma casa por selo, até 20). A troca entre pontos e selos só é permitida sem saldos em aberto, porque não há conversão entre as unidades.
3. **Divulgue** a página de cadastro `/c/<slug-da-empresa>` (link no topo do painel). Dica: imprima um QR com esse link para o balcão.
4. **Caixa**: leia o QR do cartão (leitor USB, câmera ou digitação do código) → informe o valor da compra → os pontos entram e o cartão se atualiza na carteira.
5. **Resgates**: o cliente gera um código na página do cartão (válido por 10 min, uso único) e o atendente confirma em *Caixa → Validar código*.
   Também é possível resgatar direto no balcão.
6. **Clientes**: busca, edição, histórico, ajuste manual (com motivo), suspensão, cancelamento e emissão de novo cartão.
7. **Campanhas**: mensagens para clientes que autorizaram comunicações.
8. **Relatórios**: rankings e exportação CSV (clientes, transações, resgates).
9. **Equipe**: administradores e funcionários com permissões por item.
10. **Auditoria**: registro de logins, alterações, pontos, resgates e exportações.

**Cliente**
* `/c/<slug>`: cadastro com consentimento LGPD → recebe a página do cartão `/cartao/<token>`.
* Na página do cartão: “Adicionar à Apple Wallet”, “Adicionar à Google Wallet”, saldo, progresso, recompensas e geração de código de resgate.

### Perfis padrão
| Função | Permissões padrão |
|---|---|
| Proprietário | Todas (não pode ser removido) |
| Administrador | Todas, exceto gerenciar equipe (configurável) |
| Funcionário | Ver/cadastrar clientes, registrar compras, validar resgates (configurável) |

## Publicação (produção)

O GitHub Pages **não** serve para o ClubPay: ele só hospeda arquivos estáticos e o app precisa de um servidor Node.
O guia completo, com Render (sem terminal), Fly.io (região São Paulo) e VPS com Docker, está em
[`docs/DEPLOY.md`](docs/DEPLOY.md). O repositório já inclui `Dockerfile`, `render.yaml` e `fly.toml`.

### Servidor próprio sem Docker

1. Servidor Linux com Node 22+. Copie o projeto e rode `npm ci --omit=dev`.
2. Crie o `.env` a partir do `.env.example`, com `NODE_ENV=production`, `BASE_URL=https://...` e `TRUST_PROXY=1`.
3. Coloque os certificados em `secrets/` (com permissão `chmod 600`). Esse diretório nunca deve ir para o Git.
4. Coloque um proxy reverso com TLS na frente. Exemplo com Caddy:
   ```
   clubpay.suaempresa.com.br {
     reverse_proxy 127.0.0.1:3000
   }
   ```
5. Rode como serviço (systemd):
   ```ini
   [Unit]
   Description=ClubPay
   After=network.target

   [Service]
   WorkingDirectory=/opt/clubpay
   ExecStart=/usr/bin/npm start
   Restart=always
   User=clubpay
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```
6. **Backup**: o banco fica em `DATABASE_PATH`. Faça backup consistente com
   ```bash
   node src/backup.js /backups/clubpay-$(date +%F).db
   ```
   e envie para um armazenamento externo diariamente.
7. Health check: `GET /healthz`.
8. Siga o checklist de validação em [`docs/WALLETS.md`](docs/WALLETS.md#4-checklist-de-validação-em-produção).

## Segurança (resumo)
* Isolamento por empresa em todas as consultas (o `company_id` vem da sessão, nunca do formulário).
* Senhas com scrypt; bloqueio de conta após 5 erros; limite de tentativas por IP.
* Cookies `HttpOnly`/`SameSite`/`Secure`; CSRF em todos os formulários; CSP sem scripts inline; HSTS.
* Tokens públicos aleatórios de 256 bits; links do cartão com `Referrer-Policy: no-referrer`.
* Razão de pontos transacional; saldo nunca negativo; idempotência contra envio duplicado; códigos de resgate de uso único;
  limites de compras por dia e de pontos por compra; trilha de auditoria.
* CSV protegido contra injeção de fórmulas.
* LGPD: consentimento separado para marketing; exportação dos dados do cliente pelo relatório de clientes.

## Estrutura

```
src/
  app.js, server.js, config.js, db.js, security.js
  services/loyalty.js        regras de negócio (pontos, resgates, relatórios)
  wallet/apple.js            .pkpass, web service PassKit, APNs
  wallet/google.js           Google Wallet (JWT, REST)
  wallet/index.js            sincronização e campanhas
  routes/                    public, customer, admin
  views/                     HTML renderizado no servidor (escape automático)
public/                      CSS, JS (animações de scroll, gráficos), ícone
test/                        node:test
docs/                        arquitetura, carteiras, publicação, custos e limites
Dockerfile, render.yaml, fly.toml   publicação
```

## Vídeo de apresentação

A página inicial mostra um vídeo explicativo original para donos de negócio (cerca de 1min17, com narração
e efeitos sonoros; música de fundo opcional com `MUSICA=1`), em `public/video/`: `clubpay-demo.mp4` (paisagem, usado no site) e
`clubpay-demo-vertical.mp4` (720×1280, para Reels e Stories). No site ele começa mudo (regra dos navegadores)
e o botão **Assistir com narração** recomeça com som.

- `video/clubpay-video.html`: a animação, gravada quadro a quadro com `npm run video`.
- `video/narracao.json`: o texto de cada cena. `video/narrate.py` gera `video/narracao/s1.wav … s9.wav`
  (a versão publicada usa a voz Rafaella da ElevenLabs; também funciona com a voz Piper offline); também dá para gravar sua própria voz nesses arquivos.
- `video/audio.py`: sintetiza cliques, digitação e notificações, e mistura com a narração.
  Antes de gravar, a duração de cada cena é ajustada à fala.

Gerar o vídeo precisa de Playwright (Chromium), ffmpeg e Python 3 com numpy; o site não depende deles.

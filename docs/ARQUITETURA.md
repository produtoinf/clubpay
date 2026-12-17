# ClubPay — Arquitetura e plano de implementação

## 1. Visão geral

O ClubPay é um SaaS multiempresa de cartões de fidelidade digitais. Cada empresa (tenant)
cria um programa de fidelidade, cadastra recompensas e emite cartões que os clientes guardam
na **Apple Wallet** (arquivo `.pkpass` assinado) e na **Google Wallet** (objeto `LoyaltyObject`
via Google Wallet API).

```
                         ┌────────────────────────── ClubPay (Node.js) ───────────────────────────┐
 Navegador da empresa ──▶│ /app/*  Painel administrativo (SSR, sessões + CSRF + RBAC)              │
 Navegador do cliente ──▶│ /c/:slug  cadastro  ·  /cartao/:token  cartão, pontos, resgate          │
 Apple Wallet (iPhone) ─▶│ /wallet/apple/v1/*  Web service PassKit (registro, atualização, log)    │
                         │                                                                          │
                         │ services/loyalty   regras de pontos, resgates, antifraude, auditoria    │
                         │ wallet/apple       gera e assina .pkpass (PKCS#7) · push APNs (HTTP/2)   │
                         │ wallet/google      JWT "Save to Google Wallet" · REST walletobjects      │
                         │ db (SQLite)        todas as tabelas com company_id (isolamento)          │
                         └───────────┬───────────────────────────────┬──────────────────────────────┘
                                     │ HTTP/2 + certificado          │ OAuth2 (conta de serviço)
                                     ▼                               ▼
                           api.push.apple.com            walletobjects.googleapis.com
```

### Pilha

| Camada | Escolha | Motivo |
|---|---|---|
| Runtime | Node.js 22+ | `node:sqlite`, `zlib.crc32`, HTTP/2 e `crypto` nativos |
| HTTP | Express 4 | maduro, simples |
| Banco | SQLite (`node:sqlite`, WAL) | zero infraestrutura para começar; o acesso a dados está concentrado em `src/db.js` e nos serviços, facilitando migrar para PostgreSQL |
| Views | HTML renderizado no servidor (template literals com escape automático) | rápido, acessível, funciona sem JavaScript; JS só para melhorias progressivas |
| Assinatura Apple | `node-forge` (PKCS#7 destacado) | padrão exigido pelo PassKit |
| Google | `crypto` nativo (RS256) | JWT de salvamento e token OAuth da conta de serviço |
| QR na web | `qrcode` | QR do código de resgate e do cartão |

## 2. Multiempresa e isolamento

* Toda tabela de negócio tem `company_id`. O `company_id` **nunca** vem do formulário: é lido da
  sessão autenticada (`req.user.company_id`) e todas as consultas do painel filtram por ele.
* Identificadores públicos são aleatórios (`crypto.randomBytes`), nunca sequenciais:
  `cards.public_token` (link do cliente, 256 bits), `cards.serial` (código do cartão/QR),
  `cards.auth_token` (token PassKit).
* Testes automatizados verificam que uma empresa não lê nem altera dados de outra.

## 3. Modelo de dados (resumo)

| Tabela | Conteúdo |
|---|---|
| `companies` | empresa (nome, slug público, status) |
| `programs` | programa: nome, logo PNG, cores, tipo (`loyalty_mode`: `points` ou `stamps`), pontos por R$, selos por compra, compra mínima, bônus de boas-vindas, limite diário de compras, texto de regras e notícia atual |
| `rewards` | recompensas (custo em pontos, estoque opcional, ativa) |
| `users` | usuários da empresa (papel `owner`/`admin`/`staff` + permissões JSON) |
| `sessions` | sessões (hash do id, token CSRF, expiração) |
| `customers` | clientes (nome, e-mail, telefone, consentimento de comunicação) |
| `cards` | cartões (status `active`/`suspended`/`canceled`, saldo, totais, ids das carteiras) |
| `transactions` | razão de pontos imutável (`earn`, `welcome`, `redeem`, `adjust`) com chave de idempotência |
| `redemptions` | códigos de resgate de uso único, com expiração |
| `apple_registrations` | dispositivos registrados pela Apple Wallet (push token) |
| `campaigns` | campanhas/notificações enviadas |
| `audit_logs` | trilha de auditoria (quem, o quê, quando, IP) |

## 4. Segurança e antifraude

* Senhas com **scrypt** (sal aleatório, comparação em tempo constante).
* Sessão em cookie `HttpOnly`, `SameSite=Lax`, `Secure` em produção; só o **hash** do id fica no banco;
  expiração deslizante de 12 h.
* **CSRF**: token por sessão exigido em todo POST do painel e formulários públicos.
* **RBAC**: permissões granulares por usuário (ex.: `transactions.redeem`, `reports.export`).
* Limite de tentativas de login (por IP e por conta, com bloqueio temporário) e limite de requisições nos endpoints públicos.
* Cabeçalhos de segurança (CSP sem scripts inline, `X-Frame-Options`, `Referrer-Policy`, HSTS em produção).
* **Razão de pontos** em transação SQL; saldo atualizado com `UPDATE ... WHERE points_balance >= ?`
  (impossível ficar negativo ou gastar duas vezes em concorrência).
* **Resgate em duas etapas**: o cliente gera um código de 8 caracteres válido por 10 min; o funcionário
  confirma no painel. A confirmação usa `UPDATE ... WHERE status='pending'` — um código só é usado uma vez.
* **Idempotência**: cada formulário de compra/resgate carrega uma chave única; reenvio não duplica pontos.
* Limite diário de compras por cartão e teto de pontos por compra configuráveis.
* Modo selos: o saldo (`points_balance`) conta selos; cada compra acima do mínimo vale `stamps_per_purchase`. Trocar de modo exige que nenhum cartão tenha saldo.
* Colunas novas são adicionadas a bancos existentes na inicialização (`migrate` em `src/db.js`).
* Cartões suspensos/cancelados não acumulam nem resgatam.
* Auditoria de login, emissão, alteração de cartões, pontos, resgates, configurações, usuários e exportações.

## 5. Integrações com carteiras digitais

Detalhes de certificados e contas: [`WALLETS.md`](WALLETS.md).

**Apple Wallet** — o ClubPay gera o `pass.json` (tipo `storeCard`), imagens, `manifest.json` (SHA-1)
e a `signature` (PKCS#7 destacado, certificado Pass Type ID + WWDR G4), compactando em `.pkpass`.
O passe aponta `webServiceURL` para o ClubPay; o iPhone registra o dispositivo e, quando pontos mudam,
o ClubPay envia um push vazio via APNs; o iPhone baixa o passe atualizado. Campos com `changeMessage`
geram a notificação na tela bloqueada.

**Google Wallet** — uma `LoyaltyClass` por empresa e um `LoyaltyObject` por cartão. O botão
“Adicionar à Google Wallet” leva a `https://pay.google.com/gp/v/save/<JWT>` assinado com a chave da
conta de serviço. Alterações de saldo fazem `PATCH` no objeto; campanhas usam `addMessage`
com `TEXT_AND_NOTIFY`.

Sem credenciais configuradas, os botões aparecem **desativados com a explicação “integração não
configurada”**; nada é simulado.

## 6. Plano de implementação

1. Banco e migrações (`src/db.js`).
2. Segurança: senhas, sessões, CSRF, rate limit, cabeçalhos, RBAC, auditoria.
3. Serviços de domínio: programa, clientes, cartões, pontos, resgates, relatórios.
4. Integrações: Apple (pkpass + web service + APNs) e Google (JWT + REST).
5. Interfaces: página inicial com mockups, cadastro/login, painel administrativo, páginas do cliente.
6. Testes automatizados (`npm test`) e documentação de instalação, uso e publicação.

## 7. Limitações conhecidas

Ver [`CUSTOS-E-LIMITES.md`](CUSTOS-E-LIMITES.md).

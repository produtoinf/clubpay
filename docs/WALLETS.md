# Apple Wallet e Google Wallet: contas, certificados e configuração

As duas integrações usam **APIs e formatos oficiais**, mas **dependem de credenciais emitidas pela
Apple e pelo Google**. Sem elas, o ClubPay mostra os botões **desativados** e a tela
**Painel → Carteiras digitais** lista o que falta. Nada é simulado.

O que já foi verificado localmente (`npm test`), com certificados e chaves **de teste**:
estrutura do `.pkpass`, hashes do `manifest.json`, assinatura PKCS#7 (checada com OpenSSL),
endpoints do web service PassKit e assinatura RS256 do JWT da Google Wallet.
**Ainda falta validar** com credenciais reais em aparelhos reais (iPhone e Android): siga o checklist no fim deste guia.

---

## 1. Apple Wallet

### Contas e custos
* **Apple Developer Program**: US$ 99 por ano (pessoa jurídica precisa de número D-U-N-S).
* Um único **Pass Type ID** pode emitir os passes de todas as empresas do SaaS (o nome e as cores de cada empresa vão dentro do passe).
  Se uma empresa quiser passes emitidos com a conta Apple dela, é preciso um Pass Type ID por empresa (não implementado nesta versão).

### Passo a passo
1. Acesse developer.apple.com → *Certificates, Identifiers & Profiles* → *Identifiers* → **+** → *Pass Type IDs*.
   Crie, por exemplo, `pass.com.suaempresa.clubpay`.
2. Abra o Pass Type ID → *Create Certificate*. Gere um CSR (no Mac: Acesso às Chaves → Assistente de Certificado → Solicitar certificado de uma autoridade;
   ou `openssl req -new -newkey rsa:2048 -nodes -keyout pass.key -out pass.csr`).
3. Baixe o certificado (`pass.cer`) e gere o `.p12` com a chave privada:
   ```bash
   openssl x509 -inform DER -in pass.cer -out pass.pem
   ```
   ```bash
   openssl pkcs12 -export -inkey pass.key -in pass.pem -out pass.p12 -legacy
   ```
   (`-legacy` deixa o `.p12` compatível com o `node-forge`.)
4. Baixe o certificado intermediário **Apple Worldwide Developer Relations – G4** em apple.com/certificateauthority (`AppleWWDRCAG4.cer`).
5. Anote o **Team ID** (canto superior direito do portal da Apple).
6. Configure no `.env`:
   ```
   APPLE_PASS_TYPE_ID=pass.com.suaempresa.clubpay
   APPLE_TEAM_ID=ABCDE12345
   APPLE_PASS_CERT_P12_PATH=./secrets/pass.p12
   APPLE_PASS_CERT_PASSWORD=senha-do-p12
   APPLE_WWDR_CERT_PATH=./secrets/AppleWWDRCAG4.cer
   BASE_URL=https://seu-dominio
   ```
7. O servidor precisa estar em **HTTPS com certificado TLS válido**, porque o iPhone chama `BASE_URL/wallet/apple/v1/...`.

### Como funciona no ClubPay
| Etapa | Implementação |
|---|---|
| Download do passe | `GET /cartao/:token/apple.pkpass` (`src/wallet/apple.js → buildPkpass`) |
| Registro do iPhone | `POST /wallet/apple/v1/devices/:device/registrations/:passType/:serial` |
| Lista de passes alterados | `GET /wallet/apple/v1/devices/:device/registrations/:passType?passesUpdatedSince=` |
| Passe atualizado | `GET /wallet/apple/v1/passes/:passType/:serial` (com `If-Modified-Since`) |
| Remoção | `DELETE /wallet/apple/v1/devices/.../:serial` |
| Push de atualização | APNs HTTP/2 (`api.push.apple.com`), certificado do Pass Type ID, `apns-topic` = Pass Type ID, payload `{}` |

Notificações: os campos `points`, `next`, `status` e `news` têm `changeMessage`. Quando o valor muda, o iOS mostra o aviso
na tela bloqueada, **se o cliente mantiver as notificações do passe ativadas** (o cliente pode desligá-las nos detalhes do passe).

### Imagens
O logotipo da empresa (PNG) é usado como `icon.png` e `logo.png`. Recomendação: PNG quadrado de 320×320 ou mais, com fundo transparente.
Sem logotipo, o ClubPay gera um ícone de cor sólida.

---

## 2. Google Wallet

### Contas e custos
* **Google Pay & Wallet Console** (pay.google.com/business/console): cadastro de emissor gratuito.
* **Google Cloud**: projeto com a **Google Wallet API** ativada. Hoje a API não cobra por uso, mas confira as cotas.

### Passo a passo
1. No Wallet Console, crie a conta de emissor e anote o **Issuer ID**.
2. No Google Cloud Console: ative a *Google Wallet API* → *IAM e administrador* → *Contas de serviço* → crie uma conta → *Chaves* → *Adicionar chave* (JSON).
3. No Wallet Console → *Usuários*, convide o e-mail da conta de serviço com acesso de **Desenvolvedor**.
4. Configure no `.env`:
   ```
   GOOGLE_WALLET_ISSUER_ID=3388000000000000000
   GOOGLE_SERVICE_ACCOUNT_JSON_PATH=./secrets/google-service-account.json
   BASE_URL=https://seu-dominio
   ```
5. **Modo de demonstração**: até o Google aprovar o acesso de publicação, só as contas de teste cadastradas no Console conseguem salvar os cartões.
   Peça o acesso de produção no Console (*Google Wallet API → Solicitar acesso de publicação*), com capturas de tela do fluxo.
6. O logotipo precisa estar acessível publicamente: o ClubPay o serve em `BASE_URL/marca/<slug>/logo.png`.

### Como funciona no ClubPay
| Etapa | Implementação |
|---|---|
| Classe por empresa | `<issuerId>.clubpay_company_<id>` (`LoyaltyClass`) |
| Objeto por cartão | `<issuerId>.clubpay_card_<serial>` (`LoyaltyObject`, QR `CP:<serial>`) |
| Botão “Adicionar” | `https://pay.google.com/gp/v/save/<JWT RS256>`; o JWT inclui a classe e o objeto e cria os dois no primeiro salvamento |
| Atualização de saldo | `PATCH walletobjects/v1/loyaltyObject/<id>` (OAuth 2 da conta de serviço) |
| Cancelamento | `state: INACTIVE` |
| Campanhas | `POST loyaltyObject/<id>/addMessage` com `TEXT_AND_NOTIFY` |

---

## 3. Botões oficiais

Os botões do ClubPay estão em **texto** (“Adicionar à Apple Wallet”, “Adicionar à Google Wallet”). Para usar as artes oficiais:
* Apple: baixe os badges *Add to Apple Wallet* em developer.apple.com/wallet/add-to-apple-wallet-guidelines e siga as regras de uso.
* Google: baixe os botões em developers.google.com/wallet/generic/resources/brand-guidelines.
Coloque os SVG em `public/` e troque o conteúdo de `.wallet-btn` em `src/views/customer.js`. Não altere cores ou proporções das artes.

---

## 4. Checklist de validação em produção
- [ ] `BASE_URL` em HTTPS e acessível pela internet (teste: `curl https://seu-dominio/healthz`).
- [ ] O painel mostra “Configurada” para as duas carteiras em *Carteiras digitais*.
- [ ] No iPhone (Safari), abra a página de um cartão → *Adicionar à Apple Wallet* → o passe abre e é adicionado.
- [ ] Registre uma compra no painel → em até 1 minuto o passe mostra o novo saldo e a notificação.
- [ ] Os logs do servidor não mostram `[apple] APNs status 4xx`.
- [ ] No Android (conta de teste), *Adicionar à Google Wallet* → o cartão aparece; registre uma compra → o saldo muda.
- [ ] Cancele um cartão → o passe fica “void” no iPhone e o cartão fica inativo no Google.

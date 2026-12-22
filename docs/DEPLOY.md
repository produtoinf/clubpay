# Publicação do ClubPay

O ClubPay roda em **um contêiner Docker** com **um disco persistente** em `/data` (onde fica o banco SQLite).
O repositório já traz os arquivos de configuração:

| Arquivo | Para quê |
|---|---|
| `Dockerfile` + `docker-entrypoint.sh` | Imagem de produção (Node 22, usuário sem privilégios, health check em `/healthz`) |
| `render.yaml` | Blueprint do Render (serviço web + disco) |
| `fly.toml` | Configuração do Fly.io (região São Paulo + volume) |

> **Por que não GitHub Pages?** O Pages hospeda apenas arquivos estáticos. O ClubPay precisa de um servidor
> em execução (login, banco de dados e as chamadas que o iPhone e a Google Wallet fazem para atualizar os cartões).

## Página de apresentação no GitHub Pages

O `index.html` na raiz do repositório é a versão estática da página inicial (sem cadastro, painel ou carteiras),
publicada pelo GitHub Pages com a fonte **main / (root)**. O arquivo `.nojekyll` faz o Pages publicar esse
`index.html` em vez de transformar o README em página.

Depois de mudar o visual (CSS, JS ou textos da página inicial), gere de novo e faça commit:

```bash
npm run build:pages
```

O `npm test` falha se o `index.html` estiver desatualizado. Quando o app estiver publicado num servidor,
gere com `APP_URL=https://seu-app npm run build:pages` para o botão “Começar agora” levar ao cadastro real.

## Qual escolher

| | Render | Fly.io |
|---|---|---|
| Facilidade | Tudo pelo painel web, sem terminal | Precisa do terminal (`flyctl`) |
| Região mais próxima do Brasil | EUA (Virginia) | **São Paulo (gru)** |
| Custo aproximado | Plano Starter (~US$ 7/mês) + disco (~US$ 0,25/GB) | ~US$ 3–5/mês (máquina 512 MB + volume de 1 GB) |
| HTTPS | Automático (`*.onrender.com` ou domínio próprio) | Automático (`*.fly.dev` ou domínio próprio) |

Os preços mudam: confira nas páginas de preços de cada serviço antes de assinar. Nos dois serviços, o banco SQLite exige
**uma única instância**. Não aumente o número de máquinas sem antes migrar para PostgreSQL (ver `CUSTOS-E-LIMITES.md`).

---

## Opção A — Render (sem terminal)

1. Crie uma conta em render.com e conecte sua conta do GitHub.
2. **New → Blueprint** → escolha o repositório `produtoinf/clubpay`. O Render lê o `render.yaml`.
3. Ele vai pedir os valores marcados como `sync: false`. **Para começar, deixe todos em branco**: o app sobe sem as carteiras,
   e você preenche depois em *Environment*.
4. Confirme o plano **Starter**, porque o disco persistente não existe no plano gratuito. Clique em **Apply**.
5. Ao final, abra a URL `https://clubpay-xxxx.onrender.com`. A página inicial deve aparecer e `/healthz` deve responder `{"ok":true}`.
6. Cadastre sua empresa em **Começar agora**.

Domínio próprio: *Settings → Custom Domains*. Depois, defina `BASE_URL=https://seu-dominio` em *Environment*.

**Plano grátis:** o Render põe o site para dormir após 15 minutos sem visitas. Para evitar isso, o app visita o próprio
`/healthz` a cada 10 minutos (`src/services/keepawake.js`; desligue com `KEEP_AWAKE=0`). Limites: são 750 horas grátis por mês
para **todos** os serviços grátis do workspace, e um site sempre ligado usa até 744. Se passar, o Render suspende os
serviços grátis até o mês seguinte. O Render também pode reiniciar serviços grátis a qualquer momento. O plano pago não dorme.

## Opção B — Fly.io (São Paulo)

Instale o `flyctl` (fly.io/docs/flyctl/install) e, na pasta do projeto:

```bash
fly auth login
```

```bash
fly launch --no-deploy --copy-config --name clubpay-suaempresa --region gru
```

```bash
fly volumes create clubpay_data --region gru --size 1
```

```bash
fly deploy
```

```bash
fly open
```

O nome do app precisa ser único no Fly.io. O `fly launch` atualiza o `fly.toml` com o nome escolhido.
O `BASE_URL` vira automaticamente `https://<nome>.fly.dev`. Para usar um domínio próprio:

```bash
fly certs add clubpay.suaempresa.com.br
```

```bash
fly secrets set BASE_URL=https://clubpay.suaempresa.com.br
```

Backup do banco (cópia consistente, feita de dentro da máquina):

```bash
fly ssh console -C "node --disable-warning=ExperimentalWarning /app/src/backup.js /data/backup.db"
```

```bash
fly ssh sftp get /data/backup.db ./clubpay-backup.db
```

```bash
fly ssh console -C "rm /data/backup.db"
```

Em qualquer servidor, o mesmo script faz a cópia: `node src/backup.js /caminho/backup.db` (no Docker: `docker exec clubpay node /app/src/backup.js /data/backup.db`).

## Opção C — Servidor próprio (VPS) com Docker

```bash
docker build -t clubpay .
```

```bash
docker run -d --name clubpay --restart unless-stopped -p 127.0.0.1:3000:3000 -v clubpay-data:/data --env-file .env clubpay
```

Coloque um proxy com HTTPS na frente (Caddy, Nginx). Há um exemplo de Caddy no README.
Se o Docker Hub limitar downloads, use o espelho oficial: `--build-arg NODE_IMAGE=public.ecr.aws/docker/library/node:22-bookworm-slim`.

---

## Banco sem disco permanente: cópia contínua com Litestream

No plano grátis do Render (e em qualquer plataforma sem disco), o banco SQLite é apagado a cada reinício, deploy
ou quando o serviço "dorme". Para não perder os dados sem pagar o disco, a imagem traz o **Litestream**: com
`LITESTREAM_BUCKET` definido, o banco é copiado a cada segundo para um armazenamento compatível com S3 e, ao iniciar,
a última cópia é restaurada antes do app subir. Sem essas variáveis, nada muda.

| Variável | Exemplo (Supabase Storage) |
|---|---|
| `LITESTREAM_BUCKET` | `clubpay-backup` (bucket **privado**) |
| `LITESTREAM_ENDPOINT` | `https://<projeto>.supabase.co/storage/v1/s3` |
| `LITESTREAM_REGION` | a região do projeto, ex.: `sa-east-1` |
| `LITESTREAM_ACCESS_KEY_ID` / `LITESTREAM_SECRET_ACCESS_KEY` | chave S3 criada em *Project Settings → Storage → S3 Connection* |
| `LITESTREAM_PATH` (opcional) | pasta dentro do bucket; padrão `clubpay` |

Também funciona com Backblaze B2, Cloudflare R2 ou AWS S3 (mesmas variáveis). Pontos de atenção:
* Num reinício, pode se perder no máximo cerca de 1 segundo de dados.
* Se a cópia existe e a restauração falha (credenciais erradas, armazenamento fora do ar), o servidor **não sobe**,
  para não começar com o banco vazio por cima da cópia. Confira os logs e as variáveis.
* Rode **uma única instância** por bucket/pasta. Com disco permanente, o Litestream não é necessário.

## Credenciais das carteiras em plataformas sem upload de arquivos

No Render e no Fly.io não há onde colocar o arquivo `.p12`. Por isso o ClubPay aceita as credenciais em variáveis de ambiente.
Na inicialização, ele as grava num diretório temporário privado, que só o processo pode ler.

| Variável | Conteúdo |
|---|---|
| `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID` | Texto (ver `WALLETS.md`) |
| `APPLE_PASS_CERT_P12_BASE64` | Arquivo `.p12` do Pass Type ID em base64 |
| `APPLE_PASS_CERT_PASSWORD` | Senha do `.p12` |
| `APPLE_WWDR_CERT_BASE64` | Certificado Apple WWDR G4 (`.cer`) em base64 |
| `GOOGLE_WALLET_ISSUER_ID` | Issuer ID do Google Pay & Wallet Console |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Conteúdo do JSON da conta de serviço (texto puro ou base64) |

Gerar o base64 no Mac (o resultado vai para a área de transferência):

```bash
base64 -i pass.p12 | pbcopy
```

```bash
base64 -i AppleWWDRCAG4.cer | pbcopy
```

No **Render**: cole em *Environment → Add Environment Variable* (marque como secreto) e salve. O serviço reinicia sozinho.

No **Fly.io**:

```bash
fly secrets set APPLE_PASS_TYPE_ID=pass.com.suaempresa.clubpay APPLE_TEAM_ID=ABCDE12345 APPLE_PASS_CERT_PASSWORD='senha'
```

```bash
fly secrets set APPLE_PASS_CERT_P12_BASE64="$(base64 -i pass.p12)" APPLE_WWDR_CERT_BASE64="$(base64 -i AppleWWDRCAG4.cer)"
```

```bash
fly secrets set GOOGLE_WALLET_ISSUER_ID=3388000000000000000 GOOGLE_SERVICE_ACCOUNT_JSON="$(cat google-service-account.json)"
```

Nunca coloque essas credenciais no repositório: ele é público.

## Depois de publicar
1. Os logs de inicialização mostram `Apple Wallet: configurada` / `Google Wallet: configurada` ou o que falta.
   No painel do ClubPay, a tela **Carteiras digitais** mostra a mesma coisa.
2. Siga o checklist de validação em aparelhos reais em [`WALLETS.md`](WALLETS.md#4-checklist-de-validação-em-produção).
3. Agende backups do disco `/data`.

## Assinaturas (InfinitePay)

Os planos (Essencial, Profissional e Premium, mensal ou anual) são cobrados pelo Checkout Integrado da InfinitePay.

1. No app ou na Conta Web da InfinitePay, abra **Configurações do Checkout** e ligue **Habilitar checkout integrado**.
2. Defina no servidor `INFINITEPAY_HANDLE` com a sua InfiniteTag, sem o `$`. Ela não é segredo e não precisa de API Key.
3. `BASE_URL` precisa ser HTTPS público: a InfinitePay manda o aviso de pagamento para `BASE_URL/webhooks/infinitepay`
   e devolve a pessoa para `BASE_URL/app/assinatura/retorno`.

Como é protegido:
* O aviso (webhook) da InfinitePay não é assinado. Por isso o ClubPay nunca confia nele sozinho: cada aviso é conferido
  em `POST https://api.checkout.infinitepay.io/payment_check` antes de liberar o plano.
* Um pedido pago só libera o plano uma vez, mesmo que o aviso chegue repetido.
* Não existe ambiente de testes na InfinitePay: para testar, faça um pagamento real de valor baixo e estorne pelo app.

Empresas novas têm 3 dias grátis com tudo liberado. Quando o plano vence, os cartões dos clientes continuam funcionando,
mas o painel só abre a página de Assinatura até a renovação. Os planos e preços ficam em `src/services/billing.js`.

## E-mail do cartão (Resend)

Quando o cliente se cadastra em `/c/<empresa>`, o ClubPay manda o link do cartão para o e-mail dele.
Se ele tentar se cadastrar de novo com o mesmo e-mail, o link é reenviado para esse e-mail (nunca aparece na tela).

1. Crie uma conta em resend.com e verifique o domínio de onde os e-mails vão sair.
2. Defina no servidor `RESEND_API_KEY` (segredo: só nas variáveis do servidor, nunca no repositório) e `EMAIL_FROM`,
   por exemplo `Cartão Fidelidade <cartao@seudominio.com.br>`.

Sem essas variáveis, nenhum e-mail é enviado e as telas não dizem que foi.

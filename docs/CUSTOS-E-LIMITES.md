# Custos externos previsíveis e limitações

## Custos

| Item | Custo aproximado | Obrigatório? |
|---|---|---|
| Apple Developer Program | US$ 99/ano | Sim, para Apple Wallet |
| Google Pay & Wallet Console / Wallet API | Gratuito (sujeito a cotas) | Sim, para Google Wallet |
| Servidor (VPS 1 vCPU / 1–2 GB) | US$ 5–20/mês | Sim |
| Domínio | US$ 10–15/ano | Sim |
| Certificado TLS | Gratuito (Let's Encrypt) | Sim (HTTPS) |
| Backup externo do banco (S3, R2 etc.) | Centavos a poucos dólares/mês | Recomendado |
| E-mail transacional (Resend: link do cartão para o cliente) | Plano gratuito com limite mensal (confira os preços atuais) | Recomendado |
| D-U-N-S (para conta Apple de pessoa jurídica) | Gratuito | Sim, para empresas |
| InfinitePay (recebimento das assinaturas) | Taxas do Link de Pagamento da conta | Sim, para cobrar os planos |

Valores de referência; confira os preços atuais de cada fornecedor.

## Limitações das plataformas

**Apple Wallet**
* Exige HTTPS válido para o web service; sem ele o passe não se atualiza.
* A notificação de uma mudança só aparece se o campo tiver `changeMessage` e o cliente não tiver desligado as notificações daquele passe.
* O iOS pode atrasar ou agrupar atualizações (economia de bateria, modo avião).
* Só funciona em iPhone e Apple Watch. Em outros aparelhos, o `.pkpass` não abre.
* O certificado do Pass Type ID **expira**: renove antes do vencimento. Se ele expirar, novos passes deixam de ser aceitos e os pushes param.

**Google Wallet**
* Até a aprovação de publicação, só contas de teste veem os cartões.
* O Google limita as notificações de mensagens (`TEXT_AND_NOTIFY`) a poucas por cartão a cada 24 h. O excedente entra no cartão sem notificar.
* O logotipo precisa estar em uma URL pública por HTTPS.
* Exige o app Google Wallet; está disponível só em países atendidos pelo Google.

**Gerais**
* Nenhuma carteira permite enviar mensagens a quem removeu o cartão do celular.
* As carteiras não informam ao ClubPay se o cliente leu a notificação.

## Limitações desta versão do ClubPay
* **SQLite** em um único servidor: atende bem a centenas de empresas e milhões de transações, mas não permite rodar várias instâncias em paralelo.
  Para escalar horizontalmente, migre para PostgreSQL (consultas em SQL padrão, concentradas em `src/services` e `src/routes`).
* **Rate limit em memória**: ele zera quando o processo reinicia e não é compartilhado entre instâncias. Com várias instâncias, use Redis.
* E-mail só para o link do cartão (no cadastro e quando o cliente tenta se cadastrar de novo). Sem recuperação de senha por e-mail e sem SMS.
* O aniversário do cliente fica guardado, mas o envio de presente de aniversário ainda não é automático.
* Assinaturas pela InfinitePay (Checkout Integrado): cada mensalidade ou anuidade é um link de pagamento avulso,
  porque a InfinitePay não oferece cobrança recorrente automática nessa API. O painel avisa quando o plano está perto de vencer.
* Sem painel de superadministrador.
* Sem autenticação em dois fatores (recomendado adicionar TOTP para proprietários).
* Pontos não expiram automaticamente.
* Um Pass Type ID da Apple para toda a plataforma.

'use strict';
/**
 * E-mail transacional pela API da Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Configuração: RESEND_API_KEY e EMAIL_FROM (ex.: "ClubPay <cartao@seudominio.com.br>", com o domínio verificado na Resend).
 * Sem configuração, nada é enviado e as telas não dizem que foi.
 */
const config = require('../config');
const { html } = require('../views/html');
const i18n = require('../i18n');
const { t } = i18n;

const configured = () => Boolean(config.mail.resendKey && config.mail.from);

async function send({ to, subject, htmlBody, text }) {
  if (!configured()) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.mail.resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.mail.from, to: [to], subject, html: htmlBody, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`[ClubPay] e-mail não enviado (Resend ${res.status}): ${(await res.text()).slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error('[ClubPay] e-mail não enviado:', e.message);
    return false;
  }
}

/** Link do cartão para o próprio cliente. */
function cardEmail({ name, companyName, programName, cardUrl, accent = '#5c2d0e' }) {
  const first = String(name || '').trim().split(/\s+/)[0] || t('Olá');
  const subject = t('Seu cartão {programa}', { programa: programName });
  const text = `${t('{nome}, seu cartão de fidelidade de {loja} está pronto.', { nome: first, loja: companyName })}\n\n`
    + `${t('Abra o link para ver seus selos ou pontos e adicionar o cartão à carteira do celular:')}\n${cardUrl}\n\n`
    + t('Este link é pessoal: não compartilhe.');
  const htmlBody = String(html`<!DOCTYPE html><html lang="${i18n.info().html}"><body style="margin:0;background:#f4f1ee;font-family:Arial,Helvetica,sans-serif;color:#1b1410">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ee;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden">
  <tr><td style="background:${accent};padding:26px 28px;color:#ffffff">
    <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85">Cartão fidelidade</div>
    <div style="font-size:24px;font-weight:bold;margin-top:6px">${companyName}</div>
  </td></tr>
  <tr><td style="padding:28px">
    <p style="font-size:18px;font-weight:bold;margin:0 0 10px">${first}, seu cartão está pronto!</p>
    <p style="font-size:15px;line-height:1.5;margin:0 0 22px;color:#4a403a">Abra o cartão para acompanhar seus selos ou pontos e adicioná-lo à carteira do celular (Apple Wallet ou Google Wallet).</p>
    <p style="margin:0 0 22px"><a href="${cardUrl}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:12px">Abrir meu cartão</a></p>
    <p style="font-size:12px;line-height:1.5;color:#8a817c;margin:0">Este link é pessoal: não compartilhe. Se você não se cadastrou em ${companyName}, ignore este e-mail.</p>
  </td></tr>
</table>
<p style="font-size:12px;color:#8a817c">Cartão digital por ClubPay</p>
</td></tr></table></body></html>`);
  return { subject, htmlBody, text };
}

/** Fonte dos e-mails: Geist onde o leitor aceita fontes web (Apple Mail, iPhone); no Gmail cai na fonte do sistema. */
const EMAIL_FONT = "'Geist','Helvetica Neue',Helvetica,Arial,sans-serif";
const EMAIL_HEAD = html`<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>@import url('https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap');
a{text-decoration:none}@media (max-width:560px){.px{padding-left:24px!important;padding-right:24px!important}.h1{font-size:24px!important}}</style></head>`;

/** Boas-vindas para quem acabou de criar a conta do estabelecimento. */
function welcomeEmail({ ownerName, companyName, trialDays, panelUrl, plansUrl }) {
  const first = String(ownerName || '').trim().split(/\s+/)[0] || 'Olá';
  const days = Number(trialDays) || 0;
  const trial = days > 0 ? `${days} ${days === 1 ? 'dia' : 'dias'}, com tudo liberado` : '';
  const subject = `Bem-vindo ao ClubPay, ${companyName}`;
  const text = `${first}, a conta de ${companyName} foi criada.\n\n`
    + (days > 0 ? `Você tem ${days} ${days === 1 ? 'dia grátis' : 'dias grátis'}, com tudo liberado.\n\n` : '')
    + 'Próximos passos:\n'
    + '1. Configure seu programa de fidelidade (selos ou pontos) e o prêmio.\n'
    + '2. Compartilhe a página de cadastro com seus clientes: cada um recebe o cartão por e-mail e na carteira do celular.\n'
    + '3. Use o caixa para dar selos ou pontos lendo o QR Code do cartão.\n\n'
    + `Abrir o painel: ${panelUrl}\n`
    + `Planos e pagamento: ${plansUrl}\n`;
  const logo = `${config.baseUrl}/static/email/clubpay-logo.png`;
  const steps = [
    ['Monte seu programa', 'Escolha selos ou pontos e defina o prêmio do cliente.'],
    ['Divulgue no balcão', 'Cada cliente recebe o cartão por e-mail e na carteira do celular.'],
    ['Pontue no caixa', 'Leia o QR Code do cartão para dar selos ou pontos.'],
  ];
  const F = EMAIL_FONT;
  const htmlBody = String(html`<!DOCTYPE html><html lang="pt-BR">${EMAIL_HEAD}
<body style="margin:0;padding:0;background:#f4f4f5;font-family:${F};color:#0d0d0f;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${first}, sua conta no ClubPay está pronta.${trial ? ` Teste grátis: ${trial}.` : ''}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5"><tr><td align="center" style="padding:36px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
  <tr><td style="padding:0 6px 18px"><img src="${logo}" width="112" height="36" alt="ClubPay" style="display:block;border:0;width:112px;height:auto;font:700 22px ${F};color:#4a1a06"></td></tr>
  <tr><td style="background:#ffffff;border:1px solid #e7e7ea;border-radius:16px;overflow:hidden">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="height:4px;line-height:4px;font-size:0;background:#ed660d;background-image:linear-gradient(90deg,#ffa21f,#e8650a)">&nbsp;</td></tr>
      <tr><td class="px" style="padding:36px 40px 8px">
        <p style="margin:0 0 14px;font:600 12px/1 ${F};letter-spacing:1.6px;text-transform:uppercase;color:#e8650a">Bem-vindo ao ClubPay</p>
        <h1 class="h1" style="margin:0 0 12px;font:600 28px/1.2 ${F};letter-spacing:-.6px;color:#0d0d0f">${first}, sua conta está pronta.</h1>
        <p style="margin:0;font:400 15px/1.6 ${F};color:#52525b">O programa de fidelidade da <strong style="color:#0d0d0f;font-weight:600">${companyName}</strong> já existe. Agora é só configurar e começar a trazer seus clientes de volta.</p>
      </td></tr>
      ${trial ? html`<tr><td class="px" style="padding:22px 40px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff6ef;border:1px solid #fde0cb;border-radius:12px">
          <tr><td style="padding:14px 16px;font:500 14px/1.4 ${F};color:#7c2d0a"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#ed660d;margin-right:10px;vertical-align:middle"></span><strong style="font-weight:600;color:#0d0d0f">Teste grátis:</strong> ${trial}.</td></tr>
        </table></td></tr>` : ''}
      <tr><td class="px" style="padding:28px 40px 4px">
        <p style="margin:0 0 14px;font:600 13px/1 ${F};color:#0d0d0f">Três passos para começar</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${steps.map(([t, d], i) => html`<tr>
            <td width="40" valign="top" style="padding:0 0 16px"><div style="width:28px;height:28px;border-radius:8px;background:#f4f4f5;border:1px solid #e7e7ea;text-align:center;font:600 13px/28px ${F};color:#0d0d0f">${i + 1}</div></td>
            <td valign="top" style="padding:0 0 16px"><p style="margin:3px 0 2px;font:600 15px/1.35 ${F};color:#0d0d0f">${t}</p><p style="margin:0;font:400 14px/1.5 ${F};color:#71717a">${d}</p></td>
          </tr>`)}
        </table>
      </td></tr>
      <tr><td class="px" style="padding:8px 40px 36px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#0d0d0f">
          <a href="${panelUrl}" style="display:inline-block;padding:14px 22px;font:600 15px/1 ${F};color:#ffffff;text-decoration:none;border-radius:10px">Abrir meu painel &rarr;</a>
        </td></tr></table>
        <p style="margin:16px 0 0;font:400 13px/1.5 ${F};color:#71717a">Quer ver os planos? <a href="${plansUrl}" style="color:#e8650a;font-weight:600;text-decoration:none">Planos e pagamento</a></p>
      </td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:22px 6px 0;font:400 12px/1.6 ${F};color:#a1a1aa">
    Você recebeu este e-mail porque criou uma conta no ClubPay. Se não foi você, ignore esta mensagem.<br>
    <span style="color:#71717a">ClubPay</span> · cartão de fidelidade digital
  </td></tr>
</table>
</td></tr></table></body></html>`);
  return { subject, htmlBody, text };
}

/**
 * Lembrete de vencimento do plano (ou do teste grátis) para o dono do estabelecimento.
 * kind: 'antes' (faltam poucos dias), 'hoje' (vence nas próximas horas), 'vencido' (já venceu),
 *       'trial_fim' (teste termina em breve), 'trial_vencido' (teste terminou).
 */
function renewalEmail({ ownerName, companyName, planName, kind, daysLeft, untilText, renewUrl }) {
  const first = String(ownerName || '').trim().split(/\s+/)[0] || 'Olá';
  const plano = planName ? `o plano ${planName}` : 'o plano';
  const dias = `${daysLeft} ${daysLeft === 1 ? 'dia' : 'dias'}`;
  const T = {
    antes: {
      subject: `Seu plano ClubPay vence em ${dias}`,
      title: `${first}, ${plano} vence em ${dias}.`,
      body: `O plano de ${companyName} vence em ${untilText}. Renove antes para o painel e o caixa continuarem funcionando sem interrupção. Os dias que faltam não se perdem: o novo período é somado.`,
      cta: 'Renovar agora',
    },
    hoje: {
      subject: 'Seu plano ClubPay vence em menos de 24 horas',
      title: `${first}, ${plano} vence em menos de 24 horas.`,
      body: `O plano de ${companyName} vence em ${untilText}. Depois disso o painel e o caixa ficam fechados até a renovação. Renove agora pelo Pix ou cartão.`,
      cta: 'Renovar agora',
    },
    vencido: {
      subject: 'Seu plano ClubPay venceu',
      title: `${first}, ${plano} venceu.`,
      body: `O plano de ${companyName} venceu em ${untilText}, e o painel e o caixa estão fechados. Seus clientes, cartões e pontos continuam salvos: é só renovar para voltar a usar na hora.`,
      cta: 'Renovar e reabrir o painel',
    },
    trial_fim: {
      subject: 'Seu teste grátis do ClubPay termina em breve',
      title: `${first}, seu teste grátis termina em breve.`,
      body: `O teste de ${companyName} termina em ${untilText}. Escolha um plano para continuar usando o painel e o caixa sem interrupção.`,
      cta: 'Escolher um plano',
    },
    trial_vencido: {
      subject: 'Seu teste grátis do ClubPay terminou',
      title: `${first}, seu teste grátis terminou.`,
      body: `O teste de ${companyName} terminou em ${untilText}, e o painel está fechado. Tudo o que você configurou continua salvo: escolha um plano para voltar a usar na hora.`,
      cta: 'Escolher um plano',
    },
  }[kind];
  if (!T) throw new Error(`Lembrete desconhecido: ${kind}`);
  const text = `${T.title}\n\n${T.body}\n\n${T.cta}: ${renewUrl}\n\nPagamento por Pix ou cartão de crédito, pela InfinitePay.`;
  const logo = `${config.baseUrl}/static/email/clubpay-logo.png`;
  const F = EMAIL_FONT;
  const warn = kind === 'vencido' || kind === 'trial_vencido';
  const htmlBody = String(html`<!DOCTYPE html><html lang="pt-BR">${EMAIL_HEAD}
<body style="margin:0;padding:0;background:#f4f4f5;font-family:${F};color:#0d0d0f;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${T.body}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5"><tr><td align="center" style="padding:36px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
  <tr><td style="padding:0 6px 18px"><img src="${logo}" width="112" height="36" alt="ClubPay" style="display:block;border:0;width:112px;height:auto;font:700 22px ${F};color:#4a1a06"></td></tr>
  <tr><td style="background:#ffffff;border:1px solid #e7e7ea;border-radius:16px;overflow:hidden">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="height:4px;line-height:4px;font-size:0;background:${warn ? '#dc2626' : '#ed660d'}">&nbsp;</td></tr>
      <tr><td class="px" style="padding:36px 40px 8px">
        <p style="margin:0 0 14px;font:600 12px/1 ${F};letter-spacing:1.6px;text-transform:uppercase;color:${warn ? '#dc2626' : '#e8650a'}">Assinatura ClubPay</p>
        <h1 class="h1" style="margin:0 0 12px;font:600 26px/1.25 ${F};letter-spacing:-.5px;color:#0d0d0f">${T.title}</h1>
        <p style="margin:0;font:400 15px/1.6 ${F};color:#52525b">${T.body}</p>
      </td></tr>
      <tr><td class="px" style="padding:24px 40px 36px">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#0d0d0f">
          <a href="${renewUrl}" style="display:inline-block;padding:14px 22px;font:600 15px/1 ${F};color:#ffffff;text-decoration:none;border-radius:10px">${T.cta} &rarr;</a>
        </td></tr></table>
        <p style="margin:16px 0 0;font:400 13px/1.5 ${F};color:#71717a">Pagamento por Pix ou cartão de crédito, pela InfinitePay. O plano é liberado assim que o pagamento é confirmado.</p>
      </td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:22px 6px 0;font:400 12px/1.6 ${F};color:#a1a1aa">
    Você recebeu este e-mail porque é responsável pela conta de ${companyName} no ClubPay.<br>
    <span style="color:#71717a">ClubPay</span> · cartão de fidelidade digital
  </td></tr>
</table>
</td></tr></table></body></html>`);
  return { subject: T.subject, htmlBody, text };
}

async function sendWelcome(to, info) {
  return send({ to, ...i18n.run('pt', () => welcomeEmail(info)) }); // leva ao painel, que é em português
}

async function sendCardLink(to, info) {
  return send({ to, ...cardEmail(info) });
}

module.exports = { configured, send, cardEmail, sendCardLink, welcomeEmail, sendWelcome, renewalEmail };

'use strict';
/**
 * E-mail transacional pela API da Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Configuração: RESEND_API_KEY e EMAIL_FROM (ex.: "ClubPay <cartao@seudominio.com.br>", com o domínio verificado na Resend).
 * Sem configuração, nada é enviado e as telas não dizem que foi.
 */
const config = require('../config');
const { html } = require('../views/html');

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
  const first = String(name || '').trim().split(/\s+/)[0] || 'Olá';
  const subject = `Seu cartão ${programName}`;
  const text = `${first}, seu cartão de fidelidade de ${companyName} está pronto.\n\n`
    + `Abra o link para ver seus selos ou pontos e adicionar o cartão à carteira do celular:\n${cardUrl}\n\n`
    + 'Este link é pessoal: não compartilhe.';
  const htmlBody = String(html`<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#f4f1ee;font-family:Arial,Helvetica,sans-serif;color:#1b1410">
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

async function sendCardLink(to, info) {
  return send({ to, ...cardEmail(info) });
}

module.exports = { configured, send, cardEmail, sendCardLink };

'use strict';
/**
 * Página de inscrição do cliente final (/c/:slug) e tela de "cartão pronto".
 * Também gera a prévia estática do GitHub Pages (demo: true), que o join-demo.js preenche com o cartão do montador.
 */
const { html, raw, fmtInt } = require('./html');
const { customerPage, storeSocial, flashBox, brandFor, asset } = require('./layout');
const { csrfField, pushInvite } = require('./components');

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
/** Cor de destaque (título e botões): a do cartão, ou um tom escuro se ela for clara demais para texto branco. */
const accentFor = (bg) => (luminance(bg) < 0.32 ? bg : '#3b2416');
const initials = (s) => String(s || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || 'C';

const star = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" fill="currentColor"/></svg>`;
const gift = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2.5 0-4.5-1-4.5-2.6C7.5 3 9.6 2.4 12 7zm0 0c2.5 0 4.5-1 4.5-2.6C16.5 3 14.4 2.4 12 7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const check = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const lock = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const arrow = html`<span aria-hidden="true">→</span>`;

/** O que o programa oferece, a partir do programa e da primeira recompensa ativa. */
function offer(program, rewards) {
  const stamps = program.loyalty_mode === 'stamps';
  const first = (rewards || []).find((r) => r.active !== 0) || null;
  const goal = stamps ? (first && first.points_cost <= 12 ? first.points_cost : 10) : (first ? first.points_cost : 0);
  const reward = first ? first.name : '';
  let rule;
  if (stamps) {
    const per = program.stamps_per_purchase > 1 ? `${program.stamps_per_purchase} selos` : 'um selo';
    rule = first ? `Cada compra soma ${per}. Com ${fmtInt(first.points_cost)} selos, ${reward.toLowerCase()} é seu.` : `Cada compra soma ${per}, que viram recompensas.`;
  } else {
    const per = Number(program.points_per_real) === 1 ? '1 ponto' : `${String(program.points_per_real).replace('.', ',')} pontos`;
    rule = first ? `Cada R$ 1 em compras vale ${per}. Com ${fmtInt(first.points_cost)} pontos, você ganha ${reward.toLowerCase()}.` : `Cada R$ 1 em compras vale ${per}, que viram recompensas.`;
  }
  return { stamps, goal, cost: first ? first.points_cost : 0, reward, rule, unit: stamps ? 'Selos' : 'Pontos' };
}

/** Prévia do link de cadastro. */
function joinSocial(company, program, o) {
  const prize = o.reward ? `Junte ${fmtInt(o.cost)} ${o.unit.toLowerCase()} e ganhe: ${o.reward}.` : `Junte ${o.unit.toLowerCase()} e ganhe recompensas.`;
  return storeSocial(company, program, `Cartão fidelidade · ${company.name}`, `${prize} Cadastre-se em menos de um minuto, sem baixar aplicativo.`);
}

/** Cartão ilustrativo nas cores do programa. */
function joinCard({ companyName, logoUrl, o, client, balance }) {
  const filled = balance == null ? Math.min(3, Math.max(0, o.goal - 1)) : Math.min(balance, o.goal);
  const count = o.stamps ? `${filled}/${o.goal}` : fmtInt(balance == null ? 120 : balance);
  const pct = balance == null ? 40 : o.goal ? Math.min(100, Math.round((balance / o.goal) * 100)) : 0;
  return html`<div class="jn-card" data-j-card>
  <div class="jn-card-head">
    <span class="jn-card-logo" data-j-logo>${logoUrl ? html`<img src="${logoUrl}" alt="" width="34" height="34">` : initials(companyName)}</span>
    <b class="jn-card-name" data-j-name>${companyName}</b>
    <span class="jn-card-count"><small data-j-unit>${o.unit}</small><strong data-j-count>${count}</strong></span>
  </div>
  <div class="jn-card-strip${o.stamps && o.goal > 6 ? ' is-two' : ''}" data-j-strip>
    ${o.stamps
      ? Array.from({ length: o.goal }, (_, i) => (i === o.goal - 1 ? html`<i class="st gift">${gift}</i>` : html`<i class="st${i < filled ? ' on' : ''}">${i < filled ? star : ''}</i>`))
      : html`<span class="jn-pts"><i class="st on">${star}</i><span class="bar"><span style="width:${pct}%"></span></span><i class="st gift">${gift}</i></span>`}
  </div>
  <div class="jn-card-foot">
    <span><small>Prêmio</small><b data-j-reward-card>${o.reward || 'Recompensas'}</b></span>
    <span class="r"><small>Cliente</small><b data-j-client>${client}</b></span>
  </div>
</div>`;
}

function shell({ company, program, logoUrl, o, panel, demo, demoBack, assetBase, client, balance }) {
  const bg = program.bg_color;
  const style = `--jn-bg:${bg};--jn-fg:${program.fg_color};--jn-label:${program.label_color};--jn-accent:${accentFor(bg)}`;
  return html`<div class="jn" style="${style}" data-j-root>
  ${demo ? html`<div class="jn-demo-bar" role="note"><span><b>Prévia</b> da página onde os seus clientes se cadastram. Nesta demonstração nada é enviado.</span>
    <a href="${demoBack || './crie-seu-cartao.html'}">← Voltar ao montador</a></div>` : ''}
  <header class="jn-top">
    <span class="jn-brand"><span class="jn-brand-logo" data-j-logo-top>${logoUrl ? html`<img src="${logoUrl}" alt="" width="34" height="34">` : initials(company.name)}</span><b data-j-name-top>${company.name}</b></span>
  </header>
  <div class="jn-grid">
    <section class="jn-intro">
      <p class="jn-chip"><i aria-hidden="true"></i>Cartão fidelidade</p>
      <h1><span class="jn-nw">Cadastre-se</span> e ganhe <span class="jn-accent" data-j-reward>${o.reward ? o.reward.toLowerCase() : 'recompensas'}</span></h1>
      <p class="jn-lead" data-j-rule>${o.rule}</p>
    </section>
    <div class="jn-stage">
      ${joinCard({ companyName: company.name, logoUrl, o, client, balance })}
      ${balance == null ? html`<p class="jn-caption">Exemplo do cartão</p>` : ''}
    </div>
    <section class="jn-panel" aria-live="polite" data-j-panel>${panel}</section>
    <ol class="jn-steps">
      <li><span>Passo 1</span><b>Cadastre-se</b><small>Leva 30 segundos, uma vez só</small></li>
      <li><span>Passo 2</span><b>Guarde no celular</b><small>Apple Wallet ou Google Wallet, sem aplicativo</small></li>
      <li><span>Passo 3</span><b>Mostre no caixa</b><small>e acumule ${o.stamps ? 'selos' : 'pontos'} a cada compra</small></li>
    </ol>
  </div>
  <section class="jn-privacy" id="privacidade" aria-labelledby="pv-t">
    <h2 id="pv-t">Política de privacidade</h2>
    <p><b>Quem cuida dos dados:</b> <span data-j-name-pv>${company.name}</span>, com a plataforma ClubPay.
      <b>Quais dados:</b> nome, e-mail, aniversário (se você informar) e o histórico de ${o.stamps ? 'selos' : 'pontos'} e resgates.
      <b>Para quê:</b> emitir e atualizar o seu cartão de fidelidade e, só se você aceitar, mandar avisos de presentes e novidades no cartão.
      <b>Seus direitos (LGPD):</b> você pode pedir acesso, correção ou exclusão dos seus dados ao estabelecimento. Os avisos podem ser desligados a qualquer momento na página do seu cartão.${demo ? '' : html` <a href="/privacidade" target="_blank" rel="noopener">Ver a política completa da plataforma</a>.`}</p>
  </section>
  <footer class="jn-foot"><span>Cartão digital para Apple Wallet e Google Wallet. Sem aplicativo.</span>${brandFor(assetBase || '/static/')}</footer>
</div>
${demo ? html`<script src="${asset('join-demo.js', assetBase)}" defer></script>` : ''}`;
}

function form(res, { company, o, values = {}, error = null, demo = false, mailOn = false }) {
  const v = (k) => values[k] || '';
  const sel = (k, val) => (String(v(k)) === String(val) ? raw(' selected') : '');
  return html`<form class="jn-form" method="post" action="${demo ? '#' : `/c/${company.slug}`}" novalidate data-j-form>
  ${demo ? '' : csrfField(res)}
  <p class="jn-kicker">Passo 1</p>
  <h2>Seus dados</h2>
  ${flashBox(error && { type: 'error', message: error })}
  <p class="jn-err" data-j-err hidden></p>
  <label class="jn-field"><span>Nome <i aria-hidden="true">*</i></span><input name="name" required maxlength="80" autocomplete="name" value="${v('name')}" placeholder="Seu nome"></label>
  <label class="jn-field"><span>E-mail <i aria-hidden="true">*</i></span><input name="email" type="email" required maxlength="254" autocomplete="email" inputmode="email" value="${v('email')}" placeholder="voce@email.com"></label>
  <fieldset class="jn-birth">
    <legend>Aniversário <small>· opcional</small></legend>
    <div class="jn-birth-row">
      <select name="birth_day" aria-label="Dia do aniversário" autocomplete="bday-day"><option value="">Dia</option>${Array.from({ length: 31 }, (_, i) => html`<option value="${i + 1}"${sel('birth_day', i + 1)}>${i + 1}</option>`)}</select>
      <select name="birth_month" aria-label="Mês do aniversário" autocomplete="bday-month"><option value="">Mês</option>${MONTHS.map((m, i) => html`<option value="${i + 1}"${sel('birth_month', i + 1)}>${m}</option>`)}</select>
    </div>
    <p class="jn-help">Assim <span data-j-name-help>${company.name}</span> pode lembrar do seu dia.</p>
  </fieldset>
  <label class="jn-check"><input type="checkbox" name="privacy" value="1" required${values.privacy ? raw(' checked') : ''}><span>Li e aceito a <a href="#privacidade">política de privacidade</a></span></label>
  <label class="jn-optin">
    <span class="jn-optin-txt"><small class="jn-kicker"><i aria-hidden="true"></i>Presentes e novidades</small>
      <b>Sim, quero receber os avisos</b>
      <span>Presentes, recompensas e novidades de <span data-j-name-opt>${company.name}</span> direto no cartão do celular. Sem spam: dá para desligar quando quiser.</span></span>
    <input type="checkbox" name="marketing_consent" value="1"${values.marketing_consent ? raw(' checked') : ''}>
  </label>
  <button class="jn-btn" type="submit">Quero meu cartão ${arrow}</button>
  <p class="jn-safe">${lock}<span>Seus dados ficam com <span data-j-name-safe>${company.name}</span> e o ClubPay, só para o programa de fidelidade.${mailOn ? ' O link do cartão também vai para o seu e-mail.' : ''}</span></p>
</form>`;
}

function maskEmail(e) {
  const [user, dom] = String(e || '').split('@');
  if (!dom) return '';
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, user.length - 2)))}@${dom}`;
}

/** Painel de sucesso. */
function donePanel(res, { o, token, companyName, emailSent, email, consent, optinDone, wallets, googleUrl, demo = false }) {
  const walletBtns = demo
    ? html`<div class="jn-wallets"><span class="jn-wallet is-off" aria-disabled="true">Adicionar à Apple Wallet</span><span class="jn-wallet is-off" aria-disabled="true">Adicionar à Google Wallet</span></div>
      <p class="jn-note">Na página real, estes botões guardam o cartão no celular do cliente.</p>`
    : html`<div class="jn-wallets">
      ${wallets.apple.configured ? html`<a class="jn-wallet" href="/cartao/${token}/apple.pkpass" download>Adicionar à Apple Wallet</a>` : ''}
      ${wallets.google.configured && googleUrl ? html`<a class="jn-wallet" href="${googleUrl}" rel="noopener">Adicionar à Google Wallet</a>` : ''}
    </div>`;
  const noWallet = !demo && !wallets.apple.configured && !(wallets.google.configured && googleUrl);
  return html`<div class="jn-done">
  <span class="jn-ok">${check}</span>
  <h2>Pronto, o cartão é seu!</h2>
  <p>${noWallet ? 'Guarde o link do seu cartão' : 'Guarde no celular'}: ${o.stamps ? 'vamos somar seus selos a cada visita' : 'seus pontos entram a cada compra'}.
    ${demo ? 'Esta é só uma prévia: nenhum e-mail foi enviado. Na página real, o link do cartão vai para o e-mail do cliente.' : emailSent ? html`Também enviamos o link para <b>${maskEmail(email)}</b>.` : ''}</p>
  ${!consent && !optinDone ? html`<form class="jn-optin is-cta" method="post" action="${demo ? '#' : `/cartao/${token}/avisos`}" data-j-optin>
    ${demo ? '' : csrfField(res)}<input type="hidden" name="on" value="1"><input type="hidden" name="volta" value="pronto">
    <small class="jn-kicker"><i aria-hidden="true"></i>Presentes e novidades</small>
    <b>Quer que avisemos dos presentes?</b>
    <span>Presentes, recompensas e novidades direto no cartão do celular. Sem spam: dá para desligar quando quiser.</span>
    <button class="jn-btn" type="submit">Sim, quero receber ${arrow}</button>
  </form>` : optinDone ? html`<p class="jn-good">${check}<span>Combinado! Você vai receber os avisos no cartão.</span></p>` : ''}
  ${walletBtns}
  ${demo ? '' : pushInvite(res, { token, companyName, consent, compact: true })}
  ${demo ? html`<span class="jn-btn jn-btn-ghost" aria-disabled="true">Abrir meu cartão</span>`
    : html`<a class="jn-btn ${noWallet ? '' : 'jn-btn-ghost'}" href="/cartao/${token}">Abrir meu cartão ${arrow}</a>`}
  ${noWallet ? html`<p class="jn-note">Este programa ainda não ativou a Apple Wallet e a Google Wallet. Salve a página do cartão nos favoritos para mostrar no caixa.</p>` : ''}
</div>`;
}

function join(res, { company, program, rewards, values, error, logoUrl, demo = false, demoBack, assetBase, mailOn = false }) {
  const o = offer(program, rewards);
  return customerPage(`Cadastro · ${company.name}`, shell({
    company, program, logoUrl, o, demo, demoBack, assetBase, client: 'Você',
    panel: html`${form(res, { company, o, values, error, demo, mailOn })}
      ${demo ? html`<template data-j-done>${donePanel(res, { o, demo: true, consent: false })}</template>` : ''}`,
  }), program, { bodyClass: 'customer join-page', assetBase, social: demo ? null : joinSocial(company, program, o) });
}

function joinDone(res, { ctx, logoUrl, emailSent, optinDone, wallets, googleUrl }) {
  const { card: k, program, rewards } = ctx;
  const o = offer(program, rewards);
  const company = { name: k.company_name, slug: k.company_slug };
  const first = String(k.customer_name).trim().split(/\s+/)[0];
  return customerPage(`Cartão pronto · ${company.name}`, shell({
    company, program, logoUrl, o, client: first, balance: k.points_balance,
    panel: donePanel(res, { o, token: k.public_token, companyName: k.company_name, emailSent, email: k.customer_email, consent: !!k.marketing_consent, optinDone, wallets, googleUrl }),
  }), program, { bodyClass: 'customer join-page', social: joinSocial(company, program, o) });
}

function joinExists(res, { company, program, rewards, logoUrl, emailSent }) {
  const o = offer(program, rewards);
  return customerPage(`Cadastro · ${company.name}`, shell({
    company, program, logoUrl, o, client: 'Você',
    panel: html`<div class="jn-done">
      <span class="jn-ok">${check}</span>
      <h2>Você já participa!</h2>
      <p>${emailSent ? 'Já existe um cartão para este e-mail. Enviamos o link do cartão para ele: confira sua caixa de entrada.'
        : 'Já existe um cartão para este e-mail. Para proteger seus dados, o link não aparece aqui: peça ao atendente para mostrar o QR do seu cartão.'}</p>
      <a class="jn-btn jn-btn-ghost" href="/c/${company.slug}">Voltar</a>
    </div>`,
  }), program, { bodyClass: 'customer join-page', social: joinSocial(company, program, o) });
}

module.exports = { joinSocial, join, joinDone, joinExists, offer, accentFor, star, gift, maskEmail };

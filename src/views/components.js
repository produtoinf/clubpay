'use strict';
const QRCode = require('qrcode');
const { html, raw, fmtInt } = require('./html');
const push = require('../services/push');

/** QR em SVG gerado de forma síncrona (usado nas ilustrações e prévias). */
function qrSvgSync(text) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(y, x)) d += `M${x},${y}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#111" d="${d}"/></svg>`;
}

const csrfField = (res) => html`<input type="hidden" name="_csrf" value="${res.locals.csrf}">`;
const idemField = (key) => html`<input type="hidden" name="idem" value="${key}">`;

/**
 * Prévia de um cartão no estilo de passe de carteira (layout "store card").
 * Ilustração do visual; o cartão real é renderizado pelo app da carteira.
 */
function passCard({ programName, companyName, memberName, points, unit, stampsGoal = 0, nextLabel, nextValue, bg, fg, label, logoUrl, qrSvg, serial, status }) {
  const goal = Math.min(20, stampsGoal);
  return html`<div class="pass" style="--pass-bg:${bg};--pass-fg:${fg};--pass-label:${label}">
  <div class="pass-head">
    <div class="pass-logo">${logoUrl ? html`<img src="${logoUrl}" alt="" width="28" height="28">` : html`<span class="pass-logo-ph" aria-hidden="true">${(companyName || 'C').slice(0, 1)}</span>`}<span>${programName}</span></div>
    <div class="pass-points"><span class="pass-label">${unit?.upper || 'PONTOS'}</span><strong>${fmtInt(points)}</strong></div>
  </div>
  ${goal ? html`<div class="pass-strip pass-stamps" aria-hidden="true">${Array.from({ length: goal }, (_, i) => html`<i class="${i < points ? 'on' : ''}"></i>`)}</div>`
    : html`<div class="pass-strip" aria-hidden="true"></div>`}
  <div class="pass-row">
    <div><span class="pass-label">MEMBRO</span><span class="pass-value">${memberName}</span></div>
  </div>
  <div class="pass-row">
    <div><span class="pass-label">${nextLabel || 'PRÓXIMA RECOMPENSA'}</span><span class="pass-value small">${nextValue || '—'}</span></div>
    ${status ? html`<div><span class="pass-label">STATUS</span><span class="pass-value small">${status}</span></div>` : ''}
  </div>
  <div class="pass-qr">${raw(qrSvg || qrSvgSync(`CP:${serial || 'EXEMPLO'}`))}${serial ? html`<small>${serial}</small>` : ''}</div>
</div>`;
}

/**
 * Cartão da prévia em Programa. Traz as duas versões (pontos e selos); public/app.js mostra a do tipo escolhido.
 * modes: { points: { have, goal }, stamps: { have, goal } }
 */
function programCard({ programName, companyName, logoUrl, mode, modes, rewardName, bg, fg, label }) {
  const only = (m) => raw(`data-card-mode="${m}"${m === mode ? '' : ' hidden'}`);
  const { points, stamps } = modes;
  const left = (n, one, many) => `${n === 1 ? 'Falta' : 'Faltam'} ${fmtInt(n)} ${n === 1 ? one : many}`;
  const check = html`<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const gift = html`<svg viewBox="0 0 24 24"><path d="M5 11h14v9H5zM4 7h16v4H4zM12 7v13M12 7C9 7 7.5 6 7.5 4.700 7.500 3 10 2.700 12 7zM12 7c3 0 4.500-1 4.500-2.300C16.500 3 14 2.700 12 7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  const cols = stamps.goal <= 10 ? 5 : 7;
  return html`<div class="pcard" style="--pass-bg:${bg};--pass-fg:${fg};--pass-label:${label}">
  <div class="pc-head">
    <span class="pc-logo">${logoUrl ? html`<img src="${logoUrl}" alt="">` : html`<b aria-hidden="true">${(companyName || 'C').slice(0, 1).toUpperCase()}</b>`}</span>
    <span class="pc-title"><strong data-card-name>${programName}</strong><small>Cartão fidelidade</small></span>
  </div>
  <div class="pc-main" ${only('stamps')}>
    <div class="pc-count"><span class="pc-label">Selos</span><span class="pc-num"><strong>${fmtInt(stamps.have)}</strong> de ${fmtInt(stamps.goal)}</span></div>
    <div class="pc-stamps" style="--cols:${cols}" aria-hidden="true">${Array.from({ length: stamps.goal }, (_, i) => html`<i class="${i < stamps.have ? 'on' : i === stamps.goal - 1 ? 'gift' : ''}">${i < stamps.have ? check : i === stamps.goal - 1 ? gift : i + 1}</i>`)}</div>
  </div>
  <div class="pc-main" ${only('points')}>
    <div class="pc-count"><span class="pc-label">Saldo</span><span class="pc-num"><strong class="is-big">${fmtInt(points.have)}</strong> pontos</span></div>
    <div class="pc-bar" aria-hidden="true"><span style="width:${Math.min(100, Math.round((points.have / points.goal) * 100))}%"></span></div>
  </div>
  <div class="pc-reward">${gift}<span><span class="pc-label">Próxima recompensa</span><strong>${rewardName || 'Sua recompensa'}</strong>
    <em ${only('stamps')}>${left(stamps.goal - stamps.have, 'selo', 'selos')}</em><em ${only('points')}>${left(points.goal - points.have, 'ponto', 'pontos')}</em></span></div>
  <div class="pc-foot"><div><span class="pc-label">Cliente</span><strong>Nome do cliente</strong>
      <span class="pc-label pc-gap">Código</span><code>K7M2 9QXD 4HTP</code></div>
    <div class="pc-qr">${raw(qrSvgSync('CP:EXEMPLO'))}</div></div>
</div>`;
}

/** Convite para receber as mensagens da loja neste celular. Fica escondido sem JavaScript; public/app.js mostra o estado certo. */
function pushInvite(res, { token, companyName, consent, compact = false }) {
  return html`<div class="push-box${compact ? ' is-compact' : ''}" data-push="/cartao/${token}/push" data-push-key="${push.publicKey()}" data-push-consent="${consent ? 1 : 0}" hidden>${csrfField(res)}
  <div data-push-state="ask" hidden>
    <b>Receba as mensagens de ${companyName} neste celular</b>
    <span>Promoções e presentes chegam na tela, como uma mensagem. Dá para desligar quando quiser.</span>
    <button class="push-btn" type="button" data-push-on>Ativar mensagens</button>
    <span class="push-err" role="alert" data-push-err hidden>Não deu certo agora. Confira a internet e tente de novo.</span>
  </div>
  <p data-push-state="on" role="status" hidden><b>Mensagens ativadas neste celular.</b> Você vai receber as novidades de ${companyName} aqui.</p>
  <p data-push-state="blocked" hidden><b>As notificações estão bloqueadas neste navegador.</b> Para receber as mensagens, toque no cadeado ao lado do endereço, libere as notificações e volte aqui.</p>
  <div data-push-state="ios" hidden><b>Para receber as mensagens no iPhone:</b>
    <ol><li>No Safari, toque em <b>Compartilhar</b>.</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li><li>Abra o cartão pelo novo ícone e toque em <b>Ativar mensagens</b>.</li></ol></div>
  <p data-push-state="other" hidden><b>Quer receber as mensagens de ${companyName}?</b> Abra esta página no Chrome do seu celular.</p>
</div>`;
}

/** Mockup de iPhone (ilustrativo, sem logotipos) mostrando uma pilha de passes estilo Wallet. */
function iphoneMockup(inner, { label = 'Ilustração de um iPhone exibindo um cartão de fidelidade ClubPay na carteira digital' } = {}) {
  return html`<figure class="iphone" role="img" aria-label="${label}">
  <div class="iphone-frame">
    <span class="iphone-btn iphone-btn-a" aria-hidden="true"></span><span class="iphone-btn iphone-btn-b" aria-hidden="true"></span><span class="iphone-btn iphone-btn-c" aria-hidden="true"></span>
    <div class="iphone-screen">
      <div class="ios-status" aria-hidden="true"><span>9:41</span><span class="island"></span><span class="ios-icons"><i class="sig"></i><i class="wifi"></i><i class="bat"></i></span></div>
      <div class="ios-wallet-head" aria-hidden="true"><strong>Carteira</strong><span class="ios-plus">+</span></div>
      ${inner}
      <span class="home-indicator" aria-hidden="true"></span>
    </div>
  </div>
</figure>`;
}

/** Prévia ilustrativa de um cartão no estilo Google Wallet (aparelho Android genérico). */
function androidMockup({ programName, companyName, memberName, points, bg, unit }) {
  return html`<figure class="android" role="img" aria-label="Ilustração de um celular Android exibindo o cartão ClubPay na Google Wallet">
  <div class="android-frame"><div class="android-screen">
    <div class="and-status" aria-hidden="true"><span>9:41</span><span class="punch"></span><span>▾ ▮</span></div>
    <div class="gw-card" style="--gw-bg:${bg}">
      <div class="gw-top"><span class="gw-logo">${companyName.slice(0, 1)}</span><span>${companyName}</span></div>
      <div class="gw-title">${programName}</div>
      <div class="gw-grid"><div><small>${unit?.title || 'Pontos'}</small><strong>${fmtInt(points)}</strong></div><div><small>Membro</small><strong>${memberName}</strong></div></div>
      <div class="gw-qr">${raw(qrSvgSync('CP:EXEMPLO-GOOGLE'))}</div>
    </div>
    <div class="gw-list" aria-hidden="true"><span></span><span></span></div>
  </div></div>
</figure>`;
}

function progressBar(value, max, label) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 100;
  return html`<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.min(value, max)}" aria-label="${label}">
  <span style="width:${pct}%"></span></div>`;
}

function emptyState(title, text, action = '') {
  return html`<div class="empty"><strong>${title}</strong><p class="muted">${text}</p>${action}</div>`;
}

function statusBadge(status) {
  const map = { active: ['Ativo', 'ok'], suspended: ['Suspenso', 'warn'], canceled: ['Cancelado', 'bad'],
    pending: ['Pendente', 'info'], used: ['Utilizado', 'ok'], expired: ['Expirado', 'muted'] };
  const [label, cls] = map[status] || [status, 'muted'];
  return html`<span class="badge badge-${cls}">${label}</span>`;
}

const TX_LABELS = { earn: 'Compra', welcome: 'Boas-vindas', redeem: 'Resgate', adjust: 'Ajuste' };

const ico = (d, cls = '') => html`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICONS = {
  bell: 'M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 20.5a2 2 0 004 0',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2.5 0-4.5-1-4.5-2.6C7.5 3 9.6 2.4 12 7zm0 0c2.5 0 4.5-1 4.5-2.6C16.5 3 14.4 2.4 12 7z',
  chevron: 'M9 6l6 6-6 6',
  card: 'M3.5 6h17v12h-17zM7 10h5M7 14h3M15 10h2',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z',
  wallet: 'M5 7h12l1-3H7zM4 7h16v13H4zM16 13.5h2',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 21c.8-4 4-6 7.5-6s6.7 2 7.5 6',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2M7 7h0M17 7h0M7 17h0',
};
const star = html`<svg viewBox="-1 -1 2 2" aria-hidden="true"><path d="M0,-.95 L.22,-.3 .9,-.29 .36,.12 .56,.77 0,.38 -.56,.77 -.36,.12 -.9,-.29 -.22,-.3Z" fill="currentColor"/></svg>`;

const cupAvatar = html`<span class="cp-avatar"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="24" fill="#fff"/><ellipse cx="22" cy="33" rx="13" ry="3.2" fill="#f6e8de"/><path d="M12 20h20v6a10 10 0 01-20 0z" fill="#fbf4f0" stroke="#efd8c8"/><ellipse cx="22" cy="20" rx="10" ry="2.6" fill="#6b3f1d"/><path d="M32 21.5a4 4 0 010 7" fill="none" stroke="#efd8c8" stroke-width="2"/></svg></span>`;

/** Cabeçalho + cartela de selos (usado no mockup do app e no passe da carteira). */
function stampCardInner({ program, stamps, total }) {
  const pct = Math.round((stamps / total) * 100);
  return html`<div class="cp-card-head">
          ${cupAvatar}
          <span class="cp-card-title"><b>${program}</b><small>Cartão Fidelidade</small></span>
          <span class="cp-gift">${ico(ICONS.gift)}</span>
        </div>
        <div class="cp-stamps">${Array.from({ length: total }, (_, i) => (i < stamps ? html`<span class="st on">${star}</span>` : html`<span class="st"></span>`))}</div>
        <p class="cp-count">${stamps} de ${total} selos</p>
        <div class="cp-bar"><span style="width:${pct}%"></span></div>`;
}

/**
 * Passe de selos no estilo de cartão de carteira digital (ilustração para a landing).
 * O passe real é desenhado pela carteira a partir dos campos do pass.json / objeto Google.
 */
function walletStampPass({ program = 'Café Premium', stamps = 4, total = 10, member = 'Charles Souza', reward = 'Café grátis', serial = 'P3M8WQ2KX7HD' } = {}) {
  return html`<div class="wpass">
  <div class="wpass-card">${stampCardInner({ program, stamps, total })}</div>
  <div class="wpass-fields">
    <div><span class="pass-label">MEMBRO</span><span class="pass-value">${member}</span></div>
    <div class="ta-r"><span class="pass-label">PRÓXIMO PRÊMIO</span><span class="pass-value">${reward}</span></div>
  </div>
  <div class="pass-qr">${raw(qrSvgSync(`CP:${serial}`))}<small>${serial}</small></div>
</div>`;
}

/**
 * Mockup ilustrativo da experiência do cliente ClubPay num celular (selos, próxima recompensa, atalhos).
 * Ilustração de interface; não é um aplicativo oficial de terceiros.
 */
function appMockup({ logoSrc = '/static/logo-mark.svg', name = 'Charles', program = 'Café Premium', stamps = 4, total = 5, reward = 'Café grátis' } = {}) {
  return html`<figure class="phone" role="img" aria-label="Ilustração do cartão fidelidade ClubPay no celular: ${stamps} de ${total} selos, próxima recompensa ${reward}">
  <div class="phone-frame"><div class="phone-screen">
    <div class="cp-status" aria-hidden="true"><span>9:41</span><span class="cp-notch"></span><span class="cp-sys"><i class="sig"></i><i class="wifi"></i><i class="bat"></i></span></div>
    <div class="cp-top" aria-hidden="true">
      <div class="cp-appbar"><span class="cp-app-logo"><img src="${logoSrc}" alt="" width="30" height="22"><b>ClubPay</b></span>${ico(ICONS.bell)}</div>
      <p class="cp-hello">Olá, ${name} <span class="wave">👋</span></p>
      <p class="cp-sub">Acompanhe seus selos e recompensas.</p>
    </div>
    <div class="cp-body" aria-hidden="true">
      <div class="cp-card">
        ${stampCardInner({ program, stamps, total })}
      </div>
      <div class="cp-row cp-next">${ico(ICONS.gift, 'lg')}<span><small>Próxima recompensa</small><b>${reward}</b></span>${ico(ICONS.chevron, 'chev')}</div>
      <div class="cp-list">
        <div class="cp-row">${ico(ICONS.card)}<span>Meus cartões</span>${ico(ICONS.chevron, 'chev')}</div>
        <div class="cp-row">${ico(ICONS.gift)}<span>Recompensas</span>${ico(ICONS.chevron, 'chev')}</div>
        <div class="cp-row">${ico(ICONS.clock)}<span>Histórico de selos</span>${ico(ICONS.chevron, 'chev')}</div>
      </div>
    </div>
    <nav class="cp-tabs" aria-hidden="true">
      <span class="on">${ico(ICONS.home)}<small>Início</small></span>
      <span>${ico(ICONS.wallet)}<small>Cartões</small></span>
      <span class="cp-scan">${ico(ICONS.qr)}</span>
      <span>${ico(ICONS.gift)}<small>Recompensas</small></span>
      <span>${ico(ICONS.user)}<small>Perfil</small></span>
    </nav>
  </div></div>
</figure>`;
}

module.exports = { appMockup, walletStampPass, qrSvgSync, csrfField, idemField, passCard, programCard, pushInvite, iphoneMockup, androidMockup, progressBar, emptyState, statusBadge, TX_LABELS };

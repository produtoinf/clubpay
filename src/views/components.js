'use strict';
const QRCode = require('qrcode');
const { html, raw, fmtInt } = require('./html');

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
function passCard({ programName, companyName, memberName, points, nextLabel, nextValue, bg, fg, label, logoUrl, qrSvg, serial, status }) {
  return html`<div class="pass" style="--pass-bg:${bg};--pass-fg:${fg};--pass-label:${label}">
  <div class="pass-head">
    <div class="pass-logo">${logoUrl ? html`<img src="${logoUrl}" alt="" width="28" height="28">` : html`<span class="pass-logo-ph" aria-hidden="true">${(companyName || 'C').slice(0, 1)}</span>`}<span>${programName}</span></div>
    <div class="pass-points"><span class="pass-label">PONTOS</span><strong>${fmtInt(points)}</strong></div>
  </div>
  <div class="pass-strip" aria-hidden="true"></div>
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
function androidMockup({ programName, companyName, memberName, points, bg }) {
  return html`<figure class="android" role="img" aria-label="Ilustração de um celular Android exibindo o cartão ClubPay na Google Wallet">
  <div class="android-frame"><div class="android-screen">
    <div class="and-status" aria-hidden="true"><span>9:41</span><span class="punch"></span><span>▾ ▮</span></div>
    <div class="gw-card" style="--gw-bg:${bg}">
      <div class="gw-top"><span class="gw-logo">${companyName.slice(0, 1)}</span><span>${companyName}</span></div>
      <div class="gw-title">${programName}</div>
      <div class="gw-grid"><div><small>Pontos</small><strong>${fmtInt(points)}</strong></div><div><small>Membro</small><strong>${memberName}</strong></div></div>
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

module.exports = { qrSvgSync, csrfField, idemField, passCard, iphoneMockup, androidMockup, progressBar, emptyState, statusBadge, TX_LABELS };

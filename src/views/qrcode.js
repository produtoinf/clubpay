'use strict';
const QRCode = require('qrcode');
const { html, raw, fmtInt } = require('./html');
const { appPage, asset } = require('./layout');
const { offer, accentFor, star, gift } = require('./join');
const { readableColors } = require('../services/preview');

// [por folha, nome, medida de cada um]
const FORMATS = [[1, 'Cartaz', 'Folha A4 inteira'], [4, 'Balcão', '4 de 10 × 15 cm'], [9, 'Mesa', '9 de 7 × 10 cm']];

// Nível Q: continua legível com até 25% do desenho coberto ou gasto.
const OPTS = { errorCorrectionLevel: 'Q', color: { dark: '#111111', light: '#ffffff' } };
/** SVG do QR. `margin` em quadradinhos: 4 é a borda branca que os leitores pedem. */
function qrSvg(text, margin = 4) {
  const { modules: m } = QRCode.create(text, OPTS), size = m.size + margin * 2;
  let d = '';
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) d += `M${x + margin} ${y + margin}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#111" d="${d}"/></svg>`;
}
const qrPng = (text) => QRCode.toBuffer(text, { ...OPTS, type: 'png', width: 1600, margin: 4 });

/** Endereço de cadastro da loja sem o "https://", para quem for digitar. */
const shortUrl = (url) => url.replace(/^https?:\/\//, '');

/** A cartela da loja no cartaz: os selos de verdade (até 12) ou uma barra, quando são pontos ou muitos selos. */
function track(o) {
  if (!o.stamps || o.cost > 12) return html`<div class="qp-bar" aria-hidden="true"><i class="on">${star}</i><span><b></b></span><i class="gift">${gift}</i></div>`;
  return html`<div class="qp-stamps" aria-hidden="true">${Array.from({ length: o.goal }, (_, i) =>
    (i === o.goal - 1 ? html`<i class="gift">${gift}</i>` : i < Math.min(3, o.goal - 1) ? html`<i class="on">${star}</i>` : html`<i></i>`))}</div>`;
}

/**
 * Cartaz da loja para imprimir. Todos os tamanhos têm a proporção do A4 e as medidas são relativas à largura do
 * cartaz (cqw em public/qrcode.css): o mesmo desenho serve para 1, 4 ou 9 por folha.
 */
function qrPage(req, res, { program, rewards, joinUrl, logoUrl }) {
  const name = req.user.company.name;
  const o = offer(program, rewards);
  const { bg, fg } = readableColors(program);
  const accent = accentFor(bg) === bg ? bg : '#111111';
  const lead = o.reward ? `Junte ${fmtInt(o.cost)} ${o.unit.toLowerCase()} e ganhe` : `Junte ${o.unit.toLowerCase()} e ganhe`;
  const prize = o.reward || 'Recompensas';
  return appPage(req, res, 'QR Code', html`<link rel="stylesheet" href="${asset('qrcode.css')}">
<div class="qp" data-qp style="--bg:${bg};--fg:${fg};--accent:${accent}">
  <section class="card qp-options" aria-labelledby="qp-title">
    <div><h2 id="qp-title">Cartaz do seu balcão</h2><p class="muted small">O cliente aponta a câmera, se cadastra e recebe o cartão no celular.</p></div>
    <fieldset class="qp-set"><legend>Tamanho</legend><div class="qp-choices">
      ${FORMATS.map(([n, label, hint], i) => html`<label class="qp-choice"><input type="radio" name="qp-n" value="${n}"${i ? '' : raw(' checked')} data-qp-n><span><i class="qp-mini" data-n="${n}" aria-hidden="true">${Array.from({ length: n }, () => html`<u></u>`)}</i><b>${label}</b><small>${hint}</small></span></label>`)}
    </div></fieldset>
    <fieldset class="qp-set"><legend>Fundo</legend><div class="qp-choices qp-two">
      <label class="qp-choice"><input type="radio" name="qp-look" value="cor" checked data-qp-look><span><i class="qp-dot" aria-hidden="true"></i><b>Colorido</b><small>Cores do seu cartão</small></span></label>
      <label class="qp-choice"><input type="radio" name="qp-look" value="claro" data-qp-look><span><i class="qp-dot is-white" aria-hidden="true"></i><b>Branco</b><small>Gasta menos tinta</small></span></label>
    </div></fieldset>
    <div class="form">
      <label>Nome da loja<input maxlength="60" value="${name}" data-qp-in="name"></label>
      <label>Chamada<input maxlength="40" value="${lead}" data-qp-in="lead"></label>
      <label>Prêmio em destaque<input maxlength="80" value="${prize}" data-qp-in="prize"></label>
    </div>
    <div class="qp-go"><button class="btn btn-primary btn-lg btn-block" type="button" data-qp-print>Imprimir ou salvar em PDF</button>
      <p class="small muted">Na impressão, use papel A4 e escala 100%.</p></div>
    <div class="qp-more">
      <p><b>Só o QR Code</b><small class="muted">Para o Instagram, o cardápio ou a gráfica.</small></p>
      <div class="qp-links"><a class="btn btn-ghost btn-sm" href="/app/qrcode/qr.png" download="qrcode-${req.user.company.slug}.png">Baixar PNG</a>
        <a class="btn btn-ghost btn-sm" href="/app/qrcode/qr.svg" download="qrcode-${req.user.company.slug}.svg">Baixar SVG</a>
        <a class="btn btn-ghost btn-sm" href="${joinUrl}" target="_blank" rel="noopener">Testar o link</a></div>
    </div>
  </section>
  <div class="qp-preview">
    <div class="qp-sheet" data-qp-sheet data-n="1" data-look="cor">
      <article class="qp-poster"><div class="qp-in">
        <div class="qp-top">
          <header><span class="qp-logo">${logoUrl ? html`<img src="${logoUrl}" alt="">` : name.slice(0, 1).toUpperCase()}</span><b data-qp-out="name">${name}</b></header>
          <div class="qp-offer"><p data-qp-out="lead">${lead}</p><h2 data-qp-out="prize">${prize}</h2></div>
          ${track(o)}
        </div>
        <div class="qp-base">
          <div class="qp-qr" role="img" aria-label="QR Code da página de cadastro">${raw(qrSvg(joinUrl, 0))}</div>
          <div class="qp-how"><h3>Aponte a câmera</h3>
            <ol><li><i>1</i>Leia o QR Code</li><li><i>2</i>Faça seu cadastro</li><li><i>3</i>Mostre no caixa</li></ol>
            <footer>${shortUrl(joinUrl).split(/(?<=\/c\/)/).map((t) => html`<span>${t}</span>`)}</footer></div>
        </div>
      </div></article>
    </div>
  </div>
</div>`, { active: '/app/qrcode' });
}

module.exports = { qrPage, qrSvg, qrPng };

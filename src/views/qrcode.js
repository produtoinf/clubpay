'use strict';
const QRCode = require('qrcode');
const { html, raw, fmtInt } = require('./html');
const { appPage, asset } = require('./layout');
const { offer } = require('./join');
const { readableColors } = require('../services/preview');

const FORMATS = [[1, 'Cartaz', '1 por folha A4'], [4, 'Balcão', '4 por folha'], [9, 'Mesa', '9 por folha']];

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

/**
 * Cartaz da loja para imprimir. Todos os tamanhos têm a proporção do A4 e as medidas são relativas à largura do
 * cartaz (cqw em public/qrcode.css): o mesmo desenho serve para 1, 4 ou 9 por folha.
 */
function qrPage(req, res, { program, rewards, joinUrl, logoUrl }) {
  const name = req.user.company.name;
  const o = offer(program, rewards);
  const { bg, fg } = readableColors(program);
  const phrase = o.reward ? `Junte ${fmtInt(o.cost)} ${o.unit.toLowerCase()} e ganhe: ${o.reward}` : `Junte ${o.unit.toLowerCase()} e ganhe recompensas`;
  return appPage(req, res, 'QR Code', html`<link rel="stylesheet" href="${asset('qrcode.css')}">
<p class="muted qp-intro">Imprima e deixe no balcão, na mesa ou na vitrine. O cliente aponta a câmera do celular, se cadastra e recebe o cartão.</p>
<div class="qp" data-qp>
  <section class="card qp-options" aria-label="Opções do cartaz">
    <fieldset class="qp-set"><legend>Tamanho</legend><div class="qp-choices">
      ${FORMATS.map(([n, label, hint], i) => html`<label class="qp-choice"><input type="radio" name="qp-n" value="${n}"${i ? '' : raw(' checked')} data-qp-n><span><b>${label}</b><small>${hint}</small></span></label>`)}
    </div></fieldset>
    <fieldset class="qp-set"><legend>Fundo</legend><div class="qp-choices qp-two">
      <label class="qp-choice"><input type="radio" name="qp-look" value="cor" checked data-qp-look><span><b>Colorido</b><small>nas cores do cartão</small></span></label>
      <label class="qp-choice"><input type="radio" name="qp-look" value="claro" data-qp-look><span><b>Branco</b><small>gasta menos tinta</small></span></label>
    </div></fieldset>
    <div class="form">
      <label>Nome no cartaz<input maxlength="60" value="${name}" data-qp-in="name"></label>
      <label>Frase<input maxlength="90" value="${phrase}" data-qp-in="phrase"></label>
    </div>
    <button class="btn btn-primary btn-lg btn-block" type="button" data-qp-print>Imprimir ou salvar em PDF</button>
    <p class="small muted">Na janela de impressão, escolha papel A4 e escala 100%. Para guardar o arquivo, escolha “Salvar como PDF”.</p>
    <div class="qp-more">
      <p><b>Só o QR Code</b><small class="muted">Para usar no Instagram, no cardápio ou mandar para a gráfica.</small></p>
      <div class="qp-links"><a class="btn btn-ghost btn-sm" href="/app/qrcode/qr.png" download="qrcode-${req.user.company.slug}.png">Baixar PNG</a>
        <a class="btn btn-ghost btn-sm" href="/app/qrcode/qr.svg" download="qrcode-${req.user.company.slug}.svg">Baixar SVG</a>
        <a class="btn btn-ghost btn-sm" href="${joinUrl}" target="_blank" rel="noopener">Testar o link</a></div>
    </div>
  </section>
  <div class="qp-preview">
    <div class="qp-sheet" data-qp-sheet data-n="1" data-look="cor" style="--bg:${bg};--fg:${fg}">
      <article class="qp-poster"><div class="qp-in">
        <header><span class="qp-logo">${logoUrl ? html`<img src="${logoUrl}" alt="">` : name.slice(0, 1).toUpperCase()}</span><b data-qp-out="name">${name}</b></header>
        <p class="qp-kicker">Cartão fidelidade no celular</p>
        <h2 data-qp-out="phrase">${phrase}</h2>
        <div class="qp-qr" role="img" aria-label="QR Code da página de cadastro">${raw(qrSvg(joinUrl, 0))}</div>
        <p class="qp-call">Aponte a câmera do celular</p>
        <ol><li><i>1</i>Leia o QR Code</li><li><i>2</i>Faça seu cadastro</li><li><i>3</i>Mostre o cartão no caixa</li></ol>
        <footer>${shortUrl(joinUrl)}</footer>
      </div></article>
    </div>
  </div>
</div>`, { active: '/app/qrcode' });
}

module.exports = { qrPage, qrSvg, qrPng };

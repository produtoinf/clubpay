'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { html } = require('./html');
const { publicPage, flashBox, asset } = require('./layout');
const { csrfField, passCard } = require('./components');

/** Cartões fictícios da ilustração do topo (lojas inventadas), de trás para a frente. `img` = ícone 3D em public/hero/. */
const WALLET_CARDS = [
  { name: 'Padaria Sol', icon: '🥐', img: 'croissant.png', bg: '#d9c08a', bg2: '#f7ecd0', fg: '#2b2418', edge: '#a88a4c', label: 'Pontos', points: [340, 500], reward: 'Cesta de pães', holder: 'MARINA SOUZA' },
  { name: 'Café Aurora', icon: '☕', img: 'espresso.png', bg: '#8a5a17', bg2: '#d6a24a', fg: '#fff', edge: '#5e3c0c', label: 'Selos', stamps: [6, 10], reward: 'Um café grátis', holder: 'MARINA SOUZA' },
  { name: 'Pizzaria Forno', icon: '🍕', img: 'pizza.png', bg: '#c2401b', bg2: '#f27d45', fg: '#fff', edge: '#8a2a10', label: 'Selos', stamps: [8, 10], reward: 'Uma pizza grátis', holder: 'MARINA SOUZA' },
  { name: 'Açaí da Praia', icon: '🍇', img: 'acai.png', bg: '#3f1584', bg2: '#8a52e6', fg: '#fff', edge: '#2a0c5c', label: 'Selos', stamps: [4, 8], bar: true, reward: 'Açaí de 500 ml', holder: 'MARINA SOUZA' },
  { name: 'Barbearia Navalha', icon: '💈', img: 'barber.png', bg: '#1b1d22', bg2: '#3d4048', fg: '#fff', edge: '#0e0f12', label: 'Cortes', stamps: [3, 5], reward: 'Um corte grátis', holder: 'MARINA SOUZA' },
];
const STRIP = ['es', 'mx', 'us', 'ar', 'it', 'br'];
/** QR Code de verdade (SVG) para a ilustração; o conteúdo é só um código de demonstração. */
function qrSvg(text) {
  const q = require('qrcode').create(text, { errorCorrectionLevel: 'L' });
  const n = q.modules.size;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return html`<svg viewBox="-1 -1 ${n + 2} ${n + 2}" aria-hidden="true" shape-rendering="crispEdges"><rect x="-1" y="-1" width="${n + 2}" height="${n + 2}" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}
const SIGNAL = html`<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true"><rect x="0" y="8" width="3" height="4" rx=".8"/><rect x="5" y="5.5" width="3" height="6.5" rx=".8"/><rect x="10" y="3" width="3" height="9" rx=".8"/><rect x="15" y="0" width="3" height="12" rx=".8"/></svg>`;
const WIFI = html`<svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true"><path d="M8 11.6l2.4-2.9a3.6 3.6 0 00-4.8 0z"/><path d="M8 5.4a6.7 6.7 0 014.4 1.6l1.4-1.7A9 9 0 008 3.1a9 9 0 00-5.8 2.2l1.4 1.7A6.7 6.7 0 018 5.4z"/><path d="M8 0a12.3 12.3 0 017.9 2.9L14.5 4.6A10.1 10.1 0 008 2.2a10.1 10.1 0 00-6.5 2.4L.1 2.9A12.3 12.3 0 018 0z"/></svg>`;
const BATTERY = html`<svg viewBox="0 0 27 13" width="27" height="13" aria-hidden="true"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="20" height="9" rx="2.2"/><path d="M25 4.5v4a2 2 0 000-4z" opacity=".45"/></svg>`;
/** Estrelas (cartão de pontos) e grãos/selos (cartões de selos) da faixa de cada cartão. */
const STAR = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>`;
const CHECK = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2 8.8-9.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Cartão da ilustração 3D. `open`: mostra selos grandes, cliente, prêmio e QR. */
function card3d(c, i, open, base) {
  const hasImg = c.img && fs.existsSync(path.join(__dirname, '..', '..', 'public', 'hero', c.img));
  const [n, total] = c.stamps || c.points;
  const left = total - n;
  const strip = c.points
    ? html`<span class="h3-stars" aria-hidden="true">${[0, 1, 2, 3, 4].map((k) => html`<i class="${k < Math.round((n / total) * 5) ? 'on' : ''}">${STAR}</i>`)}</span>`
    : c.bar
      ? html`<span class="h3-progress" aria-hidden="true"><i style="width:${Math.round((n / total) * 100)}%"></i></span>`
      : html`<span class="h3-beans" aria-hidden="true">${Array.from({ length: total }, (_, k) => html`<i class="${k < n ? 'on' : ''}"></i>`)}</span>`;
  return html`<button type="button" class="h3-card${open ? ' is-open' : ''}" data-h3-card="${i}" aria-expanded="${open ? 'true' : 'false'}"
    aria-label="${`Cartão ${c.name}: ${n} de ${total} ${c.label.toLowerCase()}. Faltam ${left} para ${c.reward.toLowerCase()}.`}"
    style="--bg:${c.bg};--bg2:${c.bg2};--fg:${c.fg};--edge:${c.edge || c.bg};--i:${i}">
    <span class="h3-gloss" aria-hidden="true"></span>
    <span class="h3-head">
      <span class="h3-logo">${hasImg ? html`<img src="${base}hero/${c.img}" alt="" width="48" height="48" decoding="async">` : c.icon}</span>
      <b>${c.name}</b>
      <span class="h3-val"><small>${c.label}</small>${c.stamps ? `${n}/${total}` : n}</span>
    </span>
    <span class="h3-strip">${strip}</span>
    <span class="h3-body" aria-hidden="true">
      <span class="h3-coins" style="--cols:${Math.min(total, 5)}">${Array.from({ length: Math.min(total, 10) }, (_, k) => html`<i class="${k < n ? 'on' : ''}">${k < n ? CHECK : ''}</i>`)}</span>
      <span class="h3-foot">
        <span><small>Cliente</small>${c.holder}</span>
        <span><small>Faltam ${left} para</small>${c.reward}</span>
      </span>
      <span class="h3-qr">${qrSvg(`CP:DEMO${i}${c.name.length}`)}</span>
    </span>
  </button>`;
}

/** iPhone 3D da página inicial: inclina com o mouse (ou o dedo), as camadas se afastam e o toque abre o cartão. */
function phone3d(base) {
  const notes = [
    { t: 'Clientes que voltam mais', d: 'O prêmio no celular dá ao cliente um motivo para escolher a sua loja de novo.', side: 'r', y: 17, len: 88 },
    { t: 'Fim do cartão de papel', d: 'Sem carimbo, sem cartão perdido e sem fraude: tudo fica na carteira do celular.', side: 'l', y: 33, len: 88 },
    { t: 'Avisos direto no celular', d: 'Promoções e lembretes chegam na tela do cliente, sem depender de rede social.', side: 'r', y: 52, len: 88 },
    { t: 'Você conhece seus clientes', d: 'Veja no painel quem volta, quanto compra e quem anda sumido.', side: 'l', y: 70, len: 88 },
  ];
  return html`<div class="h3" data-h3>
  <div class="h3-bg" aria-hidden="true"><i class="h3-grid"></i>${[[8, 18], [91, 12], [16, 61], [84, 70], [63, 8], [38, 92], [96, 44], [4, 86]].map(([x, y], k) => html`<i class="h3-star" style="left:${x}%;top:${y}%;--k:${k}"></i>`)}</div>
  <div class="h3-scene">
    <div class="h3-phone" data-h3-phone>
      <span class="h3-back" aria-hidden="true"></span>
      <span class="h3-key h3-key-a" aria-hidden="true"></span><span class="h3-key h3-key-b" aria-hidden="true"></span><span class="h3-key h3-key-c" aria-hidden="true"></span><span class="h3-key h3-key-d" aria-hidden="true"></span>
      <div class="h3-screen">
        <span class="h3-island" aria-hidden="true"><i></i></span>
        <div class="h3-status" aria-hidden="true"><span>9:41</span><span class="h3-sys">${SIGNAL}${WIFI}${BATTERY}</span></div>
        <div class="h3-bar" aria-hidden="true"><b>Carteira</b><span class="h3-btns"><i>+</i><i class="h3-search"></i><i>···</i></span></div>
        <p class="sr-only">Demonstração: carteira digital com cinco cartões fidelidade. Toque num cartão para abri-lo.</p>
        <div class="h3-cards" data-h3-cards>
          ${WALLET_CARDS.map((c, i) => card3d(c, i, i === WALLET_CARDS.length - 1, base))}
        </div>
        <span class="h3-home" aria-hidden="true"></span>
      </div>
    </div>
  </div>
  <ul class="h3-notes" aria-label="Benefícios para o seu negócio">${notes.map((n, k) => html`<li class="h3-note h3-note-${n.side}" style="--y:${n.y}%;--len:${n.len}px;--k:${k}"><span><em>${String(k + 1).padStart(2, '0')}</em><b>${n.t}</b><small>${n.d}</small></span><i aria-hidden="true"></i></li>`)}</ul>
  <p class="h3-hint" aria-hidden="true">Toque num cartão · mova o mouse</p>
</div>`;
}

const demo = { programName: 'Clube Café Aurora', companyName: 'Café Aurora', memberName: 'Marina Souza', points: 860 };

/**
 * Página inicial. Com staticSite (GitHub Pages), o botão leva a `appUrl` se houver um app publicado;
 * sem ele, leva à seção "Em breve", porque o cadastro precisa do servidor do ClubPay.
 */
function landing({ user = null, staticSite = false, appUrl = '', repoUrl = '', assetBase = null } = {}) {
  const cta = user ? '/app' : staticSite ? (appUrl ? `${appUrl.replace(/\/$/, '')}/cadastro` : '#em-breve') : '/cadastro';
  const base = assetBase || (staticSite ? './static/' : '/static/');
  const pass = (p) => passCard({ ...demo, ...p });

  const features = [
    ['Programa com a sua marca', 'Nome, logotipo, cores, regras de pontuação e recompensas configuráveis em minutos.'],
    ['Cartões na carteira do cliente', 'Emissão para Apple Wallet e Google Wallet, com QR para leitura no balcão.'],
    ['Atualização automática', 'Pontos e recompensas mudam no cartão logo após cada compra ou resgate.'],
    ['Caixa rápido', 'Busque pelo código do cartão, registre a compra e valide resgates em segundos.'],
    ['Equipe com permissões', 'Proprietário, administradores e funcionários com acessos sob medida.'],
    ['Relatórios e exportação', 'Clientes, transações e resgates em CSV, com indicadores no painel.'],
    ['Campanhas', 'Avisos de saldo, recompensas e novidades, só para quem aceitou receber.'],
    ['Antifraude', 'Códigos de resgate de uso único, limites diários e trilha de auditoria completa.'],
  ];

  return publicPage(null, html`
<section class="hw" aria-labelledby="hero-title">
  <div class="hx-frame">
    <div class="hx-bg" aria-hidden="true"><i class="hx-b1"></i><i class="hx-b2"></i><i class="hx-b3"></i><i class="hx-b4"></i><i class="hx-b5"></i><i class="hx-smoke"></i><i class="hx-vignette"></i><i class="hx-grain"></i></div>
    <div class="hw-copy hx-copy">
      <p class="hx-pill">Cartão fidelidade digital</p>
      <h1 id="hero-title">Seus clientes, sempre de volta.</h1>
      <p class="hw-lead">Cartões de selos e pontos direto na Apple Wallet e na Google Wallet. Sem papel e sem aplicativo para instalar.</p>
      <div class="hw-cta">
        <a class="btn-metal" href="${cta}"><span>Começar agora</span><i class="btn-metal-knob" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3.5l1.6 4.9 4.9 1.6-4.9 1.6L12 16.5l-1.6-4.9L5.5 10l4.9-1.6zM18.5 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" fill="currentColor"/></svg></i></a>
      </div>
      <a class="hx-alt" href="${staticSite ? './crie-seu-cartao.html' : '/crie-seu-cartao'}">ou crie seu cartão agora <span aria-hidden="true">→</span></a>
    </div>
  </div>
  <div class="hw-stage">
    ${phone3d(base)}
  </div>
</section>

<section id="video" class="section video-section" aria-labelledby="video-title">
  <div class="container video-split">
    <figure class="video-frame reveal">
      <video class="demo-video" data-autoplay muted loop playsinline controls preload="metadata" width="1280" height="720"
        poster="${asset('video/clubpay-demo-poster.jpg', base)}" aria-describedby="video-desc">
        <source src="${asset('video/clubpay-demo.mp4', base)}" type="video/mp4">
      </video>
      <button type="button" class="video-sound" data-video-sound hidden>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        Assistir com narração
      </button>
      <figcaption>
        <details id="video-desc"><summary>Descrição completa do vídeo (texto da narração)</summary>
          <p>Guia para donos de negócio em 5 passos. O problema: o cartão de papel se perde e o cliente esquece de voltar.
          Passo 1: no painel, você define nome, logo, cores e a regra (por exemplo, 1 compra = 1 selo; 10 selos = 1 café grátis).
          Passo 2: o cliente lê o QR no balcão, faz um cadastro rápido e guarda o cartão na Apple Wallet ou Google Wallet, sem baixar aplicativo.
          Passo 3: no caixa, a equipe lê o cartão e registra a compra; o selo aparece no celular do cliente na hora.
          Passo 4: com a cartela completa, o cliente gera um código de uso único e o atendente confirma a entrega.
          Passo 5: o painel mostra clientes, selos e resgates, e você envia avisos para quem aceitou receber.
          No fim: “Cadastre-se no ClubPay”.</p>
        </details>
      </figcaption>
    </figure>
    <div class="video-explain reveal" style="--d:120ms">
      <p class="eyebrow">Veja em ação</p>
      <h2 id="video-title">Como o ClubPay funciona no seu negócio</h2>
      <p class="muted">Seu cartão fidelidade passa a viver no celular do cliente. Você configura uma vez e o resto acontece no balcão.</p>
      <ol class="how-list">
        <li><b>Monte o programa</b><span>Nome, logo, cores e a regra. Ex.: 10 selos = 1 café grátis.</span></li>
        <li><b>Deixe o QR no balcão</b><span>O cliente lê com a câmera e guarda o cartão na Apple Wallet ou Google Wallet.</span></li>
        <li><b>Registre a compra no caixa</b><span>A equipe lê o cartão e o selo aparece no celular do cliente na hora.</span></li>
        <li><b>Entregue o prêmio com segurança</b><span>O resgate usa um código de uso único, confirmado pelo atendente.</span></li>
        <li><b>Acompanhe e chame de volta</b><span>Veja clientes e resgates no painel e envie avisos a quem aceitou receber.</span></li>
      </ol>
      <a class="btn btn-primary" href="${cta}">Começar agora <span aria-hidden="true">→</span></a>
    </div>
  </div>
</section>

<nav class="section-dots" aria-label="Seções da página">
  <a href="#como-funciona" data-dot>Como funciona</a><a href="#recursos" data-dot>Recursos</a>
  <a href="#carteiras" data-dot>Carteiras</a><a href="#seguranca" data-dot>Segurança</a>
</nav>

<section id="como-funciona" class="section" data-section>
  <div class="container">
    <header class="section-head reveal"><p class="eyebrow">Como funciona</p><h2>Do cadastro ao primeiro resgate em três passos</h2></header>
    <ol class="steps">
      <li class="step scroll-card"><span class="step-n">1</span><h3>Crie seu programa</h3><p>Defina nome, cores, logotipo, quantos pontos cada real vale e quais recompensas oferecer.</p></li>
      <li class="step scroll-card"><span class="step-n">2</span><h3>Convide seus clientes</h3><p>Exiba o QR ou o link de cadastro no balcão. O cliente se cadastra e adiciona o cartão à carteira do celular.</p></li>
      <li class="step scroll-card"><span class="step-n">3</span><h3>Pontue e recompense</h3><p>No caixa, leia o QR do cartão, registre a compra e valide resgates. O cartão se atualiza sozinho.</p></li>
    </ol>
  </div>
</section>

<section id="recursos" class="section section-alt" data-section>
  <div class="container">
    <header class="section-head reveal"><p class="eyebrow">Recursos</p><h2>Tudo o que um programa de fidelidade profissional precisa</h2></header>
    <div class="feature-grid">
      ${features.map(([t, d], i) => html`<article class="feature scroll-card"><h3>${t}</h3><p>${d}</p></article>`)}
    </div>
  </div>
</section>

<section id="carteiras" class="section" data-section>
  <div class="container">
    <header class="section-head reveal"><p class="eyebrow">Carteiras digitais</p><h2>O cartão fica no celular do cliente, pronto para usar na loja</h2>
      <p class="muted">O visual final é desenhado por cada carteira digital a partir dos dados do seu programa.</p></header>
    <div class="wallet-demo">
      <div class="reveal wd-card">
        <svg class="wd-icon" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>
        <h3 class="demo-title">Apple Wallet</h3>
        <p class="muted small">Passe assinado com o certificado da sua conta Apple Developer, atualizado por notificação push.</p>
      </div>
      <div class="reveal wd-card" style="--d:120ms">
        <svg class="wd-icon" viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M2.6 18.2a9.4 9.4 0 0 1 18.8 0zM8.4 13.3a1 1 0 1 0 0 2 1 1 0 1 0 0-2zM15.6 13.3a1 1 0 1 0 0 2 1 1 0 1 0 0-2z"/><path d="M7.2 10.6 5.4 7.6M16.8 10.6l1.8-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none"/></svg>
        <h3 class="demo-title">Google Wallet</h3>
        <p class="muted small">Cartão emitido pela Google Wallet API, com saldo e mensagens atualizados automaticamente.</p>
      </div>
    </div>
  </div>
</section>

<section id="seguranca" class="section section-dark" data-section>
  <div class="container split">
    <header class="reveal"><p class="eyebrow">Segurança e privacidade</p><h2>Dados protegidos e resgates à prova de duplicidade</h2></header>
    <ul class="check-list reveal">
      <li>Dados de cada empresa isolados em uma arquitetura multiempresa</li>
      <li>Senhas com scrypt, sessões seguras e proteção CSRF</li>
      <li>Permissões por função e registro de auditoria de cada ação</li>
      <li>Códigos de resgate de uso único, com validade de 10 minutos</li>
      <li>Limites de compras e de pontos para conter fraudes</li>
      <li>Comunicação de marketing apenas com consentimento (LGPD)</li>
    </ul>
  </div>
</section>

<section class="section cta-final" id="em-breve">
  <div class="container reveal">
    <h2>Pronto para fidelizar seus clientes?</h2>
    ${staticSite && !appUrl ? html`
    <p class="lead">O cadastro de empresas abre em breve. Enquanto isso, monte o cartão do seu negócio: ele fica salvo para quando o cadastro abrir.</p>
    <a class="btn btn-primary btn-lg" href="./crie-seu-cartao.html">Crie seu cartão</a>`
    : html`
    <p class="lead">Configure seu programa hoje e comece a emitir cartões digitais.</p>
    <a class="btn btn-primary btn-lg" href="${cta}">Começar agora</a>`}
  </div>
</section>`, { user, staticSite, ctaHref: cta, assetBase, bodyClass: 'site landing' });
}

/** Prévia da página de inscrição do cliente, preenchida no navegador com o cartão do montador (nada é enviado). */
function clientDemo({ staticSite = false, assetBase = null } = {}) {
  const { join } = require('./join');
  const base = assetBase || (staticSite ? './static/' : '/static/');
  return join({ locals: { csrf: '' } }, {
    company: { name: 'Seu negócio', slug: 'demo' },
    program: { name: 'Seu negócio', bg_color: '#c2410c', fg_color: '#ffffff', label_color: '#fddbc4', loyalty_mode: 'stamps', stamps_per_purchase: 1, points_per_real: 1 },
    rewards: [{ name: 'Um presente surpresa', points_cost: 10, active: 1 }],
    demo: true, demoBack: staticSite ? './crie-seu-cartao.html' : '/crie-seu-cartao', assetBase: base,
  });
}

function authShell(title, subtitle, inner, flash) {
  return publicPage(title, html`
<section class="auth">
  <div class="auth-card reveal">
    <h1>${title}</h1>
    <p class="muted">${subtitle}</p>
    ${flashBox(flash)}
    ${inner}
  </div>
</section>`);
}

function signup(res, { values = {}, error = null, plan = '', cycle = 'mensal', plans = {} } = {}) {
  const chosen = plans[plan];
  return authShell('Cadastre sua empresa', 'Crie a conta da empresa e o programa de fidelidade. Leva menos de um minuto.', html`
<form method="post" action="/cadastro" class="form" novalidate>
  ${csrfField(res)}
  ${res.locals.lang && res.locals.lang !== 'pt' ? html`<p class="notice small">Por enquanto, o painel e a página dos seus clientes são em português.</p>` : ''}
  ${chosen ? html`<input type="hidden" name="plan" value="${plan}"><input type="hidden" name="cycle" value="${cycle}">
  <p class="notice small">Plano escolhido: <strong>${chosen.name} ${cycle === 'anual' ? 'anual' : 'mensal'}</strong>. Depois de criar a conta, você vai direto para o pagamento.</p>` : ''}
  <label>Nome da empresa<input name="company_name" required maxlength="80" autocomplete="organization" value="${values.company_name || ''}"></label>
  <label>Seu nome<input name="owner_name" required maxlength="80" autocomplete="name" value="${values.owner_name || ''}"></label>
  <label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="email" value="${values.email || ''}"></label>
  <label>WhatsApp (opcional)<input name="whatsapp" type="tel" inputmode="tel" maxlength="20" autocomplete="tel" placeholder="(11) 91234-5678" aria-describedby="wa-hint" value="${values.whatsapp || ''}">
    <small id="wa-hint" class="muted">Para a equipe ClubPay ajudar você a começar e falar sobre a sua conta.</small></label>
  <label>Senha<input name="password" type="password" required minlength="10" autocomplete="new-password" aria-describedby="pw-hint">
    <small id="pw-hint" class="muted">Mínimo de 10 caracteres, com letras e números.</small></label>
  <label class="check"><input type="checkbox" name="accept" value="1" required> <span>Li e aceito os <a href="/termos" target="_blank" rel="noopener">termos de uso</a> e também a <a href="/privacidade" target="_blank" rel="noopener">política de privacidade</a>.</span></label>
  <button class="btn btn-primary btn-block btn-lg" type="submit">Criar conta</button>
  <p class="muted small center">Já tem conta? <a href="/entrar">Entrar</a></p>
</form>`, error && { type: 'error', message: error });
}

function login(res, { email = '', error = null, next = '' } = {}) {
  return authShell('Entrar no ClubPay', 'Acesse o painel da sua empresa.', html`
<form method="post" action="/entrar" class="form">
  ${csrfField(res)}
  <input type="hidden" name="next" value="${next}">
  <label>E-mail<input name="email" type="email" required autocomplete="username" value="${email}"></label>
  <label>Senha<input name="password" type="password" required autocomplete="current-password"></label>
  <button class="btn btn-primary btn-block btn-lg" type="submit">Entrar</button>
  <p class="muted small center">Ainda não tem conta? <a href="/cadastro">Cadastre sua empresa</a></p>
</form>`, error && { type: 'error', message: error });
}

function errorPage(status, message) {
  return publicPage('Erro', html`<section class="auth"><div class="auth-card">
  <p class="eyebrow">Erro ${status}</p><h1>${status === 404 ? 'Página não encontrada' : status === 403 ? 'Acesso negado' : 'Algo deu errado'}</h1>
  <p class="muted">${message}</p><a class="btn btn-primary" href="/">Voltar ao início</a></div></section>`);
}

module.exports = { authShell, landing, signup, login, errorPage, builder: require('./builder').builder, clientDemo };

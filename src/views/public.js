'use strict';
const { pricingTable } = require('./pricing');
const { html } = require('./html');
const { publicPage, flashBox, asset } = require('./layout');
const { csrfField, passCard, iphoneMockup, androidMockup, appMockup, walletStampPass } = require('./components');

/** Países com bandeira no globo: [código ISO, nome, latitude, longitude]. */
const COUNTRIES = [
  ['us', 'Estados Unidos', 39, -98], ['ca', 'Canadá', 57, -106], ['mx', 'México', 23.6, -102.5], ['co', 'Colômbia', 4.6, -74],
  ['ve', 'Venezuela', 7.5, -66], ['pe', 'Peru', -9.5, -75], ['br', 'Brasil', -10.5, -52], ['cl', 'Chile', -31, -71],
  ['ar', 'Argentina', -35, -64.5], ['gb', 'Reino Unido', 53, -1.8], ['nl', 'Países Baixos', 52.3, 5.5], ['fr', 'França', 46.6, 2.4],
  ['de', 'Alemanha', 51.1, 10.4], ['pl', 'Polônia', 52, 19.4], ['ua', 'Ucrânia', 49, 31.4], ['pt', 'Portugal', 39.6, -8.1],
  ['es', 'Espanha', 40.2, -3.7], ['it', 'Itália', 42.8, 12.5], ['ro', 'Romênia', 45.9, 25], ['tr', 'Turquia', 39, 35],
  ['ma', 'Marrocos', 31.8, -6.5], ['za', 'África do Sul', -29, 24.5], ['ae', 'Emirados Árabes', 24, 54.3], ['in', 'Índia', 22, 79],
  ['cn', 'China', 35, 104], ['kr', 'Coreia do Sul', 36.5, 127.9], ['jp', 'Japão', 36.2, 138.3], ['au', 'Austrália', -25, 134],
];
const STRIP = ['es', 'mx', 'us', 'ar', 'it', 'br'];

const demo = { programName: 'Clube Café Aurora', companyName: 'Café Aurora', memberName: 'Marina Souza', points: 860 };

/**
 * Página inicial. Com staticSite (GitHub Pages), o botão leva a `appUrl` se houver um app publicado;
 * sem ele, leva à seção "Em breve", porque o cadastro precisa do servidor do ClubPay.
 */
function landing({ user = null, staticSite = false, appUrl = '', repoUrl = '', assetBase = null } = {}) {
  const cta = user ? '/app' : staticSite ? (appUrl ? `${appUrl.replace(/\/$/, '')}/cadastro` : '#em-breve') : '/cadastro';
  const base = assetBase || (staticSite ? './static/' : '/static/');
  const pass = (p) => passCard({ ...demo, ...p });
  const check = html`<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="currentColor" opacity=".14"/><path d="M6 10.2l2.6 2.6L14 7.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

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
<section class="hero" aria-labelledby="hero-title">
  <div class="hero-bg" aria-hidden="true"><span class="hero-grid-lines"></span><span class="hero-glow g1"></span><span class="hero-glow g2"></span></div>
  <div class="container hero-stack">
    <div class="hero-copy hero-center">
      <p class="hero-badge reveal"><span class="dot" aria-hidden="true"></span>Cartões para Apple Wallet e Google Wallet</p>
      <h1 id="hero-title" class="reveal">Cadastre-se no <span class="grad">ClubPay</span></h1>
      <p class="lead reveal">Crie seu programa de fidelidade digital e facilite a vida dos seus clientes.</p>
      <div class="hero-cta reveal">
        <a class="btn btn-primary btn-lg" href="${cta}">Começar agora <span aria-hidden="true">→</span></a>
        <a class="btn btn-ghost btn-lg" href="${staticSite ? './crie-seu-cartao.html' : '/crie-seu-cartao'}">Crie seu cartão</a>
      </div>
      <ul class="hero-points reveal" aria-label="Destaques">
        <li>${check}Sem aplicativo para o cliente instalar</li>
        <li>${check}Pontos e recompensas atualizados na hora</li>
        <li>${check}Painel completo para sua equipe</li>
      </ul>
      <a class="flag-strip reveal" href="#mundo" aria-label="Ver o mapa de países">
        ${STRIP.map((c, i) => html`<img src="${base}flags/${c}.svg" alt="" width="30" height="30" style="--i:${i}">`)}
      </a>
    </div>
    <div class="hero-visual reveal">
      ${appMockup({ logoSrc: `${base}logo-mark.svg` })}
      <div class="float-chip chip-a" aria-hidden="true"><span class="chip-ico">★</span><span><b>+1 selo</b><small>Compra registrada no caixa</small></span></div>
      <div class="float-chip chip-b" aria-hidden="true"><span class="chip-ico ok">✓</span><span><b>Cartão na carteira</b><small>Apple Wallet · Google Wallet</small></span></div>
    </div>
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

<section id="mundo" class="section globe-section" aria-labelledby="globe-title">
  <div class="container">
    <header class="section-head globe-head reveal">
      <p class="globe-chip"><span aria-hidden="true"></span>Apple Wallet · Google Wallet</p>
      <h2 id="globe-title">Pronto para clientes <span class="grad">do mundo todo.</span></h2>
      <p>O cartão vai para a carteira do celular do cliente e acompanha ele aonde for. Gire o globo e toque nas bandeiras.</p>
    </header>
    <div class="globe-stage reveal">
      <div class="globe" data-globe data-dots="${asset('globe-dots.json', base)}" tabindex="0" role="group"
        aria-label="Globo interativo com bandeiras. Arraste ou use as setas do teclado para girar.">
        <canvas aria-hidden="true"></canvas>
        <div class="globe-pins">
          ${COUNTRIES.map(([c, name, lat, lon]) => html`<button type="button" class="globe-pin" data-lat="${lat}" data-lon="${lon}" aria-label="${name}" title="${name}"><img src="${base}flags/${c}.svg" alt="" width="34" height="34"><span class="globe-tip">${name}</span></button>`)}
        </div>
      </div>
      <p class="globe-hint" aria-hidden="true">Arraste para girar · toque numa bandeira</p>
    </div>
  </div>
</section>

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
      <p class="muted">Prévias ilustrativas. O visual final é desenhado por cada carteira digital a partir dos dados do seu programa.</p></header>
    <div class="wallet-demo">
      <div class="reveal">
        ${iphoneMockup(html`<div class="wallet-stack single">${walletStampPass()}</div>`, { label: 'Ilustração: cartão de selos Café Premium (4 de 10 selos) em um iPhone, no estilo Apple Wallet' })}
        <h3 class="demo-title">Apple Wallet</h3>
        <p class="muted small">Passe assinado com o certificado da sua conta Apple Developer, atualizado por notificação push.</p>
      </div>
      <div class="reveal" style="--d:120ms">
        ${androidMockup({ programName: 'Café Premium', companyName: 'Café Premium', memberName: 'Charles Souza', points: 4, bg: '#703814', unit: { title: 'Selos' } })}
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

<section class="section pricing-section" id="planos">
  <div class="container">
    <header class="section-head reveal"><p class="eyebrow">Planos</p><h2>Escolha o plano do seu negócio</h2>
      <p class="lead">Escolha o plano e pague na hora, por mês ou por ano. Prefere testar antes? Clique em <a href="${cta}">Começar agora</a> e use 3 dias grátis, sem cartão.</p></header>
    <div class="reveal">${pricingTable({
      cycle: 'mensal',
      cycleHref: () => '#planos',
      cta: (p) => html`<a class="btn ${p.featured ? 'btn-primary' : 'btn-ghost'} btn-block" href="${user || staticSite ? cta : `/cadastro?plano=${p.id}&ciclo=mensal`}"${user || staticSite ? '' : html` data-cycle-link="/cadastro?plano=${p.id}"`}>${staticSite || user ? 'Começar 3 dias grátis' : `Assinar ${p.name}`}</a>`,
    })}</div>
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
  ${chosen ? html`<input type="hidden" name="plan" value="${plan}"><input type="hidden" name="cycle" value="${cycle}">
  <p class="notice small">Plano escolhido: <strong>${chosen.name} ${cycle === 'anual' ? 'anual' : 'mensal'}</strong>. Depois de criar a conta, você vai direto para o pagamento.</p>` : ''}
  <label>Nome da empresa<input name="company_name" required maxlength="80" autocomplete="organization" value="${values.company_name || ''}"></label>
  <label>Seu nome<input name="owner_name" required maxlength="80" autocomplete="name" value="${values.owner_name || ''}"></label>
  <label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="email" value="${values.email || ''}"></label>
  <label>Senha<input name="password" type="password" required minlength="10" autocomplete="new-password" aria-describedby="pw-hint">
    <small id="pw-hint" class="muted">Mínimo de 10 caracteres, com letras e números.</small></label>
  <label class="check"><input type="checkbox" name="accept" value="1" required> <span>Li e aceito os termos de uso e a política de privacidade.</span></label>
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

module.exports = { landing, signup, login, errorPage, builder: require('./builder').builder, clientDemo };

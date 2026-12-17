'use strict';
const { html } = require('./html');
const { publicPage, flashBox } = require('./layout');
const { csrfField, passCard, iphoneMockup, androidMockup, appMockup } = require('./components');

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
  <div class="container hero-grid">
    <div class="hero-copy">
      <p class="hero-badge reveal"><span class="dot" aria-hidden="true"></span>Cartões para Apple Wallet e Google Wallet</p>
      <h1 id="hero-title" class="reveal">Cadastre-se no <span class="grad">ClubPay</span></h1>
      <p class="lead reveal">Crie seu programa de fidelidade digital e facilite a vida dos seus clientes.</p>
      <div class="hero-cta reveal">
        <a class="btn btn-primary btn-lg" href="${cta}">Começar agora <span aria-hidden="true">→</span></a>
        <a class="btn btn-ghost btn-lg" href="#como-funciona">Ver como funciona</a>
      </div>
      <ul class="hero-points reveal" aria-label="Destaques">
        <li>${check}Sem aplicativo para o cliente instalar</li>
        <li>${check}Pontos e recompensas atualizados na hora</li>
        <li>${check}Painel completo para sua equipe</li>
      </ul>
    </div>
    <div class="hero-visual reveal reveal-scale">
      ${appMockup({ logoSrc: `${base}logo-mark.svg` })}
      <div class="float-chip chip-a" aria-hidden="true"><span class="chip-ico">★</span><span><b>+1 selo</b><small>Compra registrada no caixa</small></span></div>
      <div class="float-chip chip-b" aria-hidden="true"><span class="chip-ico ok">✓</span><span><b>Cartão na carteira</b><small>Apple Wallet · Google Wallet</small></span></div>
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
      <li class="step reveal"><span class="step-n">1</span><h3>Crie seu programa</h3><p>Defina nome, cores, logotipo, quantos pontos cada real vale e quais recompensas oferecer.</p></li>
      <li class="step reveal"><span class="step-n">2</span><h3>Convide seus clientes</h3><p>Exiba o QR ou o link de cadastro no balcão. O cliente se cadastra e adiciona o cartão à carteira do celular.</p></li>
      <li class="step reveal"><span class="step-n">3</span><h3>Pontue e recompense</h3><p>No caixa, leia o QR do cartão, registre a compra e valide resgates. O cartão se atualiza sozinho.</p></li>
    </ol>
  </div>
</section>

<section id="recursos" class="section section-alt" data-section>
  <div class="container">
    <header class="section-head reveal"><p class="eyebrow">Recursos</p><h2>Tudo o que um programa de fidelidade profissional precisa</h2></header>
    <div class="feature-grid">
      ${features.map(([t, d], i) => html`<article class="feature reveal" style="--d:${(i % 4) * 60}ms"><h3>${t}</h3><p>${d}</p></article>`)}
    </div>
  </div>
</section>

<section id="carteiras" class="section" data-section>
  <div class="container">
    <header class="section-head reveal"><p class="eyebrow">Carteiras digitais</p><h2>O cartão fica no celular do cliente, pronto para usar na loja</h2>
      <p class="muted">Prévias ilustrativas. O visual final é desenhado por cada carteira digital a partir dos dados do seu programa.</p></header>
    <div class="wallet-demo">
      <div class="reveal">
        ${iphoneMockup(html`<div class="wallet-stack single">${pass({ bg: '#0f766e', fg: '#ffffff', label: '#ccfbf1', programName: 'Clube Verde', companyName: 'Empório Verde', points: 1240, nextLabel: 'RECOMPENSAS', nextValue: '2 disponíveis', serial: 'P3M8WQ2KX7HD' })}</div>`, { label: 'Ilustração: cartão de fidelidade em um iPhone, no estilo Apple Wallet' })}
        <h3 class="demo-title">Apple Wallet</h3>
        <p class="muted small">Passe assinado com o certificado da sua conta Apple Developer, atualizado por notificação push.</p>
      </div>
      <div class="reveal" style="--d:120ms">
        ${androidMockup({ ...demo, programName: 'Clube Verde', companyName: 'Empório Verde', points: 1240, bg: '#0f766e' })}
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
    <p class="lead">O cadastro de empresas abre em breve. Esta página é uma apresentação: o ClubPay precisa de um servidor para funcionar.</p>
    ${repoUrl ? html`<a class="btn btn-primary btn-lg" href="${repoUrl}">Ver o projeto no GitHub</a>` : ''}`
    : html`
    <p class="lead">Configure seu programa hoje e comece a emitir cartões digitais.</p>
    <a class="btn btn-primary btn-lg" href="${cta}">Começar agora</a>`}
  </div>
</section>`, { user, staticSite, ctaHref: cta, assetBase });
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

function signup(res, { values = {}, error = null } = {}) {
  return authShell('Cadastre sua empresa', 'Crie a conta da empresa e o programa de fidelidade. Leva menos de um minuto.', html`
<form method="post" action="/cadastro" class="form" novalidate>
  ${csrfField(res)}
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

module.exports = { landing, signup, login, errorPage };

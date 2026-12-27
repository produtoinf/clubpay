'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { html, raw } = require('./html');
const { footerWord } = require('./footer-word');
const config = require('../config');

// Versão dos arquivos estáticos (hash do conteúdo): força o navegador a baixar CSS/JS novos a cada deploy.
const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');
const assetVersion = {};
const asset = (name, base = '/static/') => {
  if (!assetVersion[name]) {
    assetVersion[name] = crypto.createHash('sha256').update(fs.readFileSync(path.join(PUBLIC_DIR, name))).digest('hex').slice(0, 10);
  }
  return `${base}${name}?v=${assetVersion[name]}`;
};

/** Logotipo: símbolo (public/logo-mark.svg) + nome. `base` é o caminho dos arquivos estáticos. */
const brandFor = (base = '/static/') => html`<span class="brand"><img class="logo-mark" src="${asset('logo-mark.svg', base)}" alt="" width="44" height="32"><span class="brand-name">Club<span>Pay</span></span></span>`;
const brand = brandFor();
/** Logotipo da barra superior do site: "Club Pay" escrito em Inter ExtraLight, com "Pay" em laranja. */
const navBrand = () => html`<span class="brand brand-word"><span class="brand-name">Club<span>Pay</span></span></span>`;

/** Prévia do link (WhatsApp, Instagram etc.): precisa de endereço completo. Sem ela, os apps pegam a primeira foto da página. */
const siteUrl = () => (config.baseUrl.startsWith('https://') ? config.baseUrl : 'https://sejaclubpay.com.br').replace(/\/$/, '');

function head(title, { bodyClass = '', description = 'ClubPay — cartões de fidelidade digitais para Apple Wallet e Google Wallet.', assetBase = '/static/', manifest = null, social = null } = {}) {
  return html`<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title ? `${title} · ClubPay` : 'ClubPay — Fidelidade digital'}</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${social ? social.site : 'ClubPay'}">
<meta property="og:title" content="${social ? social.title : title ? `${title} · ClubPay` : 'ClubPay — Fidelidade digital'}">
<meta property="og:description" content="${social ? social.description : description}">
<meta property="og:image" content="${siteUrl()}${social ? social.image : asset('social/previa.jpg')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0a0a0b">
<link rel="preload" href="${assetBase}fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${assetBase}fonts/inter-extralight-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${assetBase}fonts/clubpay-logo.woff2" as="font" type="font/woff2" crossorigin>
${bodyClass === 'app' ? raw(`<link rel="preload" href="${assetBase}fonts/geist-variable.woff2" as="font" type="font/woff2" crossorigin>`) : ''}
<link rel="icon" href="${assetBase}favicon.svg" type="image/svg+xml">
${manifest ? html`<link rel="manifest" href="${manifest}"${manifest.startsWith('/adm/') ? raw(' crossorigin="use-credentials"') : ''}>${bodyClass === 'app' ? html`<link rel="apple-touch-icon" href="${assetBase}app/icone-180.png"><link rel="stylesheet" href="${asset('avisos.css', assetBase)}"><script src="${asset('avisos.js', assetBase)}" defer></script>` : ''}
` : ''}<script src="${asset('js-flag.js', assetBase)}"></script>
<link rel="stylesheet" href="${asset('app.css', assetBase)}">
${bodyClass.includes('landing') ? html`<script src="${asset('vendor/lenis.min.js', assetBase)}" defer></script>
` : ''}<script src="${asset('app.js', assetBase)}" defer></script>
</head>
<body class="${bodyClass}">
<a class="skip-link" href="#conteudo">Pular para o conteúdo</a>`;
}

const flashBox = (flash) => flash
  ? html`<div class="flash flash-${flash.type || 'ok'}" role="${flash.type === 'error' ? 'alert' : 'status'}">${flash.message}</div>`
  : '';

/**
 * Layout das páginas públicas (site, cadastro, login).
 * staticSite: versão estática para o GitHub Pages (caminhos relativos e sem login/cadastro).
 */
function publicPage(title, body, { user = null, bodyClass = 'site', staticSite = false, ctaHref = '/cadastro', assetBase = null, current = '' } = {}) {
  const home = staticSite ? './' : '/';
  const base = assetBase || (staticSite ? './static/' : '/static/');
  return html`${head(title, { bodyClass, assetBase: base })}
<div class="depth" aria-hidden="true"><i class="depth-glow dg1"></i><i class="depth-glow dg2"></i><i class="depth-glow dg3"></i><i class="depth-grain"></i><i class="depth-fog"></i></div>
<header class="site-header">
  <div class="container nav">
    <a href="${home}" aria-label="ClubPay — página inicial">${navBrand()}</a>
    <button class="tt" type="button" data-theme-toggle aria-label="Mudar para o tema claro" title="Tema claro">
      <span class="tt-track" aria-hidden="true"></span><svg class="tt-sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><svg class="tt-moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
    </button>
    ${staticSite
      ? html`<a class="nav-link-thin" href="${ctaHref}">Começar agora</a>`
      : html`<div class="nav-end">${raw('<!--idiomas-->')}<a class="nav-link-thin" href="${user ? '/app' : '/entrar'}">Abrir painel</a></div>`}
  </div>
</header>
<main id="conteudo">${body}</main>
<footer class="site-footer">
  <div class="container footer-grid">
    <div><a href="${home}" class="footer-brand" aria-label="ClubPay — página inicial">${navBrand()}</a><p class="muted small">Fidelidade digital para empresas que valorizam seus clientes.</p>
      ${staticSite ? '' : html`<p class="small footer-links"><a href="/entrar">Entrar na minha conta</a> · <a href="${ctaHref}">Criar conta</a></p>
      <p class="small footer-links"><a href="/termos">Termos de uso</a> · <a href="/privacidade">Política de privacidade</a></p>`}</div>
    <p class="muted small">Apple Wallet e iPhone são marcas da Apple Inc. Google Wallet é marca da Google LLC.
      O ClubPay não é afiliado nem endossado por essas empresas. As telas de celular desta página são ilustrações.</p>
  </div>
  ${footerWord}
  <div class="container footer-legal"><p class="muted small">ClubPay · CNPJ 70.098.328/0001-78</p></div>
</footer>
${staticSite ? '' : raw('<!--assistente-->')}
</body></html>`;
}

/** Engrenagem de aparência (claro, escuro, automático). Só aparece com JavaScript, que a controla. */
const svg = (d) => html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const themePicker = html`<div class="theme-pick" data-theme-pick hidden>
  <button class="theme-btn liquid-glass glass-gear" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="tema-menu" data-theme-btn title="Aparência">
    ${svg('M12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z')}
    <span class="sr-only">Aparência do site</span>
  </button>
  <div class="theme-menu liquid-glass" id="tema-menu" role="menu" aria-label="Aparência" hidden>
    <p class="theme-menu-title" aria-hidden="true">Aparência</p>
    <button type="button" role="menuitemradio" aria-checked="false" data-theme-set="claro">${svg('M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4')}<span>Claro</span></button>
    <button type="button" role="menuitemradio" aria-checked="false" data-theme-set="escuro">${svg('M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z')}<span>Escuro</span></button>
    <button type="button" role="menuitemradio" aria-checked="false" data-theme-set="auto">${svg('M3 4h18v12H3zM8 20h8M12 16v4')}<span>Automático<small>igual ao seu aparelho</small></span></button>
  </div>
</div>`;

const NAV = [
  { group: 'Operação', href: '/app', label: 'Visão geral', icon: 'M3 12l9-8 9 8M5 10v10h14V10', perm: null },
  { group: 'Operação', href: '/app/caixa', label: 'Caixa', icon: 'M4 7h16v12H4zM4 11h16M8 15h3', perm: ['transactions.earn', 'transactions.redeem'] },
  { group: 'Operação', href: '/app/clientes', label: 'Clientes', icon: 'M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6z', perm: ['customers.view'] },
  { group: 'Fidelidade', href: '/app/programa', label: 'Programa', icon: 'M4 6h16v12H4zM8 10h8M8 14h5', perm: ['program.edit'] },
  { group: 'Fidelidade', href: '/app/recompensas', label: 'Recompensas', icon: 'M20 12v8H4v-8M2 7h20v5H2zM12 20V7M12 7a3 3 0 10-3-3c0 2 3 3 3 3zm0 0a3 3 0 113-3c0 2-3 3-3 3z', perm: ['program.edit'] },
  { group: 'Fidelidade', href: '/app/qrcode', label: 'QR Code', icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2', perm: null },
  { group: 'Fidelidade', href: '/app/campanhas', label: 'Campanhas', icon: 'M4 10v4h3l6 4V6L7 10H4zM17 9a4 4 0 010 6', perm: ['notifications.send'] },
  { group: 'Gestão', href: '/app/relatorios', label: 'Relatórios', icon: 'M5 20V10M12 20V4M19 20v-7', perm: ['reports.view'] },
  { group: 'Gestão', href: '/app/equipe', label: 'Equipe', icon: 'M17 20v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M10 11a3 3 0 100-6 3 3 0 000 6zM21 20v-1a4 4 0 00-3-3.9M16 5.1a3 3 0 010 5.8', perm: ['users.manage'] },
  { group: 'Gestão', href: '/app/auditoria', label: 'Auditoria', icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', perm: ['audit.view'] },
  { group: 'Conta', href: '/app/conta', label: 'Minha conta', icon: 'M20 21v-1a5 5 0 00-5-5H9a5 5 0 00-5 5v1M12 11a4 4 0 100-8 4 4 0 000 8z', perm: null },
  { group: 'Conta', href: '/app/assinatura', label: 'Assinatura', icon: 'M3 6h18v12H3zM3 10h18M7 15h4', perm: null },
  { group: 'Conta', href: '/app/integracoes', label: 'Carteiras digitais', icon: 'M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2', perm: ['program.edit'] },
  { group: 'Conta', href: '/app/suporte', label: 'Suporte', icon: 'M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12zM8.5 10.5h7M8.5 13.5h4', perm: null },
];
/** Menu da área da equipe ClubPay (/adm). */
const ADM_NAV = [
  { group: 'Visão', href: '/adm', label: 'Visão geral', icon: 'M3 12l9-8 9 8M5 10v10h14V10' },
  { group: 'Gestão', href: '/adm/followup', label: 'Follow-up', icon: 'M8 3v4M16 3v4M4 9h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM9 14.5l2 2 4-4' },
  { group: 'Gestão', href: '/adm/empresas', label: 'Empresas', icon: 'M4 20V8l8-4 8 4v12M9 20v-6h6v6M4 20h16' },
  { group: 'Gestão', href: '/adm/usuarios', label: 'Usuários', icon: 'M17 20v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M10 11a3 3 0 100-6 3 3 0 000 6zM21 20v-1a4 4 0 00-3-3.9M16 5.1a3 3 0 010 5.8' },
  { group: 'Gestão', href: '/adm/chamados', label: 'Chamados', icon: 'M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12zM8.5 10.5h7M8.5 13.5h4' },
  { group: 'Gestão', href: '/adm/carteiras', label: 'Carteiras digitais', icon: 'M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2' },
  { group: 'Gestão', href: '/adm/assistente', label: 'Assistente de IA', icon: 'M20 11.5a7.5 7.5 0 01-11 6.6L4.5 19.5l1.3-4A7.5 7.5 0 1120 11.5zM9 11.5h.01M12.5 11.5h.01M16 11.5h.01' },
  { group: 'Gestão', href: '/adm/documentos', label: 'Termos e privacidade', icon: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6' },
  { group: 'Segurança', href: '/adm/seguranca', label: 'Segurança do acesso', icon: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3M12 15v2' },
  { group: 'Segurança', href: '/adm/atividade', label: 'Atividade da equipe', icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' },
];

const icon = (d) => html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Aviso de teste grátis ou vencimento próximo, no topo do painel (com barra de progresso do período). */
function billingBanner(st, active) {
  if (!st || active === '/app/assinatura') return '';
  const dias = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
  const bar = (left, total) => html`<span class="bb-bar" aria-hidden="true"><i style="width:${Math.max(4, Math.min(100, Math.round(((total - left) / total) * 100)))}%"></i></span>`;
  const quando = (d) => d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ');
  const ultimoDia = st.until - Date.now() <= 86400000;
  if (st.state === 'trial') {
    return html`<div class="billing-banner bb${ultimoDia ? ' is-warn' : ''}"><span class="bb-dot" aria-hidden="true"></span>
      <p><strong>Teste grátis</strong> · ${ultimoDia ? html`termina em ${quando(st.until)}` : html`faltam ${dias(st.daysLeft)}`}</p>${bar(st.daysLeft, 3)}
      <a class="bb-cta" href="/app/assinatura">Escolher um plano</a></div>`;
  }
  if (st.state === 'active' && st.daysLeft <= 5) {
    const total = st.cycle === 'anual' ? 365 : 30;
    return html`<div class="billing-banner bb is-warn"><span class="bb-dot" aria-hidden="true"></span>
      <p><strong>${ultimoDia ? 'Seu plano vence em menos de 24 horas' : `Seu plano vence em ${dias(st.daysLeft)}`}</strong> · ${quando(st.until)}. Depois disso o painel e o caixa fecham até a renovação.</p>${bar(st.daysLeft, total)}
      <a class="bb-cta" href="/app/assinatura">Renovar agora</a></div>`;
  }
  return '';
}

/** Selo do plano ao lado do nome da empresa. */
function planChip(st) {
  if (!st) return '';
  if (st.state === 'trial') return html`<span class="plan-chip is-trial">Teste</span>`;
  if (st.state === 'active') return html`<span class="plan-chip">${st.plan ? st.plan.name : 'Ativo'}</span>`;
  return html`<span class="plan-chip is-off">Vencido</span>`;
}

/**
 * Barra fixa embaixo no celular: o que o dono mais usa ao alcance do polegar. "Menu" abre todas as opções.
 * O Caixa fica em destaque; sem permissão para uma tela, o atalho dela não aparece.
 */
const TABS = [['/app', 'Início'], ['/app/clientes', 'Clientes'], ['/app/caixa', 'Caixa'], ['/app/recompensas', 'Prêmios']];
function tabBar(items, active) {
  const tabs = TABS.map(([href, label]) => ({ label, item: items.find((n) => n.href === href) })).filter((t) => t.item);
  const inTabs = tabs.some((t) => t.item.href === active);
  return html`<nav class="tabbar" aria-label="Atalhos">
    ${tabs.map(({ label, item }) => html`<a href="${item.href}" class="${item.href === '/app/caixa' ? 'is-main' : ''}" ${active === item.href ? raw('aria-current="page"') : ''}><i>${icon(item.icon)}</i><span>${label}</span></a>`)}
    <button type="button" class="${inTabs ? '' : 'is-here'}" aria-controls="sidebar" aria-expanded="false" data-menu-toggle><i>${icon('M4 7h16M4 12h16M4 17h16')}</i><span>Menu</span></button>
  </nav>`;
}

/** Cobra o WhatsApp de quem ainda não informou (contas antigas ou campo pulado no cadastro). Some quando a pessoa salva. */
function whatsappBanner(req, res, active) {
  const u = req.user;
  if (u.company.whatsapp || req.session.readOnly || active === '/app/conta' || !['owner', 'admin'].includes(u.role)) return '';
  return html`<form class="wa-ask" method="post" action="/app/conta/whatsapp"><input type="hidden" name="_csrf" value="${res.locals.csrf}">
    <p><strong>Falta o seu WhatsApp</strong><span>É por ele que a equipe ClubPay ajuda você e fala sobre a sua conta. Seus clientes não veem.</span></p>
    <input name="whatsapp" type="tel" inputmode="tel" required maxlength="20" autocomplete="tel" placeholder="(11) 91234-5678" aria-label="Seu WhatsApp, com DDD">
    <button class="btn btn-primary" type="submit">Salvar</button></form>`;
}

/** Layout do painel administrativo. */
function appPage(req, res, title, body, { active = '', adm = false } = {}) {
  const user = adm ? req.staff : req.user;
  const items = adm ? ADM_NAV : NAV.filter((n) => !n.perm || n.perm.some((p) => user.permissions.has(p)));
  const viewing = !adm && req.session && req.session.readOnly;
  const support = require('../services/support');
  const notice = adm ? support.staffNotice() : support.ownerNotice(user.company_id);
  const supportHref = adm ? '/adm/chamados' : '/app/suporte';
  const badge = (cls) => html`<span class="${cls}" data-aviso-n ${notice.n ? '' : raw('hidden')}>${notice.n > 99 ? '99+' : notice.n}</span>`;
  const groups = [];
  for (const n of items) {
    const last = groups[groups.length - 1];
    if (last && last[0] === n.group) last[1].push(n); else groups.push([n.group, [n]]);
  }
  return html`${head(title, { bodyClass: 'app', manifest: adm ? '/adm/app.webmanifest' : '/static/app/painel.webmanifest' })}
<div class="app-shell${adm ? '' : ' has-tabs'}">
  <aside class="sidebar" id="sidebar" aria-label="Menu do painel">
    <div class="sidebar-top"><a href="/app" aria-label="ClubPay — visão geral">${navBrand()}</a>
      <button class="menu-close" type="button" data-menu-close aria-label="Fechar menu">${icon('M6 6l12 12M18 6L6 18')}</button></div>
    ${adm ? html`<div class="tenant"><span class="tenant-mark" aria-hidden="true">C</span>
      <span class="tenant-info"><strong>Equipe ClubPay</strong><span class="tenant-label">Administração</span></span><span class="plan-chip">Adm</span></div>`
    : html`<div class="tenant"><span class="tenant-mark${res.locals.logoUrl ? ' has-img' : ''}" aria-hidden="true">${res.locals.logoUrl ? html`<img src="${res.locals.logoUrl}" alt="">` : user.company.name.slice(0, 1).toUpperCase()}</span>
      <span class="tenant-info"><strong>${user.company.name}</strong><span class="tenant-label">Empresa</span></span>${planChip(res.locals.billing)}</div>`}
    <nav>${groups.map(([g, list]) => html`<div class="nav-group"><p class="nav-group-title">${g}</p><ul>
      ${list.map((n) => html`<li><a href="${n.href}" ${active === n.href ? raw('aria-current="page"') : ''}>${icon(n.icon)}<span>${n.label}</span>${n.href === supportHref ? badge('nav-n') : ''}</a></li>`)}
    </ul></div>`)}
      ${adm ? '' : html`<a class="menu-public" href="/c/${user.company.slug}" target="_blank" rel="noopener">${icon('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5')}<span>Abrir a página do cliente</span></a>`}</nav>
    <div class="sidebar-foot">
      <div class="me"><span class="avatar" aria-hidden="true">${user.name.slice(0, 1).toUpperCase()}</span>
        <span><strong>${user.name}</strong><small>${user.email}</small></span></div>
      <form method="post" action="${adm ? '/adm/sair' : '/sair'}"><input type="hidden" name="_csrf" value="${res.locals.csrf}">
        <button class="btn btn-ghost btn-sm btn-block" type="submit">${viewing ? 'Encerrar visualização' : 'Sair'}</button></form>
    </div>
  </aside>
  <div class="menu-backdrop" data-menu-close aria-hidden="true"></div>
  <div class="main">
    <header class="topbar">
      <button class="menu-toggle" type="button" aria-controls="sidebar" aria-expanded="false" data-menu-toggle>
        ${icon('M4 7h16M4 12h16M4 17h16')}<span class="sr-only">Abrir menu</span></button>
      <div class="topbar-title"><span class="crumb">${adm ? 'Área ClubPay' : user.company.name}</span><h1>${title}</h1></div>
      ${adm ? '' : html`<a class="btn btn-ghost btn-sm topbar-link" href="/c/${user.company.slug}" target="_blank" rel="noopener">${icon('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5')}<span>Página do cliente</span></a>`}
      <a class="bell" href="${supportHref}" title="${adm ? 'Chamados para responder' : 'Respostas do suporte'}" ${viewing ? '' : raw(`data-aviso="${adm ? '/adm' : '/app'}/avisos"`)} data-aviso-de="${adm ? 'adm' : 'app'}-${user.id}" data-aviso-item="${JSON.stringify(notice)}">
        ${icon('M18 9a6 6 0 10-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9zM10 20a2.2 2.2 0 004 0')}<span class="sr-only">${adm ? 'Chamados para responder' : 'Respostas do suporte'}:</span>${badge('bell-n')}</a>
      ${themePicker}
    </header>
    <main id="conteudo" class="content">
      ${viewing ? html`<div class="view-banner" role="status"><p><strong>Modo visualização da equipe ClubPay.</strong> Você está vendo o painel de ${user.company.name} sem poder alterar nada.</p>
        <form method="post" action="/sair"><input type="hidden" name="_csrf" value="${res.locals.csrf}"><button class="btn btn-sm btn-primary" type="submit">Encerrar visualização</button></form></div>` : ''}
      ${flashBox(res.locals.flash)}
      ${adm ? '' : billingBanner(res.locals.billing, active)}
      ${adm ? '' : whatsappBanner(req, res, active)}
      ${body}
    </main>
  </div>
  ${adm ? '' : tabBar(items, active)}
</div>
${adm ? '' : require('./assistant').widget({ inPanel: true })}
</body></html>`;
}

/** Prévia do link da loja: nome, prêmio e imagem dela (a do ClubPay fala com o lojista, não com o cliente). */
const storeSocial = (company, program, title, description) => ({
  site: company.name, title, description, image: `/marca/${company.slug}/previa.png?v=${encodeURIComponent(program.updated_at)}`,
});

/** Layout das páginas do cliente final (cadastro e cartão), com as cores da empresa. */
function customerPage(title, body, program, { bodyClass = 'customer', assetBase = '/static/', manifest = null, social = null } = {}) {
  const joinPage = bodyClass.includes('join-page');
  return html`${head(title, { bodyClass, assetBase, manifest, social })}
<main id="conteudo" class="customer-main" style="--brand-bg:${program ? program.bg_color : '#5c2d0e'};--brand-fg:${program ? program.fg_color : '#fff'};--brand-label:${program ? program.label_color : '#fddbc4'}">
  ${body}
</main>
${joinPage ? '' : html`<footer class="customer-footer"><span>Cartão digital por</span> ${brand}</footer>`}
</body></html>`;
}

module.exports = { publicPage, appPage, customerPage, storeSocial, flashBox, icon, brand, brandFor, asset };

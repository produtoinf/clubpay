'use strict';
const { html, raw, fmtInt } = require('./html');
const { customerPage, flashBox } = require('./layout');
const { csrfField, progressBar } = require('./components');

function join(res, { company, program, values = {}, error = null, logoUrl }) {
  return customerPage(`Cadastro — ${program.name}`, html`
<section class="c-card-wrap">
  <header class="c-hero">
    ${logoUrl ? html`<img class="c-logo" src="${logoUrl}" alt="Logotipo ${company.name}" width="64" height="64">` : ''}
    <p class="c-eyebrow">${company.name}</p>
    <h1>${program.name}</h1>
    <p>Cadastre-se para receber seu cartão de fidelidade digital e ${program.loyalty_mode === 'stamps' ? 'ganhar selos' : 'acumular pontos'} a cada compra.</p>
  </header>
  <div class="c-panel">
    ${flashBox(error && { type: 'error', message: error })}
    <form method="post" action="/c/${company.slug}" class="form" novalidate>
      ${csrfField(res)}
      <label>Nome completo<input name="name" required maxlength="80" autocomplete="name" value="${values.name || ''}"></label>
      <label>E-mail<input name="email" type="email" maxlength="254" autocomplete="email" value="${values.email || ''}"></label>
      <label>Celular (opcional)<input name="phone" type="tel" maxlength="30" autocomplete="tel" inputmode="tel" value="${values.phone || ''}"></label>
      <label class="check"><input type="checkbox" name="marketing_consent" value="1" ${values.marketing_consent ? raw('checked') : ''}>
        <span>Quero receber avisos de ${program.loyalty_mode === 'stamps' ? 'selos' : 'pontos'}, recompensas e novidades de ${company.name}.</span></label>
      <label class="check"><input type="checkbox" name="privacy" value="1" required>
        <span>Concordo com o uso dos meus dados para o programa de fidelidade, conforme a LGPD.</span></label>
      <button class="btn btn-brand btn-block btn-lg" type="submit">Receber meu cartão</button>
    </form>
    ${program.terms ? html`<details class="terms"><summary>Regras do programa</summary><p>${program.terms}</p></details>` : ''}
  </div>
</section>`, program);
}

function card(res, { ctx, qrSvg, logoUrl, wallets, googleUrl, redemption, redemptionQr, error, created }) {
  const { card: k, program, rewards, available, next } = ctx;
  const statusText = k.status === 'active' ? null : k.status === 'suspended' ? 'Suspenso' : 'Cancelado';
  const firstName = String(k.customer_name).trim().split(/\s+/)[0];
  const stamps = program.loyalty_mode === 'stamps';
  const u = { one: stamps ? 'selo' : 'ponto', many: stamps ? 'selos' : 'pontos', short: stamps ? 'selos' : 'pts' };
  const target = next ? next.points_cost : (rewards[rewards.length - 1]?.points_cost || 0);
  const ratio = target ? Math.min(1, k.points_balance / target) : 0;
  // Selos: uma casa por selo (cartela de verdade, até 20). Pontos: 5 marcadores, cada um = 20% do caminho.
  const realCard = stamps && target > 0 && target <= 20;
  const marks = realCard ? target : 5;
  const filled = realCard ? Math.min(k.points_balance, target) : next ? Math.floor(ratio * marks) : (target ? marks : 0);
  const icon = (d, cls = '') => html`<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const I = {
    gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2.5 0-4.5-1-4.5-2.6C7.5 3 9.6 2.4 12 7zm0 0c2.5 0 4.5-1 4.5-2.6C16.5 3 14.4 2.4 12 7z',
    chev: 'M9 6l6 6-6 6', home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z', wallet: 'M5 7h12l1-3H7zM4 7h16v13H4zM16 13.5h2',
    qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2', news: 'M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 20.5a2 2 0 004 0',
    doc: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  };
  const star = html`<svg viewBox="-1 -1 2 2" aria-hidden="true"><path d="M0,-.95 L.22,-.3 .9,-.29 .36,.12 .56,.77 0,.38 -.56,.77 -.36,.12 -.9,-.29 -.22,-.3Z" fill="currentColor"/></svg>`;

  return customerPage(`Meu cartão — ${program.name}`, html`
<div class="cx" id="inicio">
  <header class="cx-top">
    <div class="cx-appbar">
      <span class="cx-brand">${logoUrl ? html`<img src="${logoUrl}" alt="" width="34" height="34">` : html`<span class="cx-initial" aria-hidden="true">${k.company_name.slice(0, 1)}</span>`}<b>${k.company_name}</b></span>
      ${k.last_message ? html`<a class="cx-bell" href="#novidades" aria-label="Ver novidades">${icon(I.news)}<i aria-hidden="true"></i></a>` : ''}
    </div>
    <h1>Olá, ${firstName} <span aria-hidden="true">👋</span></h1>
    <p>Acompanhe seus ${u.many} e recompensas.</p>
  </header>

  <div class="cx-body">
    ${created ? html`<div class="flash flash-ok" role="status">Cadastro concluído! Adicione o cartão à carteira do seu celular.</div>` : ''}
    ${flashBox(error && { type: 'error', message: error })}
    ${redemption ? html`<section class="cx-panel redemption" role="status" aria-live="polite">
      <p class="c-eyebrow">Código de resgate · ${redemption.reward.name}</p>
      <div class="redeem-code">${redemption.code.slice(0, 4)} ${redemption.code.slice(4)}</div>
      <div class="redeem-qr">${raw(redemptionQr)}</div>
      <p class="small">Mostre este código no caixa. Válido por 10 minutos e apenas uma vez.
        Os ${u.many} são descontados somente quando o atendente confirmar.</p>
    </section>` : ''}

    <section class="cx-card" aria-labelledby="cx-program">
      <div class="cx-card-head">
        <span class="cx-avatar">${logoUrl ? html`<img src="${logoUrl}" alt="" width="48" height="48">` : html`<span aria-hidden="true">${program.name.slice(0, 1)}</span>`}</span>
        <span class="cx-card-title"><b id="cx-program">${program.name}</b><small>Cartão Fidelidade${statusText ? ` · ${statusText}` : ''}</small></span>
        <a class="cx-gift" href="#recompensas" aria-label="Ver recompensas">${icon(I.gift)}</a>
      </div>
      <div class="cx-points"><strong>${fmtInt(k.points_balance)}</strong><span>${k.points_balance === 1 ? u.one : u.many}</span></div>
      ${target ? html`
      <div class="cx-marks${realCard && marks > 6 ? ' is-grid' : ''}" aria-hidden="true">${Array.from({ length: marks }, (_, i) => (i < filled ? html`<span class="on">${star}</span>` : html`<span></span>`))}</div>
      <p class="cx-count">${next ? `${fmtInt(k.points_balance)} de ${fmtInt(next.points_cost)} ${u.many} para ${next.name}` : 'Todas as recompensas liberadas!'}</p>
      ${progressBar(k.points_balance, target, 'Progresso até a próxima recompensa')}` : ''}
    </section>

    ${next ? html`<a class="cx-row cx-next" href="#recompensas">${icon(I.gift, 'lg')}<span><small>Próxima recompensa</small><b>${next.name}</b></span><em>faltam ${fmtInt(next.points_cost - k.points_balance)}</em>${icon(I.chev, 'chev')}</a>`
      : available.length ? html`<a class="cx-row cx-next" href="#recompensas">${icon(I.gift, 'lg')}<span><small>Pronto para resgatar</small><b>${available.length} recompensa(s)</b></span>${icon(I.chev, 'chev')}</a>` : ''}

    <section class="cx-panel" id="carteira" aria-labelledby="cx-wallet">
      <h2 id="cx-wallet">Guarde na carteira do celular</h2>
      ${k.status === 'active' ? html`<div class="wallet-buttons">
        ${wallets.apple.configured
          ? html`<a class="wallet-btn" href="/cartao/${k.public_token}/apple.pkpass" download>Adicionar à Apple Wallet</a>`
          : html`<span class="wallet-btn is-disabled" aria-disabled="true">Adicionar à Apple Wallet</span>`}
        ${wallets.google.configured && googleUrl
          ? html`<a class="wallet-btn" href="${googleUrl}" rel="noopener">Adicionar à Google Wallet</a>`
          : html`<span class="wallet-btn is-disabled" aria-disabled="true">Adicionar à Google Wallet</span>`}
      </div>
      ${(!wallets.apple.configured || !wallets.google.configured)
        ? html`<p class="small c-note">${!wallets.apple.configured && !wallets.google.configured ? 'As carteiras digitais ainda não foram configuradas por este programa.' : !wallets.apple.configured ? 'A Apple Wallet ainda não foi configurada por este programa.' : 'A Google Wallet ainda não foi configurada por este programa.'}
          Salve esta página nos favoritos para mostrar seu cartão no caixa.</p>` : ''}`
        : html`<p class="flash flash-error">Este cartão está ${statusText.toLowerCase()}. Procure ${k.company_name}.</p>`}
    </section>

    <section class="cx-panel cx-qr" id="qr" aria-labelledby="cx-qr-t">
      <h2 id="cx-qr-t">Mostre no caixa</h2>
      <div class="cx-qr-box">${raw(qrSvg)}</div>
      <p class="cx-serial">Cartão nº <b>${k.serial}</b></p>
    </section>

    <section class="cx-panel" id="recompensas" aria-labelledby="cx-rw">
      <h2 id="cx-rw">Recompensas</h2>
      ${rewards.length ? html`<ul class="reward-list">${rewards.map((r) => html`<li>
        <div><strong>${r.name}</strong>${r.description ? html`<small>${r.description}</small>` : ''}</div>
        <div class="reward-action"><span class="pts">${fmtInt(r.points_cost)} ${u.short}</span>
          ${k.status === 'active' && r.points_cost <= k.points_balance
            ? html`<form method="post" action="/cartao/${k.public_token}/resgatar">${csrfField(res)}<input type="hidden" name="reward_id" value="${r.id}"><button class="btn btn-brand btn-sm" type="submit">Resgatar</button></form>`
            : html`<span class="badge badge-muted">${fmtInt(r.points_cost - k.points_balance)} faltando</span>`}
        </div></li>`)}</ul>` : html`<p class="muted">Nenhuma recompensa cadastrada ainda.</p>`}
    </section>

    ${k.last_message ? html`<section class="cx-panel" id="novidades" aria-labelledby="cx-news"><h2 id="cx-news">Novidades</h2><p>${k.last_message}</p></section>` : ''}
    ${program.terms ? html`<section class="cx-panel" id="regras"><details class="terms"><summary>Regras do programa</summary><p>${program.terms}</p></details></section>` : ''}
    <p class="small muted center">Esta página é pessoal: não compartilhe o link.</p>
  </div>

  <nav class="cx-tabs" aria-label="Atalhos do cartão">
    <a href="#inicio" class="on">${icon(I.home)}<small>Início</small></a>
    <a href="#carteira">${icon(I.wallet)}<small>Carteira</small></a>
    <a href="#qr" class="cx-scan" aria-label="Mostrar QR do cartão">${icon(I.qr)}</a>
    <a href="#recompensas">${icon(I.gift)}<small>Recompensas</small></a>
    <a href="${program.terms ? '#regras' : '#recompensas'}">${icon(I.doc)}<small>Regras</small></a>
  </nav>
</div>`, program, { bodyClass: 'customer customer-app' });
}

function joinExists(program, company) {
  return customerPage(program.name, html`<section class="c-card-wrap"><div class="c-panel">
  <h1>Você já participa</h1>
  <p>Já existe um cartão de ${company.name} para este e-mail. Para proteger seus dados, o link do cartão não é exibido aqui:
  peça ao atendente para mostrar o QR do seu cartão ou reenviar o link.</p></div></section>`, program);
}

module.exports = { join, card, joinExists };

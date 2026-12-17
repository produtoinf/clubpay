'use strict';
const { html, raw, fmtInt } = require('./html');
const { customerPage, flashBox } = require('./layout');
const { csrfField, passCard, progressBar } = require('./components');

function join(res, { company, program, values = {}, error = null, logoUrl }) {
  return customerPage(`Cadastro — ${program.name}`, html`
<section class="c-card-wrap">
  <header class="c-hero">
    ${logoUrl ? html`<img class="c-logo" src="${logoUrl}" alt="Logotipo ${company.name}" width="64" height="64">` : ''}
    <p class="c-eyebrow">${company.name}</p>
    <h1>${program.name}</h1>
    <p>Cadastre-se para receber seu cartão de fidelidade digital e acumular pontos a cada compra.</p>
  </header>
  <div class="c-panel">
    ${flashBox(error && { type: 'error', message: error })}
    <form method="post" action="/c/${company.slug}" class="form" novalidate>
      ${csrfField(res)}
      <label>Nome completo<input name="name" required maxlength="80" autocomplete="name" value="${values.name || ''}"></label>
      <label>E-mail<input name="email" type="email" maxlength="254" autocomplete="email" value="${values.email || ''}"></label>
      <label>Celular (opcional)<input name="phone" type="tel" maxlength="30" autocomplete="tel" inputmode="tel" value="${values.phone || ''}"></label>
      <label class="check"><input type="checkbox" name="marketing_consent" value="1" ${values.marketing_consent ? raw('checked') : ''}>
        <span>Quero receber avisos de pontos, recompensas e novidades de ${company.name}.</span></label>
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
  const target = next ? next.points_cost : (rewards[rewards.length - 1]?.points_cost || 0);
  const walletBtns = html`<div class="wallet-buttons">
    ${wallets.apple.configured
      ? html`<a class="wallet-btn" href="/cartao/${k.public_token}/apple.pkpass" download>Adicionar à Apple Wallet</a>`
      : html`<span class="wallet-btn is-disabled" aria-disabled="true">Adicionar à Apple Wallet</span>`}
    ${wallets.google.configured && googleUrl
      ? html`<a class="wallet-btn" href="${googleUrl}" rel="noopener">Adicionar à Google Wallet</a>`
      : html`<span class="wallet-btn is-disabled" aria-disabled="true">Adicionar à Google Wallet</span>`}
  </div>
  ${(!wallets.apple.configured || !wallets.google.configured)
    ? html`<p class="small c-note">${!wallets.apple.configured && !wallets.google.configured ? 'As carteiras digitais ainda não foram configuradas por este programa.' : !wallets.apple.configured ? 'A Apple Wallet ainda não foi configurada por este programa.' : 'A Google Wallet ainda não foi configurada por este programa.'}
      Use esta página (salve nos favoritos) para mostrar seu cartão no caixa.</p>` : ''}`;

  return customerPage(`Meu cartão — ${program.name}`, html`
<section class="c-card-wrap">
  ${created ? html`<div class="flash flash-ok" role="status">Cadastro concluído! Adicione o cartão à carteira do seu celular.</div>` : ''}
  ${flashBox(error && { type: 'error', message: error })}
  ${redemption ? html`<div class="c-panel redemption" role="status" aria-live="polite">
      <p class="c-eyebrow">Código de resgate · ${redemption.reward.name}</p>
      <div class="redeem-code">${redemption.code.slice(0, 4)} ${redemption.code.slice(4)}</div>
      <div class="redeem-qr">${raw(redemptionQr)}</div>
      <p class="small">Mostre este código no caixa. Válido por 10 minutos e apenas uma vez.
        Os pontos são descontados somente quando o atendente confirmar.</p>
    </div>` : ''}
  <div class="c-pass">
    ${passCard({ programName: program.name, companyName: k.company_name, memberName: k.customer_name, points: k.points_balance,
      nextLabel: next ? 'PRÓXIMA RECOMPENSA' : 'RECOMPENSAS', nextValue: next ? `${next.name} · faltam ${fmtInt(next.points_cost - k.points_balance)}` : (available.length ? `${available.length} disponível(is)` : '—'),
      bg: program.bg_color, fg: program.fg_color, label: program.label_color, logoUrl, qrSvg, serial: k.serial, status: statusText })}
  </div>
  ${k.status === 'active' ? walletBtns : html`<p class="flash flash-error">Este cartão está ${statusText.toLowerCase()}. Procure ${k.company_name}.</p>`}

  ${target ? html`<div class="c-panel">
    <div class="row-between"><strong>Seu progresso</strong><span class="muted small">${fmtInt(Math.min(k.points_balance, target))} / ${fmtInt(target)} pontos</span></div>
    ${progressBar(k.points_balance, target, 'Progresso até a próxima recompensa')}
    <p class="small muted">${next ? `Faltam ${fmtInt(next.points_cost - k.points_balance)} pontos para ${next.name}.` : 'Você já pode resgatar todas as recompensas disponíveis!'}</p>
  </div>` : ''}

  <div class="c-panel">
    <h2>Recompensas</h2>
    ${rewards.length ? html`<ul class="reward-list">${rewards.map((r) => html`<li>
      <div><strong>${r.name}</strong>${r.description ? html`<small>${r.description}</small>` : ''}</div>
      <div class="reward-action"><span class="pts">${fmtInt(r.points_cost)} pts</span>
        ${k.status === 'active' && r.points_cost <= k.points_balance
          ? html`<form method="post" action="/cartao/${k.public_token}/resgatar">${csrfField(res)}<input type="hidden" name="reward_id" value="${r.id}"><button class="btn btn-brand btn-sm" type="submit">Resgatar</button></form>`
          : html`<span class="badge badge-muted">${fmtInt(r.points_cost - k.points_balance)} faltando</span>`}
      </div></li>`)}</ul>` : html`<p class="muted">Nenhuma recompensa cadastrada ainda.</p>`}
  </div>
  ${k.last_message ? html`<div class="c-panel"><h2>Novidades</h2><p>${k.last_message}</p></div>` : ''}
  <p class="small muted center">Esta página é pessoal: não compartilhe o link. Cartão nº ${k.serial}</p>
</section>`, program);
}

function joinExists(program, company) {
  return customerPage(program.name, html`<section class="c-card-wrap"><div class="c-panel">
  <h1>Você já participa</h1>
  <p>Já existe um cartão de ${company.name} para este e-mail. Para proteger seus dados, o link do cartão não é exibido aqui:
  peça ao atendente para mostrar o QR do seu cartão ou reenviar o link.</p></div></section>`, program);
}

module.exports = { join, card, joinExists };

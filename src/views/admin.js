'use strict';
const whatsapp = require('../services/whatsapp');
const { appleNoticeText } = require('../services/settings');
const { html, raw, fmtInt, fmtMoney, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, idemField, programCard, emptyState, statusBadge, TX_LABELS } = require('./components');
const sec = require('../security');

const can = (req, p) => req.user.permissions.has(p);
/** Unidade do programa (definida pelo roteador do painel): pontos ou selos. */
const U = (res) => res.locals.unit || { mode: 'points', one: 'ponto', many: 'pontos', short: 'pts', upper: 'PONTOS', title: 'Pontos' };
const pts = (n) => html`<span class="${n < 0 ? 'neg' : 'pos'}">${n > 0 ? '+' : ''}${fmtInt(n)}</span>`;

// ---------------- Visão geral ----------------
function dailyChart(daily, u) {
  // últimos 14 dias, incluindo dias sem movimento
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const row = byDay.get(d) || { earned: 0, redeemed: 0 };
    days.push({ day: d, earned: row.earned || 0, redeemed: row.redeemed || 0 });
  }
  const rawMax = Math.max(10, ...days.map((d) => Math.max(d.earned, d.redeemed)));
  const step = 10 ** Math.floor(Math.log10(rawMax));
  const max = [1, 2, 2.5, 5, 10].map((m) => m * step).find((v) => v >= rawMax);
  const W = 520, H = 220, padL = 44, padB = 26, padT = 10;
  const plotH = H - padB - padT;
  const groupW = (W - padL) / days.length;
  const barW = Math.max(4, Math.min(14, groupW / 2 - 4));
  const y = (v) => padT + plotH - (v / max) * plotH;
  const ticks = [0, Math.round(max / 2), max];
  const label = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const bar = (x, v, cls, tip) => {
    if (!v) return '';
    const h = Math.max(2, (v / max) * plotH);
    const top = padT + plotH - h;
    const r = Math.min(4, barW / 2, h);
    // topo arredondado, base reta ancorada na linha de base
    const d = `M${x},${padT + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${padT + plotH} Z`;
    return html`<path class="${cls}" d="${d}" data-tip="${tip}"/>`;
  };
  return html`<figure class="chart viz-root">
  <figcaption class="chart-head"><strong>${u.title} nos últimos 14 dias</strong>
    <span class="legend"><span><i class="sw sw-1"></i>Acumulados</span><span><i class="sw sw-2"></i>Resgatados</span></span></figcaption>
  <div class="chart-box">
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de barras: ${u.many} acumulados e resgatados por dia nos últimos 14 dias. Tabela com os valores logo abaixo.">
    ${ticks.map((t) => html`<g class="grid"><line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text x="${padL - 8}" y="${y(t) + 4}" text-anchor="end">${fmtInt(t)}</text></g>`)}
    ${days.map((d, i) => {
      const gx = padL + i * groupW + groupW / 2;
      return html`<g class="bar-group" data-tip="${label(d.day)}: ${fmtInt(d.earned)} acumulados · ${fmtInt(d.redeemed)} resgatados">
        <rect class="hit" x="${padL + i * groupW}" y="${padT}" width="${groupW}" height="${plotH}"/>
        ${bar(gx - barW - 1, d.earned, 'b1', '')}${bar(gx + 1, d.redeemed, 'b2', '')}
        ${i % 2 === 1 || days.length < 8 ? html`<text class="xl" x="${gx}" y="${H - 6}" text-anchor="middle">${label(d.day)}</text>` : ''}
      </g>`;
    })}
  </svg>
  <div class="chart-tip" role="status" aria-live="polite" hidden></div>
  </div>
  <details class="table-view"><summary>Ver dados em tabela</summary>
    <table class="table compact"><thead><tr><th scope="col">Dia</th><th scope="col">Acumulados</th><th scope="col">Resgatados</th></tr></thead>
    <tbody>${days.map((d) => html`<tr><td>${label(d.day)}</td><td>${fmtInt(d.earned)}</td><td>${fmtInt(d.redeemed)}</td></tr>`)}</tbody></table>
  </details>
</figure>`;
}

const KPI_ICONS = {
  users: 'M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6zM21 19v-1a3.5 3.5 0 00-2.5-3.4M17 4.6a3 3 0 010 5.8',
  card: 'M3 7a2 2 0 012-2h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 10h18M7 15h3',
  up: 'M4 17l6-6 4 4 6-7M14 8h6v6',
  gift: 'M20 12v8H4v-8M2 7h20v5H2zM12 20V7M12 7a3 3 0 10-3-3c0 2 3 3 3 3zm0 0a3 3 0 113-3c0 2-3 3-3 3z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  money: 'M12 3v18M17 7.5C17 5.6 14.8 4.5 12 4.5S7 5.6 7 7.5 9.2 10.4 12 11s5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3',
};
const kIcon = (d) => html`<span class="kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

/** Saudação conforme a hora de Brasília. */
function greeting(name) {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date()));
  const part = h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const date = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date());
  return { text: `${part}, ${String(name).split(' ')[0]}`, date: date.charAt(0).toUpperCase() + date.slice(1) };
}

function dashboard(req, res, { totals, daily, recent }, wallets) {
  const u = U(res);
  const kpi = (iconD, label, value, hint = '', tone = '') => html`<div class="kpi${tone ? ` kpi-${tone}` : ''}">
    <div class="kpi-top">${kIcon(iconD)}<span class="kpi-label">${label}</span></div>
    <strong class="kpi-value">${value}</strong>${hint ? html`<span class="kpi-hint">${hint}</span>` : ''}</div>`;

  const steps = [
    { done: true, title: 'Conta criada', text: 'Seu programa de fidelidade já existe.' },
    { done: Boolean(res.locals.logoUrl), title: 'Adicione a foto do comércio', text: 'Sua logo ou fachada no cartão do cliente.', href: '/app/programa#foto', cta: 'Adicionar foto' },
    { done: totals.activeRewards > 0, title: 'Cadastre recompensas', text: 'Dê motivos para o cliente voltar.', href: '/app/recompensas', cta: 'Criar recompensa' },
    { done: wallets.apple.configured || wallets.google.configured, title: 'Ative as carteiras digitais', text: 'Libera os botões de Apple Wallet e Google Wallet.', href: '/app/integracoes', cta: 'Configurar' },
    { done: totals.customers > 0, title: 'Cadastre o primeiro cliente', text: 'Imprima o QR Code e deixe no balcão.', href: '/app/qrcode', cta: 'Gerar QR Code' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const check = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const onboarding = doneCount < steps.length ? html`<section class="card onboard" aria-labelledby="onb-title">
  <div class="onboard-head">
    <div><h2 id="onb-title">Primeiros passos</h2><p class="muted">Complete para deixar o ClubPay pronto para os seus clientes.</p></div>
    <div class="onboard-progress" role="img" aria-label="${doneCount} de ${steps.length} concluídos">
      <span class="onboard-count"><strong>${doneCount}</strong>/${steps.length}</span>
      <span class="onboard-bar"><i style="width:${Math.round((doneCount / steps.length) * 100)}%"></i></span>
    </div>
  </div>
  <ol class="steps">${steps.map((st) => html`<li class="${st.done ? 'is-done' : ''}">
    <span class="step-mark" aria-hidden="true">${st.done ? check : ''}</span>
    <span class="step-body"><strong>${st.title}</strong><small>${st.text}</small></span>
    ${st.done ? html`<span class="step-status">Concluído</span>` : html`<a class="btn btn-ghost btn-sm" href="${st.href}">${st.cta}</a>`}
  </li>`)}</ol>
</section>` : '';

  const g = greeting(req.user.name);
  const actions = [];
  if (can(req, 'transactions.earn')) actions.push(html`<a class="btn btn-primary btn-sm" href="/app/caixa">Registrar compra</a>`);
  if (can(req, 'customers.edit')) actions.push(html`<a class="btn btn-ghost btn-sm" href="/app/clientes/novo">Novo cliente</a>`);

  return appPage(req, res, 'Visão geral', html`
<div class="dash-hero">
  <div><p class="dash-date">${g.date}</p><h2 class="dash-hello">${g.text}</h2></div>
  ${actions.length ? html`<div class="dash-actions">${actions}</div>` : ''}
</div>
${onboarding}
<section class="kpis" aria-label="Indicadores">
  ${kpi(KPI_ICONS.users, 'Clientes', fmtInt(totals.customers))}
  ${kpi(KPI_ICONS.card, 'Cartões ativos', fmtInt(totals.activeCards), `${fmtInt(totals.issuedCards)} emitidos no total`)}
  ${kpi(KPI_ICONS.up, `${u.title} acumulados`, fmtInt(totals.pointsIssued), `${fmtInt(totals.pointsOutstanding)} em circulação`)}
  ${kpi(KPI_ICONS.gift, `${u.title} resgatados`, fmtInt(totals.pointsRedeemed), `${fmtInt(totals.rewardsRedeemed)} resgates`)}
  ${kpi(KPI_ICONS.star, 'Recompensas ativas', fmtInt(totals.activeRewards))}
  ${kpi(KPI_ICONS.money, 'Vendas pontuadas', fmtMoney(totals.revenue30), 'últimos 30 dias', 'accent')}
</section>
<div class="grid-2 dash-grid">
  <section class="card">${dailyChart(daily, u)}</section>
  <section class="card">
    <div class="row-between card-head"><h2>Atividade recente</h2>${can(req, 'reports.view') ? html`<a class="small link-arrow" href="/app/relatorios">Ver relatórios</a>` : ''}</div>
    ${recent.length ? html`<ul class="activity">${recent.slice(0, 7).map((t) => html`<li>
      <span class="act-type act-${t.type}">${TX_LABELS[t.type]}</span>
      <span class="act-main"><a href="/app/clientes/${t.customer_id}">${t.customer_name}</a>
        <small>${t.reward_name || t.note || ''}${t.amount_cents ? ` · ${fmtMoney(t.amount_cents)}` : ''} · ${fmtDate(t.created_at)}</small></span>
      <span class="act-pts">${pts(t.points)}</span></li>`)}</ul>`
      : emptyState('Sem atividade ainda', 'As compras e resgates aparecerão aqui.')}
  </section>
</div>`, { active: '/app' });
}

// ---------------- Caixa ----------------
function counter(req, res, { card = null, ctx = null, redemption = null, query = '', idem }) {
  const k = card;
  return appPage(req, res, 'Caixa', html`
<div class="grid-2">
  <section class="card counter-id">
    <h2>Identificar cliente</h2>
    <form method="get" action="/app/caixa" class="form-inline is-search" role="search">
      <label class="grow"><span class="sr-only">Código do cartão</span>
        <input name="cartao" value="${query}" placeholder="Código do cartão ou leitura do QR" autocomplete="off" data-scan-target></label>
      <button class="btn btn-primary" type="submit">Buscar</button>
      <button class="btn btn-ghost" type="button" data-scan data-jsqr="/static/vendor/jsQR.js" hidden>Ler QR com a câmera</button>
    </form>
    <video class="scan-video" data-scan-video playsinline muted hidden></video>
    <p class="small muted hint-usb">Leitores de QR USB funcionam como teclado: posicione o cursor no campo e leia o cartão.</p>
    ${k ? html`<div class="counter-card">
      <div class="row-between"><div><strong class="big">${k.customer_name}</strong><div class="muted small">Cartão ${k.serial} · ${statusBadge(k.status)}</div></div>
        <div class="balance"><span>Saldo</span><strong>${fmtInt(k.points_balance)}</strong></div></div>
      ${k.status === 'active' ? html`
      ${can(req, 'transactions.earn') ? html`<form method="post" action="/app/cartoes/${k.id}/compra" class="form-inline">
        ${csrfField(res)}${idemField(idem)}<input type="hidden" name="back" value="caixa">
        <label class="grow">Valor da compra (R$)<input name="amount" inputmode="decimal" required placeholder="0,00"></label>
        <button class="btn btn-primary" type="submit">Registrar compra</button></form>` : ''}
      ${can(req, 'transactions.redeem') && ctx.available.length ? html`<form method="post" action="/app/cartoes/${k.id}/resgate" class="form-inline">
        ${csrfField(res)}${idemField(idem + '-r')}<input type="hidden" name="back" value="caixa">
        <label class="grow">Resgatar recompensa<select name="reward_id">${ctx.available.map((r) => html`<option value="${r.id}">${r.name} — ${fmtInt(r.points_cost)} ${U(res).short}</option>`)}</select></label>
        <button class="btn btn-ghost" type="submit" data-confirm="Confirmar o resgate e descontar os ${U(res).many}?">Resgatar</button></form>` : ''}` : html`<p class="flash flash-error">Cartão ${k.status === 'suspended' ? 'suspenso' : 'cancelado'}: compras e resgates bloqueados.</p>`}
      ${can(req, 'customers.view') ? html`<a class="small" href="/app/clientes/${k.customer_id}">Ver ficha completa →</a>` : ''}
    </div>` : ''}
  </section>
  ${can(req, 'transactions.redeem') ? html`<section class="card">
    <h2>Validar código de resgate</h2>
    <p class="muted small">O cliente gera o código na página do cartão. Cada código vale uma única vez por 10 minutos.</p>
    <form method="get" action="/app/caixa" class="form-inline is-search">
      <label class="grow"><span class="sr-only">Código de resgate</span><input name="codigo" placeholder="Ex.: ABCD 2345" autocomplete="off" autocapitalize="characters" maxlength="12"></label>
      <button class="btn btn-ghost" type="submit">Consultar</button></form>
    ${redemption ? html`<div class="counter-card">
      <div class="row-between"><div><strong class="big">${redemption.reward_name}</strong>
        <div class="muted small">${redemption.customer_name} · cartão ${redemption.serial} · ${fmtInt(redemption.points_cost)} ${U(res).short}</div></div>${statusBadge(redemption.status)}</div>
      ${redemption.status === 'pending' ? html`<form method="post" action="/app/resgates/confirmar">${csrfField(res)}
        <input type="hidden" name="code" value="${redemption.code}">
        <p class="small">Saldo atual do cliente: <strong>${fmtInt(redemption.points_balance)}</strong> ${U(res).many}.</p>
        <button class="btn btn-primary btn-block" type="submit">Confirmar entrega e descontar ${U(res).many}</button></form>`
        : html`<p class="small muted">${redemption.status === 'used' ? `Utilizado em ${fmtDate(redemption.used_at)}.` : 'Este código não pode mais ser usado.'}</p>`}
    </div>` : ''}
  </section>` : ''}
</div>`, { active: '/app/caixa' });
}

// ---------------- Clientes ----------------
function customers(req, res, { rows, q, page, hasMore }) {
  return appPage(req, res, 'Clientes', html`
<section class="card">
  <div class="toolbar">
    <form method="get" class="form-inline grow is-search" role="search"><label class="grow"><span class="sr-only">Buscar clientes</span>
      <input name="q" value="${q}" placeholder="Buscar por nome, e-mail, telefone ou código do cartão" type="search"></label>
      <button class="btn btn-ghost" type="submit">Buscar</button></form>
    ${can(req, 'customers.edit') ? html`<a class="btn btn-primary" href="/app/clientes/novo">Novo cliente</a>` : ''}
  </div>
  ${rows.length ? html`<div class="table-wrap"><table class="table table-cards is-links">
    <thead><tr><th scope="col">Cliente</th><th scope="col">Contato</th><th scope="col">Cartão</th><th scope="col">Status</th><th scope="col" class="num">Saldo</th><th scope="col">Cadastro</th></tr></thead>
    <tbody>${rows.map((c) => html`<tr>
      <td class="tc-title"><a href="/app/clientes/${c.id}"><strong>${c.name}</strong></a></td>
      <td data-label="Contato"><span class="small">${c.email || ''}${c.email && c.phone ? html`<br>` : ''}${c.phone || ''}</span></td>
      <td data-label="Cartão"><code>${c.serial || '—'}</code></td><td data-label="Status">${c.card_status ? statusBadge(c.card_status) : '—'}</td>
      <td class="num tc-end" data-label="Saldo">${fmtInt(c.points_balance)}</td><td class="small" data-label="Cadastro">${fmtDate(c.created_at)}</td></tr>`)}
    </tbody></table></div>
    <nav class="pager" aria-label="Paginação">${page > 1 ? html`<a class="btn btn-ghost btn-sm" href="?q=${encodeURIComponent(q)}&p=${page - 1}">← Anteriores</a>` : ''}
      ${hasMore ? html`<a class="btn btn-ghost btn-sm" href="?q=${encodeURIComponent(q)}&p=${page + 1}">Próximos →</a>` : ''}</nav>`
    : emptyState(q ? 'Nenhum cliente encontrado' : 'Nenhum cliente ainda', q ? 'Tente outro termo de busca.' : 'Cadastre clientes aqui ou divulgue sua página de cadastro.')}
</section>`, { active: '/app/clientes' });
}

function customerForm(req, res, { values = {}, error = null }) {
  res.locals.flash = error ? { type: 'error', message: error } : res.locals.flash;
  return appPage(req, res, 'Novo cliente', html`
<section class="card narrow">
  <form method="post" action="/app/clientes" class="form">${csrfField(res)}
    <label>Nome completo<input name="name" required maxlength="80" value="${values.name || ''}"></label>
    <div class="grid-2 tight"><label>E-mail<input name="email" type="email" maxlength="254" value="${values.email || ''}"></label>
    <label>Telefone<input name="phone" type="tel" maxlength="30" value="${values.phone || ''}"></label></div>
    <label class="check"><input type="checkbox" name="marketing_consent" value="1"> <span>O cliente autorizou receber comunicações de marketing.</span></label>
    <p class="small muted">Um cartão digital é emitido automaticamente. Mostre o QR do cartão para o cliente adicioná-lo à carteira.</p>
    <button class="btn btn-primary" type="submit">Cadastrar e emitir cartão</button>
  </form>
</section>`, { active: '/app/clientes' });
}

function customerDetail(req, res, { customer, cards, history, ctx, cardLinkQr, rewards, idem }) {
  const active = cards.find((c) => c.status !== 'canceled');
  const cardUrl = active ? `/cartao/${active.public_token}` : null;
  return appPage(req, res, customer.name, html`
<div class="grid-2 customer-grid">
  <section class="card">
    <h2>Dados do cliente</h2>
    ${can(req, 'customers.edit') ? html`<form method="post" action="/app/clientes/${customer.id}" class="form">${csrfField(res)}
      <label>Nome<input name="name" required maxlength="80" value="${customer.name}"></label>
      <div class="grid-2 tight"><label>E-mail<input name="email" type="email" value="${customer.email || ''}"></label>
      <label>Telefone<input name="phone" type="tel" value="${customer.phone || ''}"></label></div>
      <label class="check"><input type="checkbox" name="marketing_consent" value="1" ${customer.marketing_consent ? raw('checked') : ''}> <span>Aceita comunicações de marketing</span></label>
      <button class="btn btn-ghost" type="submit">Salvar alterações</button></form>`
      : html`<dl class="dl"><dt>E-mail</dt><dd>${customer.email || '—'}</dd><dt>Telefone</dt><dd>${customer.phone || '—'}</dd>
        <dt>Aniversário</dt><dd>${customer.birth_day ? `${String(customer.birth_day).padStart(2, '0')}/${String(customer.birth_month).padStart(2, '0')}` : '—'}</dd>
        <dt>Avisos</dt><dd>${customer.marketing_consent ? 'Aceitou receber' : 'Não aceitou'}</dd></dl>`}
    <p class="small muted">Cliente desde ${fmtDate(customer.created_at)}.</p>
  </section>

  <section class="card">
    <h2>Cartão digital</h2>
    ${active ? html`
      <div class="row-between"><div><code>${active.serial}</code> ${statusBadge(active.status)}</div><div class="balance"><span>Saldo</span><strong>${fmtInt(active.points_balance)}</strong></div></div>
      <p class="small muted">${fmtInt(active.lifetime_points)} ${U(res).many} acumulados · ${fmtInt(active.redeemed_points)} resgatados</p>
      <div class="share-card"><div class="qr-sm">${raw(cardLinkQr)}</div>
        <p class="small">Peça ao cliente para ler este QR com a câmera do celular e abrir o cartão, onde estão os botões de Apple Wallet e Google Wallet.
        <a href="${cardUrl}" target="_blank" rel="noopener">Abrir página do cartão ↗</a></p></div>
      ${active.status === 'active' ? html`
        ${can(req, 'transactions.earn') ? html`<form method="post" action="/app/cartoes/${active.id}/compra" class="form-inline">${csrfField(res)}${idemField(idem)}
          <label class="grow">Valor da compra (R$)<input name="amount" inputmode="decimal" required placeholder="0,00"></label><button class="btn btn-primary" type="submit">Registrar compra</button></form>` : ''}
        ${can(req, 'transactions.redeem') && ctx.available.length ? html`<form method="post" action="/app/cartoes/${active.id}/resgate" class="form-inline">${csrfField(res)}${idemField(idem + '-r')}
          <label class="grow">Recompensa<select name="reward_id">${ctx.available.map((r) => html`<option value="${r.id}">${r.name} — ${fmtInt(r.points_cost)} ${U(res).short}</option>`)}</select></label>
          <button class="btn btn-ghost" type="submit" data-confirm="Confirmar o resgate e descontar os ${U(res).many}?">Resgatar</button></form>` : ''}` : ''}
      ${can(req, 'transactions.adjust') && active.status === 'active' ? html`<details class="sub"><summary>Ajuste manual de ${U(res).many}</summary>
        <form method="post" action="/app/cartoes/${active.id}/ajuste" class="form">${csrfField(res)}${idemField(idem + '-a')}
          <div class="grid-2 tight"><label>${U(res).title} (use negativo para debitar)<input name="points" type="number" step="1" required></label>
          <label>Motivo<input name="note" required maxlength="200" placeholder="Ex.: correção de compra"></label></div>
          <button class="btn btn-ghost btn-sm" type="submit">Aplicar ajuste</button></form></details>` : ''}
      ${can(req, 'cards.manage') ? html`<div class="actions-row">
        ${active.status === 'active' ? html`<form method="post" action="/app/cartoes/${active.id}/status">${csrfField(res)}<input type="hidden" name="status" value="suspended"><button class="btn btn-ghost btn-sm" type="submit">Suspender</button></form>`
          : html`<form method="post" action="/app/cartoes/${active.id}/status">${csrfField(res)}<input type="hidden" name="status" value="active"><button class="btn btn-ghost btn-sm" type="submit">Reativar</button></form>`}
        <form method="post" action="/app/cartoes/${active.id}/status">${csrfField(res)}<input type="hidden" name="status" value="canceled">
          <button class="btn btn-danger btn-sm" type="submit" data-confirm="Cancelar o cartão definitivamente? O passe será invalidado nas carteiras.">Cancelar cartão</button></form>
      </div>` : ''}`
    : html`<p class="muted">O cliente não possui cartão ativo.</p>
      ${can(req, 'cards.manage') ? html`<form method="post" action="/app/clientes/${customer.id}/cartao">${csrfField(res)}<button class="btn btn-primary" type="submit">Emitir novo cartão</button></form>` : ''}`}
    ${cards.filter((c) => c.status === 'canceled').length ? html`<p class="small muted">Cartões cancelados: ${cards.filter((c) => c.status === 'canceled').map((c) => c.serial).join(', ')}</p>` : ''}
  </section>
</div>
<section class="card">
  <h2>Histórico de ${U(res).many}</h2>
  ${history.length ? html`<div class="table-wrap"><table class="table table-cards">
    <thead><tr><th scope="col">Data</th><th scope="col">Tipo</th><th scope="col">Detalhe</th><th scope="col">Operador</th><th scope="col" class="num">${U(res).title}</th></tr></thead>
    <tbody>${history.map((t) => html`<tr><td class="small" data-label="Data">${fmtDate(t.created_at)}</td><td class="tc-title">${TX_LABELS[t.type]}</td>
      <td class="small" data-label="Detalhe">${t.reward_name || t.note || ''}${t.amount_cents ? ` · ${fmtMoney(t.amount_cents)}` : ''}</td><td class="small" data-label="Operador">${t.user_name || 'Sistema'}</td><td class="num tc-end">${pts(t.points)}</td></tr>`)}</tbody></table></div>`
    : emptyState('Sem movimentações', 'As compras, resgates e ajustes deste cliente aparecerão aqui.')}
</section>`, { active: '/app/clientes' });
}

// ---------------- Programa ----------------
/** Aviso quando o cliente passa perto da loja (localização gravada no cartão da carteira digital). */
function nearStore(res, p) {
  const has = p.store_lat != null && p.store_lng != null;
  const coords = has ? `${p.store_lat}, ${p.store_lng}` : '';
  return html`<section class="card near" id="perto-da-loja" aria-labelledby="near-title">
  <div class="near-head">
    <span class="near-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="9.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></span>
    <div><h2 id="near-title">Aviso perto da loja</h2>
      <p class="small muted">Quando o cliente com o cartão na carteira passar perto, o celular dele mostra um aviso.</p></div>
    <span class="near-status ${has ? 'is-on' : ''}">${has ? 'Ligado' : 'Desligado'}</span>
  </div>
  <form method="post" action="/app/programa/localizacao" class="form" data-near-form>${csrfField(res)}
    <label>Localização da loja
      <span class="near-loc"><input name="location" value="${coords}" placeholder="-23.5505, -46.6333 ou link do Google Maps" data-near-input autocomplete="off">
      <button class="btn btn-ghost btn-sm" type="button" data-near-gps>Usar minha localização</button></span>
    </label>
    <p class="small muted near-tip" data-near-tip>Dica: clique em <b>Usar minha localização</b> estando dentro da loja.</p>
    ${has ? html`<a class="small near-map" href="https://www.google.com/maps?q=${p.store_lat},${p.store_lng}" target="_blank" rel="noopener">Ver no mapa ↗</a>` : ''}
    <label>Mensagem no iPhone <span class="muted">(até 80 caracteres)</span>
      <input name="message" maxlength="80" value="${p.store_msg || ''}" placeholder="Você está perto! Passe aqui e aproveite seu cartão."></label>
    <div class="row-actions">
      <button class="btn btn-primary btn-sm" type="submit">Salvar localização</button>
      ${has ? html`<button class="btn btn-ghost btn-sm" type="submit" name="remove" value="1" formnovalidate>Desligar aviso</button>` : ''}
    </div>
  </form>
  <details class="near-help"><summary>Como funciona</summary>
    <ul class="small muted">
      <li><b>iPhone (Apple Wallet):</b> o cartão aparece na tela bloqueada com a sua mensagem quando o cliente chega perto. O iPhone decide a distância e quando mostrar.</li>
      <li><b>Android (Google Wallet):</b> o Google avisa quando o cliente entra na área da loja e fica ali alguns instantes. O texto do aviso é do Google.</li>
      <li>O cliente pode fechar o aviso a qualquer momento, e precisa estar com a localização do celular ligada.</li>
      <li>A localização do cliente nunca sai do celular dele: nem você nem o ClubPay ficam sabendo onde ele está.</li>
    </ul>
  </details>
</section>`;
}

/** Combinações prontas: fundo, texto e rótulos, todas com contraste confortável para leitura. */
const PALETTES = [
  ['Café', '#5c2d0e', '#ffffff', '#fddbc4'], ['Preto', '#17171a', '#ffffff', '#f5b27a'], ['Grafite', '#374151', '#ffffff', '#d1d5db'],
  ['Azul', '#1e3a8a', '#ffffff', '#bfdbfe'], ['Verde', '#14532d', '#ffffff', '#bbf7d0'], ['Vinho', '#7f1d1d', '#ffffff', '#fecaca'],
  ['Roxo', '#4c1d95', '#ffffff', '#ddd6fe'], ['Rosa', '#9d174d', '#ffffff', '#fbcfe8'], ['Creme', '#f5ebe0', '#3b1d0a', '#8a4b1f'],
];
const PROG_ICONS = {
  look: 'M12 3a9 9 0 100 18c1.4 0 2-.9 2-1.8 0-1.4-1.2-1.7-1.2-2.8 0-.8.6-1.4 1.5-1.4H17a4 4 0 004-4c0-4.4-4-8-9-8zM7.5 11.5h0M10 7.5h0M14.5 7.5h0',
  earn: 'M4 17l6-6 4 4 6-7M14 8h6v6',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  text: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3',
  photo: 'M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 100-8 4 4 0 000 8z',
};
const progHead = (iconD, title, text, id = '') => html`<div class="ps-head"><span class="near-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${iconD}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
  <div><h2${id ? raw(` id="${id}"`) : ''}>${title}</h2><p class="small muted">${text}</p></div></div>`;

function program(req, res, { program: p, logoUrl, nextReward }) {
  const v = (n) => (p[n] ?? '');
  const u = U(res);
  const stamps = p.loyalty_mode === 'stamps';
  const unit = html`<span data-unit>${u.many}</span>`;
  const cost = nextReward ? nextReward.points_cost : 0;
  // A recompensa só vale na unidade atual; na outra, a prévia usa números de exemplo.
  const goalStamps = stamps && cost > 0 && cost <= 20 ? cost : 10;
  const goalPoints = !stamps && cost > 0 ? cost : 150;
  const modes = {
    stamps: { goal: goalStamps, have: Math.floor(goalStamps * 0.4) },
    points: { goal: goalPoints, have: Math.floor(goalPoints * 0.8) },
  };
  const color = (name, label, key) => html`<label class="color-field"><span>${label}</span>
          <span class="color-box"><input type="color" name="${name}" value="${v(name)}" data-preview="${key}"><code data-hex>${String(v(name)).toUpperCase()}</code></span></label>`;
  return appPage(req, res, 'Programa de fidelidade', html`
<nav class="jump" aria-label="Partes desta página"><a href="#visual">Visual</a><a href="#pontuacao">Pontuação</a><a href="#limites">Limites</a><a href="#regras">Regras</a><a href="#foto">Foto</a><a href="#perto-da-loja">Aviso perto da loja</a></nav>
<div class="program-grid">
  <div class="program-main">
    <form method="post" action="/app/programa" class="form program-form" data-preview-form>${csrfField(res)}
      <section class="card ps" id="visual">
        ${progHead(PROG_ICONS.look, 'Visual do cartão', 'O nome e as cores que o cliente vê na carteira do celular.')}
        <label>Nome do programa<input name="name" required maxlength="60" value="${v('name')}" data-preview="name"></label>
        <div class="ps-field"><p class="ps-label" id="paletas">Combinações prontas</p>
          <div class="palettes" role="group" aria-labelledby="paletas">${PALETTES.map(([n, bg, fg, lb]) => html`<button type="button" class="palette" data-palette="${bg},${fg},${lb}" aria-pressed="false" style="--a:${bg};--b:${fg};--c:${lb}"><i aria-hidden="true"></i><span>${n}</span></button>`)}</div></div>
        <div class="color-row">${color('bg_color', 'Fundo', 'bg')}${color('fg_color', 'Texto', 'fg')}${color('label_color', 'Rótulos', 'label')}</div>
        <p class="ps-warn small" data-contrast role="status" hidden>As cores estão muito parecidas e o cartão pode ficar difícil de ler. Escolha um texto mais claro ou mais escuro que o fundo.</p>
      </section>

      <section class="card ps" id="pontuacao">
        ${progHead(PROG_ICONS.earn, 'Como o cliente ganha', 'Escolha entre pontos pelo valor gasto ou selos por visita.')}
        <fieldset class="mode-pick" data-mode-pick>
          <legend class="sr-only">Como o cliente acumula</legend>
          <label class="mode-opt"><input type="radio" name="loyalty_mode" value="points" ${stamps ? '' : raw('checked')}>
            <span><b>Pontos</b><small>Quem gasta mais ganha mais. Bom para valores variados.</small></span></label>
          <label class="mode-opt"><input type="radio" name="loyalty_mode" value="stamps" ${stamps ? raw('checked') : ''}>
            <span><b>Selos</b><small>Cada compra vale selos, como na cartela de papel.</small></span></label>
        </fieldset>
        <p class="ps-note small" data-mode-note hidden>Só dá para trocar entre pontos e selos quando nenhum cartão tem saldo. O custo das suas recompensas passa a contar na nova unidade.</p>
        <div class="ps-grid is-3">
          <label data-mode-only="points">Pontos a cada R$ 1,00<input name="points_per_real" inputmode="decimal" value="${String(v('points_per_real')).replace('.', ',')}" data-calc></label>
          <label data-mode-only="stamps">Selos por compra<input name="stamps_per_purchase" type="number" inputmode="numeric" min="1" max="10" value="${v('stamps_per_purchase') || 1}" data-calc></label>
          <label>Compra mínima<span class="affix"><i>R$</i><input name="min_purchase" inputmode="decimal" value="${p.min_purchase_cents ? (p.min_purchase_cents / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00" data-calc></span><small>Vazio = qualquer valor.</small></label>
          <label>Bônus de boas-vindas<span class="affix is-end"><input name="welcome_points" type="number" inputmode="numeric" min="0" value="${v('welcome_points')}"><i>${unit}</i></span><small>O cliente ganha ao se cadastrar.</small></label>
        </div>
        <p class="ps-example" data-example hidden></p>
      </section>

      <section class="card ps" id="limites">
        ${progHead(PROG_ICONS.shield, 'Limites de segurança', 'Evitam erro de digitação no caixa e uso indevido do cartão.')}
        <div class="ps-grid">
          <label>Máximo por compra<span class="affix is-end"><input name="max_points_per_purchase" type="number" inputmode="numeric" min="1" required value="${v('max_points_per_purchase')}" data-calc><i>${unit}</i></span></label>
          <label>Máximo por cartão em 24 horas<span class="affix is-end"><input name="max_purchases_per_day" type="number" inputmode="numeric" min="1" required value="${v('max_purchases_per_day')}"><i>compras</i></span></label>
        </div>
      </section>

      <section class="card ps" id="regras">
        ${progHead(PROG_ICONS.text, 'Regras para o cliente', 'Validade, condições e o que mais ele precisa saber.')}
        <label><span class="sr-only">Regras exibidas ao cliente</span><textarea name="terms" rows="4" maxlength="2000" data-count>${v('terms')}</textarea></label>
        <p class="small muted ps-count" data-count-out></p>
      </section>

      <div class="save-bar" data-save-bar>
        <p class="small"><span data-save-text>As alterações também atualizam os cartões já emitidos.</span></p>
        <button class="btn btn-ghost" type="reset" data-save-reset hidden>Descartar</button>
        <button class="btn btn-primary" type="submit">Salvar programa</button>
      </div>
    </form>

    <section class="card photo ps" id="foto" aria-labelledby="photo-title">
      ${progHead(PROG_ICONS.photo, 'Foto do comércio', 'Sua logo ou fachada. Aparece no cartão, na página de cadastro e no menu do painel.', 'photo-title')}
      <form method="post" action="/app/programa/logo" class="photo-form" data-logo-form>${csrfField(res)}
        <input type="hidden" name="logo_base64" data-logo-data>
        <div class="photo-row">
          <span class="photo-prev" data-logo-prev>${logoUrl ? html`<img src="${logoUrl}" alt="Foto atual do comércio">` : html`<span>${req.user.company.name.slice(0, 1).toUpperCase()}</span>`}</span>
          <div class="photo-actions">
            <label class="btn btn-ghost btn-sm photo-pick">${logoUrl ? 'Trocar foto' : 'Escolher foto'}<input type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif" data-logo-input></label>
            <button class="btn btn-primary btn-sm" type="submit" data-logo-save disabled>Salvar foto</button>
            <p class="small muted photo-tip" data-logo-tip>JPG, PNG ou WebP, do computador ou do celular. Recortamos em quadrado.</p>
          </div>
        </div>
      </form>
    </section>
    ${nearStore(res, p)}
  </div>

  <aside class="program-side" id="previa" aria-labelledby="previa-title">
    <div class="preview-panel">
      <div class="preview-head"><h2 id="previa-title">Prévia do cartão</h2><span class="near-status is-on">Ao vivo</span></div>
      <div data-preview-card>${programCard({ programName: p.name, companyName: req.user.company.name, logoUrl, mode: stamps ? 'stamps' : 'points', modes, rewardName: nextReward && nextReward.name, bg: p.bg_color, fg: p.fg_color, label: p.label_color })}</div>
      <p class="small muted">Exemplo com dados fictícios. A Apple Wallet e a Google Wallet aplicam o próprio layout.</p>
      ${nextReward ? '' : html`<p class="ps-note small">Você ainda não tem recompensas ativas. <a href="/app/recompensas">Criar a primeira</a></p>`}
    </div>
  </aside>
</div>`, { active: '/app/programa' });
}

function rewards(req, res, { rows, edit = null }) {
  const r = edit || { active: 1 };
  return appPage(req, res, 'Recompensas', html`
${edit ? '' : html`<nav class="jump" aria-label="Partes desta página"><a href="#recompensa-form">+ Nova recompensa</a></nav>`}
<div class="grid-2${edit ? ' is-editing' : ''}">
  <section class="card">
    <h2>Recompensas cadastradas</h2>
    ${rows.length ? html`<div class="table-wrap"><table class="table table-cards">
      <thead><tr><th scope="col">Recompensa</th><th scope="col" class="num">${U(res).title}</th><th scope="col" class="num">Estoque</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
      <tbody>${rows.map((x) => html`<tr><td class="tc-title"><strong>${x.name}</strong><br><span class="small muted">${x.description}</span></td>
        <td class="num" data-label="${U(res).title}">${fmtInt(x.points_cost)}</td><td class="num" data-label="Estoque">${x.stock == null ? '∞' : fmtInt(x.stock)}</td>
        <td class="tc-end">${x.active ? html`<span class="badge badge-ok">Ativa</span>` : html`<span class="badge badge-muted">Inativa</span>`}</td>
        <td class="tc-act"><a class="btn btn-ghost btn-sm" href="/app/recompensas?editar=${x.id}">Editar</a></td></tr>`)}</tbody></table></div>`
      : emptyState('Nenhuma recompensa', 'Crie a primeira recompensa no formulário desta página.')}
  </section>
  <section class="card" id="recompensa-form">
    <h2>${edit ? 'Editar recompensa' : 'Nova recompensa'}</h2>
    <form method="post" action="/app/recompensas${edit ? `/${edit.id}` : ''}" class="form">${csrfField(res)}
      <label>Nome<input name="name" required maxlength="60" value="${r.name || ''}" placeholder="Ex.: Café especial"></label>
      <label>Descrição<input name="description" maxlength="300" value="${r.description || ''}"></label>
      <div class="grid-2 tight"><label>Custo em ${U(res).many}<input name="points_cost" type="number" inputmode="numeric" min="1" required value="${r.points_cost || ''}"></label>
      <label>Estoque (vazio = ilimitado)<input name="stock" type="number" inputmode="numeric" min="0" value="${r.stock ?? ''}"></label></div>
      <label class="check"><input type="checkbox" name="active" value="1" ${r.active ? raw('checked') : ''}> <span>Disponível para resgate</span></label>
      <div class="actions-row"><button class="btn btn-primary" type="submit">${edit ? 'Salvar' : 'Criar recompensa'}</button>
        ${edit ? html`<a class="btn btn-ghost" href="/app/recompensas">Cancelar</a>` : ''}</div>
    </form>
  </section>
</div>`, { active: '/app/recompensas' });
}

// ---------------- Campanhas ----------------
function campaigns(req, res, { rows, wallets, optedIn, pushCards }) {
  const name = req.user.company.name, logoUrl = res.locals.logoUrl;
  const people = (n) => `${fmtInt(n)} ${n === 1 ? 'cliente' : 'clientes'}`;
  return appPage(req, res, 'Campanhas e notificações', html`
<div class="grid-2">
  <section class="card">
    <h2>Nova campanha</h2>
    <p class="small muted">Escreva a mensagem do seu jeito. Ela vai para quem tem cartão ativo e autorizou receber.</p>
    <form method="post" action="/app/campanhas" class="form" data-campaign>${csrfField(res)}
      <label>Título<input name="title" required minlength="3" maxlength="60" placeholder="Ex.: Semana em dobro"></label>
      <label>Mensagem<textarea name="message" required minlength="5" maxlength="240" rows="3" placeholder="Ex.: Até domingo, todas as compras valem em dobro."></textarea></label>
      <div class="notif-prev" aria-label="Prévia da notificação">
        <p class="small muted">Prévia no celular do cliente</p>
        <div class="notif"><span class="notif-logo">${logoUrl ? html`<img src="${logoUrl}" alt="">` : html`<b aria-hidden="true">${name.slice(0, 1).toUpperCase()}</b>`}</span>
          <div><strong><span data-notif-title data-empty="Semana em dobro">Semana em dobro</span> · ${name}</strong><p data-notif-body data-empty="Até domingo, todas as compras valem em dobro.">Até domingo, todas as compras valem em dobro.</p></div></div>
      </div>
      <label>Público<select name="audience"><option value="all">Todos que autorizaram</option><option value="reward_ready">Quem já pode resgatar uma recompensa</option></select></label>
      <button class="btn btn-primary" type="submit" data-confirm="Enviar esta campanha agora?">Enviar campanha</button>
    </form>
  </section>
  <div class="stack">
  <section class="card reach">
    <h2>Quem recebe</h2>
    <dl><div><dt>Autorizaram receber</dt><dd>${people(optedIn)}</dd></div>
      <div><dt>Recebem com o seu texto na tela</dt><dd>${people(pushCards)}</dd></div></dl>
    <p class="small muted">Para receber o seu texto na tela, o cliente abre o cartão dele e toca em <b>Ativar mensagens</b>.${wallets.google.configured ? ' Quem não ativou, mas tem o cartão na Google Wallet, recebe um aviso com texto do Google e lê a sua mensagem ao abrir o cartão.' : ''}${wallets.apple.configured ? ' Na Apple Wallet, a mensagem aparece no cartão e na tela bloqueada.' : ''} A mensagem também fica na página do cartão.</p>
  </section>
  <section class="card">
    <h2>Histórico</h2>
    ${rows.length ? html`<ul class="activity">${rows.map((c) => html`<li><span class="act-main"><strong>${c.title}</strong><small>${c.message}</small>
      <small>${fmtDate(c.created_at)} · ${fmtInt(c.cards_targeted)} cartões · ${fmtInt(c.push_sent)} com o seu texto na tela${wallets.google.configured ? ` · ${fmtInt(c.google_messages)} na Google Wallet` : ''}${wallets.apple.configured ? ` · ${fmtInt(c.apple_pushes)} na Apple Wallet` : ''}</small></span></li>`)}</ul>`
      : emptyState('Nenhuma campanha enviada', 'Suas campanhas aparecerão aqui.')}
  </section>
  </div>
</div>`, { active: '/app/campanhas' });
}

// ---------------- Relatórios ----------------
function reports(req, res, { totals, topCustomers, topRewards }) {
  const exp = can(req, 'reports.export');
  return appPage(req, res, 'Relatórios', html`
<div class="grid-2">
  <section class="card"><h2>Clientes com mais ${U(res).many}</h2>
    ${topCustomers.length ? html`<table class="table compact"><thead><tr><th scope="col">Cliente</th><th scope="col" class="num">Acumulados</th><th scope="col" class="num">Saldo</th></tr></thead>
    <tbody>${topCustomers.map((c) => html`<tr><td><a href="/app/clientes/${c.id}">${c.name}</a></td><td class="num">${fmtInt(c.lifetime_points)}</td><td class="num">${fmtInt(c.points_balance)}</td></tr>`)}</tbody></table>`
    : emptyState('Sem dados', `Ainda não há ${U(res).many} acumulados.`)}
  </section>
  <section class="card"><h2>Recompensas mais resgatadas</h2>
    ${topRewards.length ? html`<table class="table compact"><thead><tr><th scope="col">Recompensa</th><th scope="col" class="num">Resgates</th><th scope="col" class="num">${U(res).title}</th></tr></thead>
    <tbody>${topRewards.map((r) => html`<tr><td>${r.name}</td><td class="num">${fmtInt(r.n)}</td><td class="num">${fmtInt(r.points)}</td></tr>`)}</tbody></table>`
    : emptyState('Sem resgates', 'Os resgates aparecerão aqui.')}
  </section>
</div>
<section class="card">
  <h2>Exportar dados (CSV)</h2>
  ${exp ? html`<form method="get" action="/app/relatorios/exportar" class="form-inline wrap">
    <label>Relatório<select name="tipo"><option value="transacoes">Transações de ${U(res).many}</option><option value="clientes">Clientes e cartões</option><option value="resgates">Códigos de resgate</option></select></label>
    <label>De<input type="date" name="de"></label><label>Até<input type="date" name="ate"></label>
    <button class="btn btn-primary" type="submit">Baixar CSV</button></form>
    <p class="small muted">Arquivos em UTF-8 com separador “;”, compatíveis com Excel e Google Planilhas. Toda exportação é registrada na auditoria.
      Total atual: ${fmtInt(totals.customers)} clientes, ${fmtInt(totals.pointsIssued)} ${U(res).many} emitidos.</p>`
    : html`<p class="muted">Você não tem permissão para exportar dados.</p>`}
</section>`, { active: '/app/relatorios' });
}

// ---------------- Equipe ----------------
function team(req, res, { users }) {
  const permBoxes = (selected, disabled = false) => html`<fieldset class="perms"><legend>Permissões</legend>
    ${sec.ALL_PERMISSIONS.map((p) => html`<label class="check"><input type="checkbox" name="permissions" value="${p}" ${selected.includes(p) ? raw('checked') : ''} ${disabled ? raw('disabled') : ''}> <span>${sec.PERMISSIONS[p]}</span></label>`)}</fieldset>`;
  return appPage(req, res, 'Equipe e permissões', html`
<section class="card">
  <h2>Membros</h2>
  <div class="member-list">${users.map((u) => {
    const perms = sec.effectivePermissions(u.role, u.permissions);
    const self = u.id === req.user.id;
    return html`<details class="member"><summary><span class="avatar" aria-hidden="true">${u.name.slice(0, 1).toUpperCase()}</span>
      <span class="grow"><strong>${u.name}</strong><small>${u.email}</small></span>
      <span class="badge badge-info">${sec.ROLE_LABELS[u.role]}</span>${u.active ? '' : html`<span class="badge badge-bad">Desativado</span>`}</summary>
      ${u.role === 'owner' ? html`<p class="small muted">O proprietário tem todas as permissões.</p>` : html`
      <form method="post" action="/app/equipe/${u.id}" class="form">${csrfField(res)}
        <label>Função<select name="role"><option value="admin" ${u.role === 'admin' ? raw('selected') : ''}>Administrador</option><option value="staff" ${u.role === 'staff' ? raw('selected') : ''}>Funcionário</option></select></label>
        ${permBoxes(perms)}
        <label class="check"><input type="checkbox" name="active" value="1" ${u.active ? raw('checked') : ''} ${self ? raw('disabled') : ''}> <span>Acesso ativo</span></label>
        <button class="btn btn-ghost btn-sm" type="submit">Salvar</button></form>`}
    </details>`;
  })}</div>
</section>
<section class="card narrow">
  <h2>Adicionar membro</h2>
  <form method="post" action="/app/equipe" class="form">${csrfField(res)}
    <div class="grid-2 tight"><label>Nome<input name="name" required maxlength="80"></label><label>E-mail<input name="email" type="email" required></label></div>
    <label>Senha inicial<input name="password" type="password" required minlength="10" autocomplete="new-password"><small class="muted">Compartilhe por um canal seguro. Mínimo 10 caracteres com letras e números.</small></label>
    <label>Função<select name="role" data-role-select><option value="staff">Funcionário</option><option value="admin">Administrador</option></select></label>
    ${permBoxes(sec.ROLE_DEFAULTS.staff)}
    <button class="btn btn-primary" type="submit">Adicionar</button>
  </form>
</section>`, { active: '/app/equipe' });
}

// ---------------- Auditoria ----------------
function auditLog(req, res, { rows }) {
  return appPage(req, res, 'Auditoria', html`<section class="card">
  <p class="small muted">Últimos 300 eventos da sua empresa. Datas no horário de Brasília.</p>
  <div class="table-wrap"><table class="table compact table-cards">
    <thead><tr><th scope="col">Data</th><th scope="col">Usuário</th><th scope="col">Ação</th><th scope="col">Alvo</th><th scope="col">Detalhes</th><th scope="col">IP</th></tr></thead>
    <tbody>${rows.map((a) => html`<tr><td class="small" data-label="Data">${fmtDate(a.created_at)}</td><td class="small" data-label="Usuário">${a.user_name || '—'}</td><td class="tc-title"><code>${a.action}</code></td>
      <td class="small" data-label="Alvo">${a.entity ? `${a.entity} #${a.entity_id}` : ''}</td><td class="small mono" data-label="Detalhes">${a.details || ''}</td><td class="small" data-label="IP">${a.ip || ''}</td></tr>`)}</tbody>
  </table></div></section>`, { active: '/app/auditoria' });
}

// ---------------- Integrações ----------------
function integrations(req, res, { wallets, appleNotice }) {
  // Com o aviso ligado no adm, a loja vê o prazo em vez dos passos técnicos (que são da equipe ClubPay).
  const waiting = appleNotice.on && !wallets.apple.configured;
  const block = (name, st, steps) => html`<section class="card">
    <div class="row-between"><h2>${name}</h2>${st.configured ? html`<span class="badge badge-ok">Configurada</span>` : html`<span class="badge badge-warn">Não configurada</span>`}</div>
    ${st.configured ? html`<p>Os clientes já podem adicionar cartões a ${name}. As atualizações de saldo são enviadas automaticamente.</p>`
      : html`<p>Esta integração depende de credenciais e aprovação externas. Enquanto não for configurada, o botão aparece desativado para os clientes — nada é simulado.</p>
      <p class="small"><strong>Configurações ausentes no servidor:</strong> ${st.missing.map((m) => html`<code>${m}</code> `)}</p>
      <ol class="small">${steps.map((s) => html`<li>${s}</li>`)}</ol>`}
  </section>`;
  return appPage(req, res, 'Carteiras digitais', html`
${waiting && wallets.google.configured ? html`<p class="muted">Onde os seus clientes guardam o cartão fidelidade no celular.</p>` : html`<p class="muted">As credenciais das carteiras são configuradas pelo responsável técnico da plataforma ClubPay (variáveis de ambiente). O guia completo está em <code>docs/WALLETS.md</code>.</p>`}
<div class="grid-2">
  ${waiting ? html`<section class="card">
    <div class="row-between"><h2>Apple Wallet</h2><span class="badge badge-warn">Em breve</span></div>
    <p><strong>${appleNoticeText(appleNotice.days)}.</strong></p>
    <p class="small muted">Enquanto isso, quem usa iPhone já pode se cadastrar e usar o cartão pelo link, no navegador.</p>
  </section>` : block('Apple Wallet', wallets.apple, [
    'Conta no Apple Developer Program (US$ 99/ano).',
    'Criar um Pass Type ID (ex.: pass.com.suaempresa.clubpay) e gerar o certificado do Pass Type ID.',
    'Exportar o certificado com a chave privada em .p12 e baixar o certificado intermediário Apple WWDR (G4).',
    'Definir APPLE_PASS_TYPE_ID, APPLE_TEAM_ID, APPLE_PASS_CERT_P12_PATH, APPLE_PASS_CERT_PASSWORD e APPLE_WWDR_CERT_PATH.',
    'Publicar o ClubPay em HTTPS (BASE_URL) para o web service de atualização dos passes.',
  ])}
  ${block('Google Wallet', wallets.google, [
    'Criar conta de emissor no Google Pay & Wallet Console e obter o Issuer ID.',
    'No Google Cloud, ativar a Google Wallet API e criar uma conta de serviço com chave JSON.',
    'No Wallet Console, conceder à conta de serviço acesso ao emissor.',
    'Definir GOOGLE_WALLET_ISSUER_ID e GOOGLE_SERVICE_ACCOUNT_JSON_PATH.',
    'Solicitar acesso de publicação (produção) ao Google; até lá, só contas de teste veem os cartões.',
  ])}
</div>`, { active: '/app/integracoes' });
}

// ---------------- Assinatura ----------------
function billingPage(req, res, { status, history, configured, cycle }) {
  const { pricingTable, money } = require('./pricing');
  const billing = require('../services/billing');
  const canPay = can(req, 'billing.manage');
  const until = status.until.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const dias = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
  const head = {
    trial: html`<span class="badge badge-ok">Teste grátis</span><h2>Você está no período de teste</h2>
      <p>Faltam <strong>${dias(status.daysLeft)}</strong> (até ${until}). Durante o teste, tudo fica liberado como no Premium. Escolha um plano para continuar depois disso.</p>`,
    active: html`<span class="badge badge-ok">Ativo</span><h2>Plano ${status.plan ? status.plan.name : ''} · ${status.cycle}</h2>
      <p>Pago até <strong>${until}</strong> (${dias(status.daysLeft)}). Pagar de novo antes do vencimento soma o novo período ao que ainda resta.</p>`,
    expired: html`<span class="badge badge-warn">Vencido</span><h2>${status.plan ? `O plano ${status.plan.name} venceu` : 'O período de teste terminou'}</h2>
      <p>Os cartões dos seus clientes continuam funcionando, mas o painel fica bloqueado até a renovação.</p>`,
  }[status.state];
  const cta = (p) => {
    if (!canPay) return html`<p class="small muted">Só o proprietário pode contratar planos.</p>`;
    const label = status.plan && status.plan.id === p.id && status.state !== 'trial' ? 'Renovar' : `Assinar ${p.name}`;
    return html`<form method="post" action="/app/assinatura/pagar">${csrfField(res)}
      <input type="hidden" name="plan" value="${p.id}"><input type="hidden" name="cycle" value="${cycle}" data-cycle-input>
      <button class="btn ${p.featured ? 'btn-primary' : 'btn-ghost'} btn-block" type="submit"${configured ? '' : ' disabled'}>${label}</button></form>`;
  };
  return appPage(req, res, 'Assinatura', html`
<section class="card billing-status billing-${status.state}">${head}</section>
${configured ? '' : html`<p class="card notice small"><strong>Pagamento ainda não configurado.</strong> O responsável técnico precisa definir <code>INFINITEPAY_HANDLE</code> (a InfiniteTag da conta InfinitePay) no servidor. Até lá os botões ficam desativados.</p>`}
${pricingTable({ cycle, cta, current: status.state === 'active' && status.plan ? status.plan.id : '' })}
${history.length ? html`<section class="card"><h2>Pagamentos</h2>
  <div class="table-wrap"><table class="table compact table-cards"><thead><tr><th scope="col">Data</th><th scope="col">Plano</th><th scope="col">Valor</th><th scope="col">Forma</th></tr></thead>
  <tbody>${history.map((o) => html`<tr><td data-label="Data">${fmtDate(o.paid_at)}</td><td class="tc-title">${billing.PLANS[o.plan] ? billing.PLANS[o.plan].name : o.plan} · ${o.cycle}</td>
    <td class="tc-end">${money(o.amount_cents)}</td><td data-label="Forma">${o.capture_method === 'pix' ? 'Pix' : o.capture_method === 'credit_card' ? 'Cartão de crédito' : '—'}</td></tr>`)}</tbody></table></div>
</section>` : ''}`, { active: '/app/assinatura' });
}

// ---------------- Minha conta ----------------
function account(req, res, { canRenameCompany }) {
  const u = req.user;
  return appPage(req, res, 'Minha conta', html`
<div class="grid-2">
  <section class="card">
    <h2>Seus dados</h2>
    <form method="post" action="/app/conta/perfil" class="form">${csrfField(res)}
      <label>Seu nome<input name="name" required minlength="2" maxlength="80" value="${u.name}" autocomplete="name"></label>
      ${canRenameCompany
        ? html`<label>Nome da empresa<input name="company_name" required minlength="2" maxlength="80" value="${u.company.name}" autocomplete="organization">
          <small class="muted">Aparece no painel e no suporte. O nome que aparece no cartão do cliente fica em <a href="/app/programa">Programa</a>.</small></label>`
        : html`<p class="small muted">Empresa: <strong>${u.company.name}</strong>. Só o proprietário ou um administrador pode trocar o nome da empresa.</p>`}
      <label>E-mail de acesso<input value="${u.email}" disabled></label>
      <button class="btn btn-primary" type="submit">Salvar</button>
    </form>
    ${canRenameCompany && !req.session.readOnly ? html`<form method="post" action="/app/conta/whatsapp" class="form">${csrfField(res)}
      <label>WhatsApp<input name="whatsapp" type="tel" inputmode="tel" required maxlength="20" autocomplete="tel" placeholder="(11) 91234-5678" value="${whatsapp.format(u.company.whatsapp)}">
        <small class="muted">Para a equipe ClubPay falar com você sobre a sua conta. Seus clientes não veem.</small></label>
      <button class="btn btn-primary" type="submit">Salvar WhatsApp</button>
    </form>` : ''}
  </section>
  <section class="card">
    <h2>Trocar senha</h2>
    <form method="post" action="/app/conta/senha" class="form">${csrfField(res)}
      <label>Senha atual<input type="password" name="current" required autocomplete="current-password"></label>
      <label>Nova senha<input type="password" name="password" required minlength="10" maxlength="200" autocomplete="new-password">
        <small class="muted">Pelo menos 10 caracteres, com letras e números.</small></label>
      <label>Repita a nova senha<input type="password" name="confirm" required minlength="10" maxlength="200" autocomplete="new-password"></label>
      <button class="btn btn-primary" type="submit">Trocar senha</button>
    </form>
  </section>
</div>`, { active: '/app/conta' });
}

module.exports = { billing: billingPage, dashboard, counter, customers, customerForm, customerDetail, program, rewards, campaigns, reports, team, auditLog, integrations, account };

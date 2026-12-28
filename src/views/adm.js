'use strict';
/** Telas da área da equipe ClubPay (/adm). */
const { html, fmtInt, fmtMoney, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, emptyState } = require('./components');
const { chat, statusTag, deviceBox } = require('./support');
const { PLANS } = require('../services/billing');
const { appleNoticeText } = require('../services/settings');

const whatsapp = require('../services/whatsapp');
const waLink = (d) => html`<a class="wa-link" href="${whatsapp.link(d)}" target="_blank" rel="noopener">WhatsApp ${whatsapp.format(d)}</a>`;
const page = (req, res, title, body, active) => appPage(req, res, title, body, { active, adm: true });
const STATE = {
  trial: ['Teste grátis', 'badge-info'], active: ['Plano ativo', 'badge-ok'],
  expired: ['Vencido', 'badge-warn'], blocked: ['Bloqueada', 'badge-bad'],
};
const stateTag = (s) => html`<span class="badge ${STATE[s][1]}">${STATE[s][0]}</span>`;
const dateOnly = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const STAFF_LABELS = { open: 'Responder', answered: 'Respondido', closed: 'Encerrado' };
const ROLE = { owner: 'Proprietário', admin: 'Administrador', staff: 'Funcionário' };
const ACTIONS = {
  'followup.saved': 'Registrou follow-up', 'followup.messages': 'Mudou as mensagens do follow-up',
  'settings.support_whatsapp': 'Mudou o WhatsApp de suporte',
  'settings.contact': 'Mudou o e-mail público de contato',
  'settings.assistant_on': 'Ligou o assistente de IA', 'settings.assistant_off': 'Desligou o assistente de IA',
  'settings.apple_notice_on': 'Ativou o aviso da Apple Wallet', 'settings.apple_notice_off': 'Desativou o aviso da Apple Wallet',
  'auth.first_access': 'Primeiro acesso', 'auth.password_reset': 'Trocou a senha', 'auth.access_link': 'Pediu link de acesso',
  'auth.2fa_on': 'Ligou as duas etapas', 'auth.2fa_off': 'Desligou as duas etapas', 'auth.2fa_codes': 'Gerou códigos de reserva', 'auth.2fa_backup': 'Usou código de reserva',
  'auth.2fa_failed': 'Código errado', 'auth.2fa_locked': 'Bloqueio por códigos errados', 'auth.2fa_reset': 'Duas etapas desligadas pelo servidor',
  'auth.login': 'Entrou', 'auth.failed': 'Senha errada', 'auth.locked': 'Bloqueio por tentativas', 'auth.logout': 'Saiu',
  'company.plan_granted': 'Deu plano', 'company.plan_removed': 'Tirou plano', 'company.trial_extended': 'Estendeu teste',
  'company.blocked': 'Bloqueou empresa', 'company.unblocked': 'Desbloqueou empresa', 'company.viewed': 'Abriu o painel (visualização)', 'user.password_reset': 'Trocou a senha de um usuário',
  'support.staff_replied': 'Respondeu chamado', 'support.staff_closed': 'Encerrou chamado', 'support.staff_reopened': 'Reabriu chamado',
};
function describe(a) {
  const d = a.details ? JSON.parse(a.details) : {};
  if (a.action === 'company.plan_granted') return `${PLANS[d.plan] ? PLANS[d.plan].name : d.plan} até ${dateOnly(d.until.replace(' ', 'T') + 'Z')}`;
  if (a.action === 'company.trial_extended') return `+${d.days} dias (até ${dateOnly(d.until.replace(' ', 'T') + 'Z')})`;
  if (a.action === 'user.password_reset') return d.email || '';
  if (d.ticket) return `Chamado #${d.ticket}`;
  return '';
}

// ---------------- Entrada ----------------
function login(res, { email = '', error = null, notice = null } = {}) {
  const { authShell } = require('./public');
  return authShell('Área adm ClubPay', 'Acesso exclusivo da equipe ClubPay.', html`
<form method="post" action="/adm/entrar" class="form">${csrfField(res)}
  <label>E-mail<input name="email" type="email" required autocomplete="username" value="${email}"></label>
  <label>Senha<input name="password" type="password" required autocomplete="current-password"></label>
  <button class="btn btn-primary btn-block btn-lg" type="submit">Entrar</button>
  <p class="muted small center"><a href="/adm/acesso">Primeiro acesso ou esqueci a senha</a></p>
</form>`, error ? { type: 'error', message: error } : notice ? { type: 'ok', message: notice } : null);
}

function access(res, { sent = false } = {}) {
  const { authShell } = require('./public');
  return authShell('Primeiro acesso', 'Enviamos um link para você criar ou trocar a sua senha.', sent
    ? html`<p>Se este e-mail faz parte da equipe ClubPay, o link chega em instantes. Ele vale <strong>30 minutos</strong> e funciona uma vez só. Veja também a caixa de spam.</p>
      <p><a class="btn btn-ghost btn-block" href="/adm/entrar">Voltar para a entrada</a></p>`
    : html`<form method="post" action="/adm/acesso" class="form">${csrfField(res)}
  <label>Seu e-mail da equipe<input name="email" type="email" required autocomplete="username"></label>
  <button class="btn btn-primary btn-block btn-lg" type="submit">Enviar link</button>
  <p class="muted small center"><a href="/adm/entrar">Já tenho senha</a></p>
</form>`);
}

function setPassword(res, { token, email, isNew, error = null }) {
  const { authShell } = require('./public');
  return authShell(isNew ? 'Crie a sua senha' : 'Nova senha', email, html`
<form method="post" action="/adm/senha/${token}" class="form">${csrfField(res)}
  ${isNew ? html`<label>Seu nome<input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>` : ''}
  <label>Senha<input name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password">
    <small class="muted">Pelo menos 10 caracteres, com letras e números.</small></label>
  <label>Repita a senha<input name="confirm" type="password" required minlength="10" maxlength="200" autocomplete="new-password"></label>
  <button class="btn btn-primary btn-block btn-lg" type="submit">Salvar senha</button>
</form>`, error && { type: 'error', message: error });
}

// ---------------- Visão geral ----------------
const shortDay = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const longDay = (d) => new Date(`${d}T15:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: 'short' });
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toLocaleString('pt-BR')}%` : '—');
const DEVICE = { celular: 'Celular', computador: 'Computador', tablet: 'Tablet' };

function overview(req, res, { o, a, converted }) {
  const { columns, barList, delta } = require('./charts');
  const range = a.range;
  const tab = (n, label) => html`<a class="seg-btn" href="/adm?periodo=${n}"${range === n ? html` aria-current="true"` : ''}>${label}</a>`;
  const prevLabel = ` vs. ${range} dias antes`;
  const conv = a.cur.visitors ? a.cur.signups / a.cur.visitors : 0;
  const convPrev = a.before.visitors ? a.before.signups / a.before.visitors : 0;
  const kpi = (label, value, extra, href = '') => html`<section class="card kpi">
    <p class="kpi-label">${label}</p>
    <p class="kpi-value">${href ? html`<a href="${href}">${value}</a>` : value}</p>
    <p class="kpi-extra">${extra}</p></section>`;
  const statusRows = [
    { name: 'Plano ativo', value: o.states.active }, { name: 'Teste grátis', value: o.states.trial },
    { name: 'Vencidas', value: o.states.expired }, { name: 'Bloqueadas', value: o.states.blocked },
  ];
  return page(req, res, 'Visão geral', html`
${req.staff.twofactor ? '' : html`<p class="card notice small"><strong>Proteja o seu acesso.</strong> Ligue a verificação em duas etapas: além da senha, o adm pede um código do seu celular. <a href="/adm/seguranca">Ligar agora</a></p>`}
${require('../services/settings').contact() ? '' : html`<p class="card notice small"><strong>Falta o e-mail de contato</strong> na Política de privacidade. <a href="/adm/documentos">Preencher</a></p>`}
<div class="adm-toolbar">
  <nav class="seg" aria-label="Período">${tab(7, '7 dias')}${tab(30, '30 dias')}${tab(90, '90 dias')}</nav>
  <p class="small muted">${longDay(a.from)} a ${longDay(a.to)} · horário de Brasília</p>
</div>

<div class="kpi-grid">
  ${kpi('Visitantes no site', fmtInt(a.cur.visitors), delta(a.cur.visitors, a.before.visitors, { suffix: prevLabel }))}
  ${kpi('Páginas vistas', fmtInt(a.cur.views), delta(a.cur.views, a.before.views, { suffix: prevLabel }))}
  ${kpi('Cadastros de comércios', fmtInt(a.cur.signups), delta(a.cur.signups, a.before.signups, { suffix: prevLabel }), '/adm/empresas')}
  ${kpi('Conversão do site', pct(a.cur.signups, a.cur.visitors), a.cur.visitors || a.before.visitors ? delta(conv, convPrev, { suffix: prevLabel }) : html`<span class="kpi-delta">visitantes que se cadastraram</span>`)}
  ${kpi('Receita mensal recorrente', fmtMoney(o.mrrCents), html`<span class="kpi-delta">${fmtInt(o.paying)} ${o.paying === 1 ? 'assinatura paga' : 'assinaturas pagas'}${o.courtesy ? ` · ${fmtInt(o.courtesy)} cortesia${o.courtesy === 1 ? '' : 's'}` : ''}</span>`)}
  ${kpi('Chamados para responder', fmtInt(o.openTickets), html`<span class="kpi-delta">${o.openTickets ? 'clique para responder' : 'tudo em dia'}</span>`, '/adm/chamados')}
</div>

<section class="card viz-card">
  <div class="viz-head"><div><h2>Visitantes por dia</h2><p class="small muted">Pessoas diferentes que abriram o site em cada dia.</p></div></div>
  ${columns(a.daily.map((d) => ({ label: longDay(d.day), short: shortDay(d.day), value: d.visitors,
    tip: [`${fmtInt(d.visitors)} ${d.visitors === 1 ? 'visitante' : 'visitantes'}`, `${fmtInt(d.views)} ${d.views === 1 ? 'página vista' : 'páginas vistas'}`, longDay(d.day)] })),
    { title: 'Visitantes por dia', unit: 'Visitantes · páginas vistas', height: 200 })}
</section>

<div class="grid-2">
  <section class="card viz-card">
    <div class="viz-head"><div><h2>Cadastros por dia</h2><p class="small muted">Comércios que criaram conta.</p></div></div>
    ${columns(a.daily.map((d) => ({ label: longDay(d.day), short: shortDay(d.day), value: d.signups,
      tip: [`${fmtInt(d.signups)} ${d.signups === 1 ? 'cadastro' : 'cadastros'}`, longDay(d.day)] })), { title: 'Cadastros por dia', unit: 'Cadastros', height: 150 })}
  </section>
  <section class="card viz-card">
    <div class="viz-head"><div><h2>Funil do período</h2><p class="small muted">Do primeiro acesso até a assinatura paga.</p></div></div>
    ${barList([
      { name: 'Visitaram o site', value: a.cur.visitors },
      { name: 'Criaram conta', value: a.cur.signups, note: `${pct(a.cur.signups, a.cur.visitors)} dos visitantes` },
      { name: 'Já assinaram um plano', value: converted, note: `${pct(converted, a.cur.signups)} dos cadastros` },
    ], { total: a.cur.visitors || null })}
  </section>
</div>

<div class="grid-3">
  <section class="card viz-card"><h2>Páginas mais vistas</h2>${barList(a.pages.map((p) => ({ name: p.name, value: p.n, note: p.path })))}</section>
  <section class="card viz-card"><h2>De onde vieram</h2>${barList(a.sources.map((r) => ({ name: r.name, value: r.n })))}</section>
  <section class="card viz-card"><h2>Aparelhos</h2>${barList(a.devices.map((r) => ({ name: DEVICE[r.name] || r.name, value: r.n })))}</section>
</div>

<div class="grid-2">
  <section class="card viz-card"><div class="viz-head"><div><h2>Empresas por situação</h2><p class="small muted">${fmtInt(o.companies)} cadastradas no total.</p></div>
    <a class="btn btn-ghost btn-sm" href="/adm/empresas">Ver empresas</a></div>
    ${barList(statusRows)}</section>
  <section class="card viz-card"><div class="viz-head"><div><h2>Assinaturas por plano</h2><p class="small muted">Receita mensal de cada plano (anual conta 1/12).</p></div></div>
    ${barList(o.plans.map((p) => ({ name: p.name, value: p.mrrCents, note: `${fmtInt(p.paying)} pagando${p.courtesy ? ` · ${fmtInt(p.courtesy)} cortesia` : ''}` })), { valueFmt: fmtMoney, empty: 'Nenhuma assinatura paga ainda.' })}
  </section>
</div>

<div class="grid-2">
  <section class="card"><div class="viz-head"><h2>Chamados esperando</h2><a class="btn btn-ghost btn-sm" href="/adm/chamados">Ver todos</a></div>
    ${o.tickets.length ? html`<ul class="activity">${o.tickets.map((t) => html`<li><a class="act-main" href="/adm/chamados/${t.id}"><strong>#${t.id} · ${t.subject}</strong><small>${t.company_name} · ${fmtDate(t.updated_at)}</small></a></li>`)}</ul>`
      : emptyState('Nenhum chamado esperando', 'Tudo respondido.')}</section>
  <section class="card"><div class="viz-head"><h2>Últimos cadastros</h2><a class="btn btn-ghost btn-sm" href="/adm/empresas">Ver todos</a></div>
    ${o.recent.length ? html`<ul class="activity">${o.recent.map((c) => html`<li><a class="act-main" href="/adm/empresas/${c.id}"><strong>${c.name}</strong><small>${fmtDate(c.created_at)}</small></a></li>`)}</ul>`
      : emptyState('Nenhuma empresa ainda', '')}</section>
</div>
<p class="small muted adm-note">Visitas contadas sem cookies e sem guardar IP: cada visitante vira um código que muda todo dia. Robôs e as áreas do painel, do adm e dos cartões não entram na conta.</p>`, '/adm');
}

// ---------------- Empresas ----------------
function companies(req, res, { rows, q, state, noWhatsapp }) {
  return page(req, res, 'Empresas', html`
<form class="adm-search" method="get" action="/adm/empresas">
  <input type="search" name="q" value="${q}" placeholder="Buscar por nome, e-mail, responsável ou WhatsApp" aria-label="Buscar">
  <select name="situacao" aria-label="Situação"><option value="">Todas as situações</option>
    ${Object.entries(STATE).map(([k, [label]]) => html`<option value="${k}"${state === k ? ' selected' : ''}>${label}</option>`)}</select>
  <select name="whatsapp" aria-label="WhatsApp"><option value="">Com e sem WhatsApp</option><option value="sem"${noWhatsapp ? ' selected' : ''}>Sem WhatsApp</option></select>
  <button class="btn btn-primary" type="submit">Filtrar</button>
</form>
<section class="card">
  <p class="small muted">${fmtInt(rows.length)} ${rows.length === 1 ? 'empresa' : 'empresas'}</p>
  ${rows.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">Empresa</th><th scope="col">Responsável</th><th scope="col">Situação</th><th scope="col">Clientes</th><th scope="col">Último acesso</th><th scope="col">Cadastro</th></tr></thead>
    <tbody>${rows.map((c) => html`<tr>
      <td><a href="/adm/empresas/${c.id}"><strong>${c.name}</strong></a>${c.open_tickets ? html` <span class="badge badge-warn" title="Chamados para responder">${fmtInt(c.open_tickets)}</span>` : ''}<br><small class="muted">/c/${c.slug}</small></td>
      <td>${c.owner_name || '—'}<br><small class="muted">${c.owner_email || ''}<br>${c.whatsapp ? waLink(c.whatsapp) : 'Sem WhatsApp'}</small></td>
      <td>${stateTag(c.state)}<br><small class="muted">${c.state === 'active' ? `${c.billing.plan.name} até ${dateOnly(c.billing.until)}` : c.state === 'trial' ? `até ${dateOnly(c.billing.until)}` : ''}</small></td>
      <td>${fmtInt(c.customers)}</td><td>${fmtDate(c.last_login_at)}</td><td>${fmtDate(c.created_at)}</td></tr>`)}</tbody></table></div>`
    : emptyState('Nenhuma empresa encontrada', 'Tente outra busca ou situação.')}
</section>`, '/adm/empresas');
}

function companyDetail(req, res, { c, today, followupCard }) {
  const b = c.billing;
  const plans = Object.values(PLANS);
  const situation = {
    trial: `Em teste grátis até ${dateOnly(b.until)} (${b.daysLeft} ${b.daysLeft === 1 ? 'dia' : 'dias'}).`,
    active: `Plano ${b.plan ? b.plan.name : ''} (${b.cycle || ''}) até ${dateOnly(b.until)}.`,
    expired: `${b.plan ? `Plano ${b.plan.name} vencido` : 'Teste grátis terminado'} em ${dateOnly(b.until)}. O painel está fechado até a renovação.`,
  }[b.state];
  return page(req, res, c.name, html`
<p><a class="btn btn-ghost btn-sm" href="/adm/empresas">← Empresas</a></p>
<div class="grid-2">
  <section class="card">
    <div class="row-between"><h2>${c.name}</h2>${stateTag(c.state)}</div>
    <p>${situation}${c.blocked ? html` <strong>Painel bloqueado pela equipe.</strong>` : ''}</p>
    <ul class="activity">
      <li><span class="act-main"><strong>Endereço do cliente</strong><small><a href="/c/${c.slug}" target="_blank" rel="noopener">/c/${c.slug}</a></small></span></li>
      <li><span class="act-main"><strong>Contato</strong><small>${c.whatsapp ? waLink(c.whatsapp) : 'WhatsApp não informado. O painel da empresa mostra um pedido até ela colocar.'}</small></span></li>
      <li><span class="act-main"><strong>Cadastro</strong><small>${fmtDate(c.created_at)}</small></span></li>
      <li><span class="act-main"><strong>Números</strong><small>${fmtInt(c.counts.customers)} clientes · ${fmtInt(c.counts.cards)} cartões · ${fmtInt(c.counts.transactions)} movimentações · ${fmtInt(c.counts.campaigns)} campanhas</small></span></li>
    </ul>
    <form method="post" action="/adm/empresas/${c.id}/visualizar" class="form-inline">${csrfField(res)}
      <button class="btn btn-primary" type="submit">Ver o painel como o comércio vê</button>
      <small class="muted">Somente leitura, por 1 hora. Fica registrado na atividade da equipe.</small></form>
  </section>
  <section class="card adm-actions">
    <h2>Plano e acesso</h2>
    <form method="post" action="/adm/empresas/${c.id}/plano">${csrfField(res)}
      <label>Dar plano<select name="plan" required>${plans.map((p) => html`<option value="${p.id}"${b.plan && b.plan.id === p.id ? ' selected' : ''}>${p.name}</option>`)}</select></label>
      <label>Válido até<input type="date" name="until" required min="${today}" value="${b.state === 'active' ? b.until.toISOString().slice(0, 10) : ''}"></label>
      <button class="btn btn-primary" type="submit">Salvar plano</button>
    </form>
    ${c.plan ? html`<form method="post" action="/adm/empresas/${c.id}/tirar-plano">${csrfField(res)}
      <button class="btn btn-ghost" type="submit" data-confirm="Tirar o plano de ${c.name}? Se o teste grátis já acabou, o painel fecha na hora.">Tirar plano</button></form>` : ''}
    <form method="post" action="/adm/empresas/${c.id}/teste">${csrfField(res)}
      <label>Estender teste grátis<select name="days">${[3, 7, 15, 30, 60, 90].map((d) => html`<option value="${d}">+${d} dias</option>`)}</select></label>
      <button class="btn btn-ghost" type="submit">Estender</button>
    </form>
    <form method="post" action="/adm/empresas/${c.id}/${c.blocked ? 'desbloquear' : 'bloquear'}">${csrfField(res)}
      ${c.blocked
        ? html`<button class="btn btn-primary" type="submit">Desbloquear painel</button>`
        : html`<button class="btn btn-ghost" type="submit" data-confirm="Bloquear ${c.name}? Todos da empresa saem do painel na hora. Os cartões dos clientes continuam funcionando.">Bloquear painel</button>`}
      <small class="muted">Bloquear fecha o painel. Os cartões dos clientes continuam funcionando.</small>
    </form>
  </section>
</div>
${followupCard}
<section class="card"><h2>Pessoas com acesso</h2>
  <div class="table-wrap"><table class="table compact"><thead><tr><th scope="col">Nome</th><th scope="col">E-mail</th><th scope="col">Função</th><th scope="col">Último acesso</th><th scope="col">Senha</th></tr></thead>
  <tbody>${c.users.map((u) => html`<tr><td>${u.name}${u.active ? '' : html` <span class="badge badge-bad">Desativado</span>`}</td><td>${u.email}</td><td>${ROLE[u.role] || u.role}</td><td>${fmtDate(u.last_login_at)}</td>
    <td><details class="pw-reset"><summary class="btn btn-ghost btn-sm">Trocar senha</summary>
      <form method="post" action="/adm/empresas/${c.id}/usuarios/${u.id}/senha" class="form pw-reset-form" autocomplete="off">${csrfField(res)}
        <label>Nova senha<input name="password" type="password" required minlength="10" maxlength="200" autocomplete="new-password"></label>
        <label>Confirmar<input name="confirm" type="password" required minlength="10" maxlength="200" autocomplete="new-password"></label>
        <small class="muted">Mínimo de 10 caracteres, com letras e números. A pessoa sai de todos os aparelhos e recebe um aviso por e-mail (sem a senha).</small>
        <button class="btn btn-primary btn-sm" type="submit" data-confirm="Trocar a senha de ${u.name}? Ela será desconectada de todos os aparelhos.">Salvar nova senha</button>
      </form></details></td></tr>`)}</tbody></table></div>
  <p class="small muted">Só troque a senha a pedido da própria pessoa, depois de confirmar que é ela. Passe a nova senha por um canal seguro e peça para ela trocar em Minha conta.</p>
</section>
<div class="grid-2">
  <section class="card"><h2>Pagamentos</h2>
    ${c.orders.length ? html`<ul class="activity">${c.orders.map((o) => html`<li><span class="act-main"><strong>${PLANS[o.plan] ? PLANS[o.plan].name : o.plan} · ${o.cycle}</strong><small>${fmtDate(o.paid_at)}</small></span><span>${fmtMoney(o.amount_cents)}</span></li>`)}</ul>`
      : emptyState('Nenhum pagamento', 'Pagamentos confirmados aparecem aqui.')}
  </section>
  <section class="card"><h2>Chamados</h2>
    ${c.tickets.length ? html`<ul class="activity">${c.tickets.map((t) => html`<li><a class="act-main" href="/adm/chamados/${t.id}"><strong>#${t.id} · ${t.subject}</strong><small>${fmtDate(t.updated_at)}</small></a>${statusTag(t.status, STAFF_LABELS)}</li>`)}</ul>`
      : emptyState('Nenhum chamado', '')}
  </section>
</div>
<section class="card"><h2>Histórico da equipe nesta empresa</h2>
  ${c.history.length ? activityTable(c.history, false) : emptyState('Nada ainda', 'Mudanças de plano, bloqueios e visualizações aparecem aqui.')}
</section>`, '/adm/empresas');
}

// ---------------- Usuários ----------------
function users(req, res, { rows, q }) {
  return page(req, res, 'Usuários', html`
<form class="adm-search" method="get" action="/adm/usuarios">
  <input type="search" name="q" value="${q}" placeholder="Buscar por nome, e-mail ou empresa" aria-label="Buscar">
  <button class="btn btn-primary" type="submit">Buscar</button>
</form>
<section class="card">
  <p class="small muted">${fmtInt(rows.length)} ${rows.length === 1 ? 'pessoa' : 'pessoas'} com login no painel</p>
  ${rows.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">Nome</th><th scope="col">E-mail</th><th scope="col">Empresa</th><th scope="col">Função</th><th scope="col">Último acesso</th><th scope="col">Cadastro</th></tr></thead>
    <tbody>${rows.map((u) => html`<tr><td>${u.name}${u.active ? '' : html` <span class="badge badge-bad">Desativado</span>`}</td><td>${u.email}</td>
      <td><a href="/adm/empresas/${u.company_id}">${u.company_name}</a></td><td>${ROLE[u.role] || u.role}</td><td>${fmtDate(u.last_login_at)}</td><td>${fmtDate(u.created_at)}</td></tr>`)}</tbody></table></div>`
    : emptyState('Ninguém encontrado', 'Tente outra busca.')}
</section>`, '/adm/usuarios');
}

// ---------------- Chamados ----------------
function tickets(req, res, { rows, counts, status }) {
  const tab = (value, label, n) => html`<a class="btn btn-sm ${status === value ? 'btn-primary' : 'btn-ghost'}" href="/adm/chamados?status=${value || 'todos'}">${label}${n != null ? ` (${fmtInt(n)})` : ''}</a>`;
  return page(req, res, 'Chamados', html`
${deviceBox(res, { area: 'adm', personId: req.staff.id, text: 'Quando uma loja abrir ou responder um chamado, a notificação chega aqui mesmo com o site fechado.' })}
<div class="row-actions adm-tabs" data-live>${tab('open', 'Para responder', counts.open)} ${tab('answered', 'Respondidos', counts.answered)} ${tab('closed', 'Encerrados', counts.closed)} ${tab('', 'Todos')}</div>
<section class="card" data-live>
  ${rows.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">#</th><th scope="col">Assunto</th><th scope="col">Empresa</th><th scope="col">Atualizado</th><th scope="col">Situação</th></tr></thead>
    <tbody>${rows.map((t) => html`<tr><td>${t.id}</td><td><a href="/adm/chamados/${t.id}"><strong>${t.subject}</strong></a><br><small class="muted">${fmtInt(t.messages)} ${t.messages === 1 ? 'mensagem' : 'mensagens'}</small></td>
      <td><a href="/adm/empresas/${t.company_id}">${t.company_name}</a></td><td>${fmtDate(t.updated_at)}</td><td>${statusTag(t.status, STAFF_LABELS)}</td></tr>`)}</tbody></table></div>`
    : emptyState(status === 'open' ? 'Nenhum chamado esperando resposta' : 'Nenhum chamado aqui', status === 'open' ? 'Tudo em dia por enquanto.' : 'Os chamados abertos pelos comércios aparecem aqui.')}
</section>`, '/adm/chamados');
}

function ticket(req, res, { t }) {
  const menu = html`<form method="post" action="/adm/chamados/${t.id}/situacao" class="chat-menu">${csrfField(res)}
    ${t.status === 'closed'
      ? html`<input type="hidden" name="status" value="open"><button class="chat-link" type="submit">Reabrir</button>`
      : html`<input type="hidden" name="status" value="closed"><button class="chat-link" type="submit">Encerrar</button>`}</form>`;
  return page(req, res, `Chamado #${t.id}`, html`
<p><a class="btn btn-ghost btn-sm" href="/adm/chamados">← Chamados</a></p>
${chat({
    t, me: 'staff', title: t.company_name,
    subtitle: html`#${t.id} · ${t.subject}${t.user_name ? html` · ${t.user_name} (${t.user_email})` : ''}`,
    badge: statusTag(t.status, STAFF_LABELS), menu, action: `/adm/chamados/${t.id}/responder`, csrf: csrfField(res),
    composeExtra: html`<label class="chat-close" title="Encerrar o chamado junto com a resposta"><input type="checkbox" name="close" value="1"> Encerrar</label>`,
  })}
<p class="small muted"><a href="/adm/empresas/${t.company_id}">Ver empresa ${t.company_name}</a>${t.company_whatsapp ? html` · ${waLink(t.company_whatsapp)}` : ''}</p>`, '/adm/chamados');
}

// ---------------- Atividade da equipe ----------------
function assistant(req, res, { conf, configured, usage }) {
  const live = configured && conf.on;
  return page(req, res, 'Assistente de IA', html`
<section class="card adm-notice">
  <div class="row-between"><h2>Botão “Tirar dúvidas”</h2>${live ? html`<span class="badge badge-ok">Ligado</span>` : html`<span class="badge">${configured ? 'Desligado' : 'Falta configurar'}</span>`}</div>
  <p>Responde perguntas sobre o ClubPay no site e no painel das lojas.</p>
  ${configured ? '' : html`<p class="small">Para funcionar, abra dash.cloudflare.com, entre em Workers AI e toque em “Use REST API”. Copie os dois valores para o Render: <code>CLOUDFLARE_ACCOUNT_ID</code> e <code>CLOUDFLARE_AI_TOKEN</code>. Até lá, o botão não aparece para ninguém.</p>`}
  <form method="post" action="/adm/assistente" class="form">${csrfField(res)}
    <label>Máximo de perguntas por dia, somando todo mundo<input type="number" name="daily" min="1" max="10000" step="1" required value="${conf.daily}" inputmode="numeric"></label>
    <div class="adm-actions">
      <button class="btn btn-primary" type="submit" name="on" value="1">${conf.on ? 'Salvar limite' : 'Ligar assistente'}</button>
      ${conf.on ? html`<button class="btn btn-ghost" type="submit" name="on" value="0">Desligar assistente</button>` : ''}
    </div>
  </form>
</section>
<section class="card adm-notice">
  <h2>Uso</h2>
  <p>Hoje: <strong>${fmtInt(usage.today)}</strong> ${usage.today === 1 ? 'pergunta' : 'perguntas'}, cerca de ${usage.percent}% da cota grátis do dia.<br>
    Últimos 30 dias: <strong>${fmtInt(usage.month)}</strong>.</p>
  <p class="small muted">A IA roda na cota grátis diária da Cloudflare. Perto do fim da cota, o assistente para sozinho e volta às 21h (horário de Brasília). As conversas não ficam guardadas.</p>
</section>`, '/adm/assistente');
}
function wallets(req, res, { notice, status }) {
  const ready = status.apple.configured;
  return page(req, res, 'Carteiras digitais', html`
<section class="card adm-notice">
  <div class="row-between"><h2>Aviso da Apple Wallet</h2>${notice.on ? html`<span class="badge badge-ok">Ativado</span>` : html`<span class="badge">Desativado</span>`}</div>
  <p>Mostra para todas as lojas, na tela Carteiras digitais do painel, o aviso:</p>
  <p><strong>“${appleNoticeText(notice.days)}”</strong></p>
  ${ready ? html`<p class="small muted">A Apple Wallet já está funcionando neste servidor, então as lojas veem “Configurada” e o aviso não aparece.</p>` : ''}
  <form method="post" action="/adm/carteiras/aviso-apple" class="form">${csrfField(res)}
    <label>Dias após o pagamento<input type="number" name="days" min="1" max="60" step="1" required value="${notice.days}" inputmode="numeric"></label>
    <div class="adm-actions">
      <button class="btn btn-primary" type="submit" name="on" value="1">${notice.on ? 'Salvar dias' : 'Ativar aviso'}</button>
      ${notice.on ? html`<button class="btn btn-ghost" type="submit" name="on" value="0">Desativar aviso</button>` : ''}
    </div>
  </form>
</section>`, '/adm/carteiras');
}
function documents(req, res, { email, wa }) {
  return page(req, res, 'Contato e termos', html`
<section class="card adm-notice">
  <div class="row-between"><h2>WhatsApp de suporte</h2>${wa.number ? html`<span class="badge badge-ok">Aparece para as lojas</span>` : html`<span class="badge">Desligado</span>`}</div>
  <p>Mostra um botão <strong>Chamar no WhatsApp</strong> na tela Suporte do painel das lojas. Só quem tem conta vê. Para tirar o botão, apague o número e salve.</p>
  <form method="post" action="/adm/documentos/whatsapp" class="form">${csrfField(res)}
    <label>Número com DDD<input type="tel" name="number" maxlength="40" inputmode="tel" value="${whatsapp.format(wa.number)}" placeholder="(11) 91234-5678" autocomplete="off"></label>
    <label>Horário de atendimento (opcional)<input name="hours" maxlength="80" value="${wa.hours}" placeholder="Segunda a sexta, das 9h às 18h"></label>
    <div class="adm-actions"><button class="btn btn-primary" type="submit">Salvar</button>
      ${wa.number ? html`<a class="btn btn-ghost" href="${whatsapp.link(wa.number)}" target="_blank" rel="noopener noreferrer">Testar número</a>` : ''}</div>
  </form>
</section>
<section class="card adm-notice">
  <div class="row-between"><h2>E-mail de contato</h2>${email ? html`<span class="badge badge-ok">Publicado</span>` : html`<span class="badge badge-warn">Falta preencher</span>`}</div>
  <p>Aparece nos Termos de uso e na Política de privacidade, para quem quiser falar sobre os próprios dados. <strong>Fica público</strong>: qualquer pessoa pode ver.</p>
  <form method="post" action="/adm/documentos" class="form">${csrfField(res)}
    <label>E-mail<input type="email" name="email" maxlength="254" value="${email}" placeholder="contato@suaempresa.com.br" autocomplete="off"></label>
    <div class="adm-actions"><button class="btn btn-primary" type="submit">Salvar</button></div>
  </form>
  <p class="small"><a href="/termos" target="_blank" rel="noopener">Ver Termos de uso</a> · <a href="/privacidade" target="_blank" rel="noopener">Ver Política de privacidade</a></p>
</section>`, '/adm/documentos');
}

function activityTable(rows, withCompany = true) {
  return html`<div class="table-wrap"><table class="table compact"><thead><tr><th scope="col">Quando</th><th scope="col">Quem</th><th scope="col">O quê</th>${withCompany ? html`<th scope="col">Empresa</th>` : ''}<th scope="col">Detalhe</th></tr></thead>
    <tbody>${rows.map((a) => html`<tr><td>${fmtDate(a.created_at)}</td><td>${a.staff_email || '—'}</td><td>${ACTIONS[a.action] || a.action}</td>
      ${withCompany ? html`<td>${a.company_id ? html`<a href="/adm/empresas/${a.company_id}">${a.company_name || `#${a.company_id}`}</a>` : '—'}</td>` : ''}<td>${describe(a)}</td></tr>`)}</tbody></table></div>`;
}

function activity(req, res, { rows }) {
  return page(req, res, 'Atividade da equipe', html`
<section class="card">
  <p class="small muted">Tudo o que a equipe faz na área adm fica registrado aqui: entradas, mudanças de plano, bloqueios e visualizações de painel.</p>
  ${rows.length ? activityTable(rows) : emptyState('Nada registrado ainda', '')}
</section>`, '/adm/atividade');
}

module.exports = { assistant, documents, wallets, login, access, setPassword, overview, companies, companyDetail, users, tickets, ticket, activity };

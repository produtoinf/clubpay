'use strict';
/** Telas da área da equipe ClubPay (/adm). */
const { html, fmtInt, fmtMoney, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, emptyState } = require('./components');
const { thread, statusTag } = require('./support');
const { BODY_MAX } = require('../services/support');
const { PLANS } = require('../services/billing');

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
  'auth.first_access': 'Primeiro acesso', 'auth.password_reset': 'Trocou a senha', 'auth.access_link': 'Pediu link de acesso',
  'auth.login': 'Entrou', 'auth.failed': 'Senha errada', 'auth.locked': 'Bloqueio por tentativas', 'auth.logout': 'Saiu',
  'company.plan_granted': 'Deu plano', 'company.plan_removed': 'Tirou plano', 'company.trial_extended': 'Estendeu teste',
  'company.blocked': 'Bloqueou empresa', 'company.unblocked': 'Desbloqueou empresa', 'company.viewed': 'Abriu o painel (visualização)',
  'support.staff_replied': 'Respondeu chamado', 'support.staff_closed': 'Encerrou chamado', 'support.staff_reopened': 'Reabriu chamado',
};
function describe(a) {
  const d = a.details ? JSON.parse(a.details) : {};
  if (a.action === 'company.plan_granted') return `${PLANS[d.plan] ? PLANS[d.plan].name : d.plan} até ${dateOnly(d.until.replace(' ', 'T') + 'Z')}`;
  if (a.action === 'company.trial_extended') return `+${d.days} dias (até ${dateOnly(d.until.replace(' ', 'T') + 'Z')})`;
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
function overview(req, res, o) {
  const stat = (label, value, hint = '', href = '') => html`<section class="card">
    <small>${label}</small><span class="stat-value">${href ? html`<a href="${href}">${value}</a>` : value}</span>${hint ? html`<small>${hint}</small>` : ''}</section>`;
  return page(req, res, 'Visão geral', html`
<div class="stat-grid">
  ${stat('Empresas cadastradas', fmtInt(o.companies), `${fmtInt(o.signups7)} nos últimos 7 dias`, '/adm/empresas')}
  ${stat('Com plano ativo', fmtInt(o.states.active), '', '/adm/empresas?situacao=active')}
  ${stat('Em teste grátis', fmtInt(o.states.trial), '', '/adm/empresas?situacao=trial')}
  ${stat('Vencidas', fmtInt(o.states.expired), '', '/adm/empresas?situacao=expired')}
  ${stat('Bloqueadas', fmtInt(o.states.blocked), '', '/adm/empresas?situacao=blocked')}
  ${stat('Chamados para responder', fmtInt(o.openTickets), '', '/adm/chamados')}
  ${stat('Usuários (donos e equipes)', fmtInt(o.users), '', '/adm/usuarios')}
  ${stat('Clientes finais', fmtInt(o.customers), `${fmtInt(o.cards)} cartões ativos`)}
  ${stat('Recebido em assinaturas', fmtMoney(o.revenueCents), 'pagamentos confirmados')}
</div>
<div class="grid-2">
  <section class="card"><h2>Cadastros nos últimos 30 dias</h2>
    ${o.signups.length ? html`<ul class="activity">${o.signups.map((d) => html`<li><span class="act-main"><strong>${dateOnly(d.day + 'T15:00:00Z')}</strong></span><span>${fmtInt(d.n)}</span></li>`)}</ul>`
      : emptyState('Nenhum cadastro no período', 'Os novos comércios aparecem aqui.')}
  </section>
  <section class="card"><h2>Últimas empresas</h2>
    ${o.recent.length ? html`<ul class="activity">${o.recent.map((c) => html`<li><a class="act-main" href="/adm/empresas/${c.id}"><strong>${c.name}</strong><small>${fmtDate(c.created_at)}</small></a></li>`)}</ul>`
      : emptyState('Nenhuma empresa ainda', '')}
  </section>
</div>`, '/adm');
}

// ---------------- Empresas ----------------
function companies(req, res, { rows, q, state }) {
  return page(req, res, 'Empresas', html`
<form class="adm-search" method="get" action="/adm/empresas">
  <input type="search" name="q" value="${q}" placeholder="Buscar por nome, endereço, e-mail ou responsável" aria-label="Buscar">
  <select name="situacao" aria-label="Situação"><option value="">Todas as situações</option>
    ${Object.entries(STATE).map(([k, [label]]) => html`<option value="${k}"${state === k ? ' selected' : ''}>${label}</option>`)}</select>
  <button class="btn btn-primary" type="submit">Filtrar</button>
</form>
<section class="card">
  <p class="small muted">${fmtInt(rows.length)} ${rows.length === 1 ? 'empresa' : 'empresas'}</p>
  ${rows.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">Empresa</th><th scope="col">Responsável</th><th scope="col">Situação</th><th scope="col">Clientes</th><th scope="col">Último acesso</th><th scope="col">Cadastro</th></tr></thead>
    <tbody>${rows.map((c) => html`<tr>
      <td><a href="/adm/empresas/${c.id}"><strong>${c.name}</strong></a>${c.open_tickets ? html` <span class="badge badge-warn" title="Chamados para responder">${fmtInt(c.open_tickets)}</span>` : ''}<br><small class="muted">/c/${c.slug}</small></td>
      <td>${c.owner_name || '—'}<br><small class="muted">${c.owner_email || ''}</small></td>
      <td>${stateTag(c.state)}<br><small class="muted">${c.state === 'active' ? `${c.billing.plan.name} até ${dateOnly(c.billing.until)}` : c.state === 'trial' ? `até ${dateOnly(c.billing.until)}` : ''}</small></td>
      <td>${fmtInt(c.customers)}</td><td>${fmtDate(c.last_login_at)}</td><td>${fmtDate(c.created_at)}</td></tr>`)}</tbody></table></div>`
    : emptyState('Nenhuma empresa encontrada', 'Tente outra busca ou situação.')}
</section>`, '/adm/empresas');
}

function companyDetail(req, res, { c, today }) {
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
<section class="card"><h2>Pessoas com acesso</h2>
  <div class="table-wrap"><table class="table compact"><thead><tr><th scope="col">Nome</th><th scope="col">E-mail</th><th scope="col">Função</th><th scope="col">Último acesso</th></tr></thead>
  <tbody>${c.users.map((u) => html`<tr><td>${u.name}${u.active ? '' : html` <span class="badge badge-bad">Desativado</span>`}</td><td>${u.email}</td><td>${ROLE[u.role] || u.role}</td><td>${fmtDate(u.last_login_at)}</td></tr>`)}</tbody></table></div>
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
<div class="row-actions adm-tabs">${tab('open', 'Para responder', counts.open)} ${tab('answered', 'Respondidos', counts.answered)} ${tab('closed', 'Encerrados', counts.closed)} ${tab('', 'Todos')}</div>
<section class="card">
  ${rows.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">#</th><th scope="col">Assunto</th><th scope="col">Empresa</th><th scope="col">Atualizado</th><th scope="col">Situação</th></tr></thead>
    <tbody>${rows.map((t) => html`<tr><td>${t.id}</td><td><a href="/adm/chamados/${t.id}"><strong>${t.subject}</strong></a><br><small class="muted">${fmtInt(t.messages)} ${t.messages === 1 ? 'mensagem' : 'mensagens'}</small></td>
      <td><a href="/adm/empresas/${t.company_id}">${t.company_name}</a></td><td>${fmtDate(t.updated_at)}</td><td>${statusTag(t.status, STAFF_LABELS)}</td></tr>`)}</tbody></table></div>`
    : emptyState(status === 'open' ? 'Nenhum chamado esperando resposta' : 'Nenhum chamado aqui', status === 'open' ? 'Tudo em dia por enquanto.' : 'Os chamados abertos pelos comércios aparecem aqui.')}
</section>`, '/adm/chamados');
}

function ticket(req, res, { t }) {
  return page(req, res, `Chamado #${t.id}`, html`
<p><a class="btn btn-ghost btn-sm" href="/adm/chamados">← Chamados</a></p>
<section class="card">
  <div class="row-between"><h2>${t.subject}</h2>${statusTag(t.status, STAFF_LABELS)}</div>
  <p class="small muted"><a href="/adm/empresas/${t.company_id}">${t.company_name}</a> · aberto em ${fmtDate(t.created_at)}${t.user_name ? ` por ${t.user_name} (${t.user_email})` : ''}</p>
  ${thread(t)}
</section>
<section class="card">
  <h2>Responder como Equipe ClubPay</h2>
  <form method="post" action="/adm/chamados/${t.id}/responder" class="form">${csrfField(res)}
    <label>Resposta<textarea name="body" required minlength="5" maxlength="${BODY_MAX}" rows="5"></textarea></label>
    <label class="check"><input type="checkbox" name="close" value="1"> Encerrar o chamado junto com a resposta</label>
    <div class="row-actions"><button class="btn btn-primary" type="submit">Enviar resposta</button></div>
  </form>
  <form method="post" action="/adm/chamados/${t.id}/situacao" class="form-inline">${csrfField(res)}
    ${t.status === 'closed'
      ? html`<input type="hidden" name="status" value="open"><button class="btn btn-ghost btn-sm" type="submit">Reabrir chamado</button>`
      : html`<input type="hidden" name="status" value="closed"><button class="btn btn-ghost btn-sm" type="submit">Encerrar sem responder</button>`}
  </form>
</section>`, '/adm/chamados');
}

// ---------------- Atividade da equipe ----------------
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

module.exports = { login, access, setPassword, overview, companies, companyDetail, users, tickets, ticket, activity };

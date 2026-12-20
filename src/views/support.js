'use strict';
const { html, fmtInt, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, emptyState } = require('./components');
const { STATUS_LABELS, SUBJECT_MAX, BODY_MAX } = require('../services/support');
const { PLANS } = require('../services/billing');

const BADGE = { open: 'badge-warn', answered: 'badge-ok', closed: 'badge-muted' };
const statusTag = (s, labels = STATUS_LABELS) => html`<span class="badge ${BADGE[s] || 'badge-muted'}">${labels[s] || s}</span>`;
/** Para o comércio, "open" significa que a vez é da equipe ClubPay. */
const OWNER_LABELS = { open: 'Aguardando resposta', answered: 'Respondido', closed: 'Encerrado' };
/** Para a equipe, "open" significa que precisa responder. */
const STAFF_LABELS = { open: 'Responder', answered: 'Respondido', closed: 'Encerrado' };

function thread(t) {
  return html`<ol class="ticket-thread">${t.messages.map((m) => html`<li class="ticket-msg ${m.author_type === 'staff' ? 'is-staff' : 'is-owner'}">
    <div class="ticket-msg-head"><strong>${m.author_name}</strong><small>${fmtDate(m.created_at)}</small></div>
    <p class="ticket-msg-body">${m.body}</p></li>`)}</ol>`;
}

// ---------------- Painel do comércio ----------------
function ownerList(req, res, { tickets }) {
  return appPage(req, res, 'Suporte', html`
<div class="grid-2">
  <section class="card">
    <h2>Abrir um chamado</h2>
    <p class="small muted">Conte o que aconteceu ou o que você precisa. A equipe ClubPay responde por aqui e você também recebe um aviso no seu e-mail.</p>
    <form method="post" action="/app/suporte" class="form">${csrfField(res)}
      <label>Assunto<input name="subject" required minlength="3" maxlength="${SUBJECT_MAX}" placeholder="Ex.: Cliente não consegue adicionar o cartão no iPhone"></label>
      <label>Mensagem<textarea name="body" required minlength="5" maxlength="${BODY_MAX}" rows="6" placeholder="Descreva com o máximo de detalhes: o que fez, o que esperava e o que apareceu."></textarea></label>
      <button class="btn btn-primary" type="submit">Enviar chamado</button>
    </form>
  </section>
  <section class="card">
    <h2>Seus chamados</h2>
    ${tickets.length ? html`<ul class="activity ticket-list">${tickets.map((t) => html`<li><a class="act-main" href="/app/suporte/${t.id}">
      <strong>#${t.id} · ${t.subject}</strong><small>Atualizado em ${fmtDate(t.updated_at)} · ${fmtInt(t.messages)} ${t.messages === 1 ? 'mensagem' : 'mensagens'}</small></a>
      ${statusTag(t.status, OWNER_LABELS)}</li>`)}</ul>`
      : emptyState('Nenhum chamado ainda', 'Quando precisar de ajuda, abra um chamado ao lado.')}
  </section>
</div>`, { active: '/app/suporte' });
}

function ownerTicket(req, res, { t }) {
  return appPage(req, res, `Chamado #${t.id}`, html`
<p><a class="btn btn-ghost btn-sm" href="/app/suporte">← Todos os chamados</a></p>
<section class="card">
  <div class="row-between"><h2>${t.subject}</h2>${statusTag(t.status, OWNER_LABELS)}</div>
  <p class="small muted">Aberto em ${fmtDate(t.created_at)}${t.user_name ? ` por ${t.user_name}` : ''}</p>
  ${thread(t)}
</section>
<section class="card">
  <h2>${t.status === 'closed' ? 'Reabrir com uma nova mensagem' : 'Responder'}</h2>
  <form method="post" action="/app/suporte/${t.id}/responder" class="form">${csrfField(res)}
    <label>Mensagem<textarea name="body" required minlength="5" maxlength="${BODY_MAX}" rows="4"></textarea></label>
    <div class="row-actions"><button class="btn btn-primary" type="submit">Enviar mensagem</button></div>
  </form>
  ${t.status !== 'closed' ? html`<form method="post" action="/app/suporte/${t.id}/encerrar" class="form-inline">${csrfField(res)}
    <button class="btn btn-ghost btn-sm" type="submit" data-confirm="Encerrar este chamado? Você pode reabrir depois enviando uma nova mensagem.">Problema resolvido, encerrar chamado</button></form>` : ''}
</section>`, { active: '/app/suporte' });
}

// ---------------- Área da equipe ClubPay (/adm) ----------------
function admTickets(req, res, { tickets, counts, status }) {
  const tab = (value, label, n) => html`<a class="btn btn-sm ${status === value ? 'btn-primary' : 'btn-ghost'}" href="/adm?status=${value || 'todos'}">${label}${n != null ? ` (${fmtInt(n)})` : ''}</a>`;
  return appPage(req, res, 'Chamados', html`
<div class="row-actions adm-tabs">${tab('open', 'Para responder', counts.open)} ${tab('answered', 'Respondidos', counts.answered)} ${tab('closed', 'Encerrados', counts.closed)} ${tab('', 'Todos')}</div>
<section class="card">
  ${tickets.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">#</th><th scope="col">Assunto</th><th scope="col">Empresa</th><th scope="col">Atualizado</th><th scope="col">Situação</th></tr></thead>
    <tbody>${tickets.map((t) => html`<tr><td>${t.id}</td><td><a href="/adm/chamados/${t.id}"><strong>${t.subject}</strong></a><br><small class="muted">${fmtInt(t.messages)} ${t.messages === 1 ? 'mensagem' : 'mensagens'}</small></td>
      <td>${t.company_name}</td><td>${fmtDate(t.updated_at)}</td><td>${statusTag(t.status, STAFF_LABELS)}</td></tr>`)}</tbody></table></div>`
    : emptyState(status === 'open' ? 'Nenhum chamado esperando resposta' : 'Nenhum chamado aqui', status === 'open' ? 'Tudo em dia por enquanto.' : 'Os chamados abertos pelos comércios aparecem aqui.')}
</section>`, { active: '/adm', adm: true });
}

function admTicket(req, res, { t }) {
  return appPage(req, res, `Chamado #${t.id}`, html`
<p><a class="btn btn-ghost btn-sm" href="/adm">← Fila de chamados</a></p>
<section class="card">
  <div class="row-between"><h2>${t.subject}</h2>${statusTag(t.status, STAFF_LABELS)}</div>
  <p class="small muted">${t.company_name} · aberto em ${fmtDate(t.created_at)}${t.user_name ? ` por ${t.user_name} (${t.user_email})` : ''}</p>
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
</section>`, { active: '/adm', adm: true });
}

function planLabel(c) {
  if (c.plan && PLANS[c.plan] && c.paid_until) {
    const expired = new Date(c.paid_until.replace(' ', 'T') + 'Z') < new Date();
    return html`<span class="badge ${expired ? 'badge-warn' : 'badge-ok'}">${PLANS[c.plan].name}${expired ? ' · vencido' : ''}</span>`;
  }
  return html`<span class="badge badge-info">Teste / sem plano</span>`;
}

function admCompanies(req, res, { companies }) {
  return appPage(req, res, 'Empresas', html`
<section class="card">
  <p class="small muted">${fmtInt(companies.length)} ${companies.length === 1 ? 'empresa cadastrada' : 'empresas cadastradas'}.</p>
  ${companies.length ? html`<div class="table-wrap"><table class="table compact"><thead><tr>
    <th scope="col">Empresa</th><th scope="col">Responsável</th><th scope="col">Plano</th><th scope="col">Clientes</th><th scope="col">Chamados abertos</th><th scope="col">Cadastro</th></tr></thead>
    <tbody>${companies.map((c) => html`<tr><td><strong>${c.name}</strong><br><a class="small" href="/c/${c.slug}" target="_blank" rel="noopener">/c/${c.slug}</a>${c.status !== 'active' ? html` <span class="badge badge-bad">Inativa</span>` : ''}</td>
      <td>${c.owner_name || '—'}<br><small class="muted">${c.owner_email || ''}</small></td>
      <td>${planLabel(c)}</td><td>${fmtInt(c.customers)}</td><td>${c.open_tickets ? html`<span class="badge badge-warn">${fmtInt(c.open_tickets)}</span>` : '0'}</td>
      <td>${fmtDate(c.created_at)}</td></tr>`)}</tbody></table></div>` : emptyState('Nenhuma empresa', 'As empresas cadastradas aparecem aqui.')}
</section>`, { active: '/adm/empresas', adm: true });
}

module.exports = { ownerList, ownerTicket, admTickets, admTicket, admCompanies };

'use strict';
const { html, fmtInt, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, emptyState } = require('./components');
const { STATUS_LABELS, SUBJECT_MAX, BODY_MAX } = require('../services/support');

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

module.exports = { ownerList, ownerTicket, thread, statusTag };

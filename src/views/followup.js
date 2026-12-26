'use strict';
/** Follow-up na área adm: fila de contatos e o cartão de histórico na página da empresa. */
const { html, fmtInt, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, emptyState } = require('./components');
const whatsapp = require('../services/whatsapp');
const { STAGES, CHANNELS, NOTE_MAX, dayOf } = require('../services/followup');

const STAGE_BADGE = { novo: 'badge-info', conversa: 'badge-warn', interessado: 'badge-ok', perdido: 'badge-muted' };
const stageTag = (s) => html`<span class="badge ${STAGE_BADGE[s]}">${STAGES[s]}</span>`;
const day = (d) => d.split('-').reverse().join('/');
const nextLabel = (d) => (d === dayOf() ? 'hoje' : d < dayOf() ? `atrasado desde ${day(d)}` : day(d));

const contactButton = (c) => (c.whatsapp
  ? html`<a class="btn btn-primary btn-sm" href="${whatsapp.link(c.whatsapp)}?text=${encodeURIComponent(c.text)}" target="_blank" rel="noopener">Chamar no WhatsApp</a>`
  : c.owner_email ? html`<a class="btn btn-ghost btn-sm" href="mailto:${c.owner_email}?subject=${encodeURIComponent('ClubPay')}&body=${encodeURIComponent(c.text)}">Enviar e-mail</a>` : '');

function noteForm(res, c, back) {
  const options = (o, sel) => Object.entries(o).map(([k, v]) => html`<option value="${k}"${k === sel ? ' selected' : ''}>${v}</option>`);
  return html`<form method="post" action="/adm/followup/${c.id}" class="form fu-form">${csrfField(res)}<input type="hidden" name="back" value="${back}">
  <div class="fu-fields">
    <label>Como foi<select name="channel">${options(CHANNELS, c.whatsapp ? 'whatsapp' : 'email')}</select></label>
    <label>Fase<select name="stage">${options(STAGES, c.stage === 'novo' ? 'conversa' : c.stage)}</select></label>
    <label>Voltar a falar<select name="next"><option value="">Sem retorno marcado</option><option value="1">Amanhã</option><option value="3" selected>Em 3 dias</option><option value="7">Em 7 dias</option><option value="15">Em 15 dias</option><option value="30">Em 30 dias</option></select></label>
    <label>Ou na data<input type="date" name="date" min="${dayOf()}"></label>
  </div>
  <label>Anotação<textarea name="body" rows="2" maxlength="${NOTE_MAX}" placeholder="Ex.: Gostou, vai conversar em casa e responde na sexta."></textarea></label>
  <button class="btn btn-primary btn-sm" type="submit">Salvar contato</button></form>`;
}

function page(req, res, { rows, counts, tab, q }) {
  const to = (t) => `/adm/followup?aba=${t}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const t = (value, label) => html`<a class="btn btn-sm ${tab === value ? 'btn-primary' : 'btn-ghost'}" href="${to(value)}" ${tab === value ? html`aria-current="page"` : ''}>${label} (${fmtInt(counts[value])})</a>`;
  const empty = { hoje: ['Ninguém para chamar agora', 'Quando um teste estiver acabando, um plano vencendo ou um retorno chegar no dia, a loja aparece aqui.'], agendados: ['Nenhum retorno marcado', 'Ao salvar um contato, escolha quando voltar a falar.'], todos: ['Nenhuma empresa encontrada', 'Tente outra busca.'], perdidos: ['Ninguém aqui', 'Lojas marcadas como Sem interesse saem da fila e ficam guardadas aqui.'] }[tab];
  return appPage(req, res, 'Follow-up', html`
<form class="adm-search" method="get" action="/adm/followup"><input type="hidden" name="aba" value="${tab}">
  <input type="search" name="q" value="${q}" placeholder="Buscar por nome, e-mail, responsável ou WhatsApp" aria-label="Buscar"><button class="btn btn-primary" type="submit">Buscar</button></form>
<div class="row-actions adm-tabs">${t('hoje', 'Falar hoje')} ${t('agendados', 'Agendados')} ${t('todos', 'Todos')} ${t('perdidos', 'Sem interesse')}</div>
${rows.length ? html`<ul class="fu-list">${rows.map((c) => html`<li class="card fu-item">
  <div class="fu-top"><div class="fu-who"><a href="/adm/empresas/${c.id}#followup"><strong>${c.name}</strong></a>
      <small class="muted">${c.owner_name || '—'} · ${c.whatsapp ? whatsapp.format(c.whatsapp) : 'sem WhatsApp'}</small></div>
    <div class="fu-tags">${c.due ? html`<span class="badge badge-bad">Retorno ${nextLabel(c.next_on)}</span>` : ''}${c.reason && c.inQueue ? html`<span class="badge badge-warn">${c.reason.label}</span>` : ''}${stageTag(c.stage)}</div></div>
  <p class="small muted fu-last">${c.lastNote ? html`Último registro: ${fmtDate(c.lastNote.created_at)}, ${CHANNELS[c.lastNote.channel]}${c.lastNote.body ? html` — ${c.lastNote.body}` : ''}` : 'Ninguém da equipe falou com esta loja ainda.'}${c.next_on && !c.due ? html`<br>Retorno marcado: <strong>${nextLabel(c.next_on)}</strong>` : ''}</p>
  <div class="fu-actions">${contactButton(c)}<details><summary class="btn btn-ghost btn-sm">Registrar contato</summary>${noteForm(res, c, to(tab))}</details></div></li>`)}</ul>`
    : html`<section class="card">${emptyState(empty[0], empty[1])}</section>`}`, { active: '/adm/followup', adm: true });
}

/** Cartão na página da empresa. */
function companyCard(res, c) {
  return html`<section class="card" id="followup"><div class="row-between"><h2>Follow-up</h2>${stageTag(c.stage)}</div>
  <p class="small muted">${c.next_on ? html`Retorno marcado: <strong>${nextLabel(c.next_on)}</strong>. ` : 'Sem retorno marcado. '}${c.reason && c.inQueue ? `Motivo para falar: ${c.reason.label.toLowerCase()}.` : ''}</p>
  <p>${contactButton(c)}</p>
  ${noteForm(res, c, `/adm/empresas/${c.id}#followup`)}
  ${c.notes.length ? html`<ul class="activity fu-history">${c.notes.map((n) => html`<li><span class="act-main"><strong>${CHANNELS[n.channel]} · ${STAGES[n.stage]}</strong>
    ${n.body ? html`<span class="fu-body">${n.body}</span>` : ''}<small>${fmtDate(n.created_at)} · ${n.staff_name}${n.next_on ? ` · retorno em ${day(n.next_on)}` : ''}</small></span></li>`)}</ul>` : ''}</section>`;
}

module.exports = { page, companyCard };

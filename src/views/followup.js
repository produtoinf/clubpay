'use strict';
/** Follow-up na área adm: fila de contatos e o cartão de histórico na página da empresa. */
const { html, fmtInt, fmtDate } = require('./html');
const messages = require('../services/followup-messages');
const { appPage, asset } = require('./layout');
const { csrfField, emptyState } = require('./components');
const whatsapp = require('../services/whatsapp');
const { STAGES, CHANNELS, NOTE_MAX, dayOf } = require('../services/followup');

const STAGE_BADGE = { novo: 'badge-info', conversa: 'badge-warn', interessado: 'badge-ok', perdido: 'badge-muted' };
const stageTag = (s) => html`<span class="badge ${STAGE_BADGE[s]}">${STAGES[s]}</span>`;
const day = (d) => d.split('-').reverse().join('/');
const nextLabel = (d) => (d === dayOf() ? 'hoje' : d < dayOf() ? `atrasado desde ${day(d)}` : day(d));

/** Escolher a mensagem, ajustar e abrir a conversa. O texto escolhido entra no link pelo /static/followup.js. */
function composer(c, list) {
  if (!c.whatsapp && !c.owner_email) return '';
  const base = c.whatsapp ? `${whatsapp.link(c.whatsapp)}?text=` : `mailto:${c.owner_email}?subject=ClubPay&body=`;
  return html`<details class="fu-msg" data-fu-msg data-nome="${c.first_name}" data-loja="${c.name}"><summary class="btn btn-primary btn-sm">${c.whatsapp ? 'Chamar no WhatsApp' : 'Enviar e-mail'}</summary>
  <div class="form fu-form"><label>Escolha a mensagem<select>${list.map((m) => html`<option value="${m.id}"${m.id === c.suggested ? ' selected' : ''}>${m.title}${m.id === c.suggested ? ' (sugerida)' : ''}</option>`)}</select></label>
    <label>Texto<textarea rows="4" maxlength="${messages.TEXT_MAX}">${c.text}</textarea><small class="muted">Pode mudar antes de enviar. Só vale para esta conversa.</small></label>
    <div class="row-actions"><a class="btn btn-primary btn-sm" data-fu-ir="${base}" href="${base}${encodeURIComponent(c.text)}" target="_blank" rel="noopener">${c.whatsapp ? 'Abrir no WhatsApp' : 'Abrir no e-mail'}</a>
      <a class="btn btn-ghost btn-sm" href="/adm/followup/mensagens">Editar mensagens prontas</a></div></div></details>`;
}
const composerData = (list) => html`<div hidden data-fu-mensagens="${JSON.stringify(Object.fromEntries(list.map((m) => [m.id, m.text])))}"></div><script src="${asset('followup.js')}" defer></script>`;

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
  const list = messages.list();
  const to = (t) => `/adm/followup?aba=${t}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const t = (value, label) => html`<a class="btn btn-sm ${tab === value ? 'btn-primary' : 'btn-ghost'}" href="${to(value)}" ${tab === value ? html`aria-current="page"` : ''}>${label} (${fmtInt(counts[value])})</a>`;
  const empty = { hoje: ['Ninguém para chamar agora', 'Quando um teste estiver acabando, um plano vencendo ou um retorno chegar no dia, a loja aparece aqui.'], agendados: ['Nenhum retorno marcado', 'Ao salvar um contato, escolha quando voltar a falar.'], todos: ['Nenhuma empresa encontrada', 'Tente outra busca.'], perdidos: ['Ninguém aqui', 'Lojas marcadas como Sem interesse saem da fila e ficam guardadas aqui.'] }[tab];
  return appPage(req, res, 'Follow-up', html`
<form class="adm-search" method="get" action="/adm/followup"><input type="hidden" name="aba" value="${tab}">
  <input type="search" name="q" value="${q}" placeholder="Buscar por nome, e-mail, responsável ou WhatsApp" aria-label="Buscar"><button class="btn btn-primary" type="submit">Buscar</button></form>
<div class="row-actions adm-tabs">${t('hoje', 'Falar hoje')} ${t('agendados', 'Agendados')} ${t('todos', 'Todos')} ${t('perdidos', 'Sem interesse')} <a class="btn btn-sm btn-ghost" href="/adm/followup/mensagens">Mensagens prontas</a></div>${composerData(list)}
${rows.length ? html`<ul class="fu-list">${rows.map((c) => html`<li class="card fu-item">
  <div class="fu-top"><div class="fu-who"><a href="/adm/empresas/${c.id}#followup"><strong>${c.name}</strong></a>
      <small class="muted">${c.owner_name || '—'} · ${c.whatsapp ? whatsapp.format(c.whatsapp) : 'sem WhatsApp'}</small></div>
    <div class="fu-tags">${c.due ? html`<span class="badge badge-bad">Retorno ${nextLabel(c.next_on)}</span>` : ''}${c.reason && c.inQueue ? html`<span class="badge badge-warn">${c.reason.label}</span>` : ''}${stageTag(c.stage)}</div></div>
  <p class="small muted fu-last">${c.lastNote ? html`Último registro: ${fmtDate(c.lastNote.created_at)}, ${CHANNELS[c.lastNote.channel]}${c.lastNote.body ? html` — ${c.lastNote.body}` : ''}` : 'Ninguém da equipe falou com esta loja ainda.'}${c.next_on && !c.due ? html`<br>Retorno marcado: <strong>${nextLabel(c.next_on)}</strong>` : ''}</p>
  <div class="fu-actions">${composer(c, list)}<details data-fu-registro><summary class="btn btn-ghost btn-sm">Registrar contato</summary>${noteForm(res, c, to(tab))}</details></div></li>`)}</ul>`
    : html`<section class="card">${emptyState(empty[0], empty[1])}</section>`}`, { active: '/adm/followup', adm: true });
}

/** Cartão na página da empresa. */
function companyCard(res, c) {
  const list = messages.list();
  return html`<section class="card" id="followup"><div class="row-between"><h2>Follow-up</h2>${stageTag(c.stage)}</div>
  <p class="small muted">${c.next_on ? html`Retorno marcado: <strong>${nextLabel(c.next_on)}</strong>. ` : 'Sem retorno marcado. '}${c.reason && c.inQueue ? `Motivo para falar: ${c.reason.label.toLowerCase()}.` : ''}</p>
  <div class="fu-actions">${composer(c, list)}</div>${composerData(list)}
  ${noteForm(res, c, `/adm/empresas/${c.id}#followup`)}
  ${c.notes.length ? html`<ul class="activity fu-history">${c.notes.map((n) => html`<li><span class="act-main"><strong>${CHANNELS[n.channel]} · ${STAGES[n.stage]}</strong>
    ${n.body ? html`<span class="fu-body">${n.body}</span>` : ''}<small>${fmtDate(n.created_at)} · ${n.staff_name}${n.next_on ? ` · retorno em ${day(n.next_on)}` : ''}</small></span></li>`)}</ul>` : ''}</section>`;
}

/** Mensagens prontas: criar, editar, apagar e voltar ao texto original. */
function messagesPage(req, res) {
  const fields = (m = {}) => html`${m.id && !m.own ? '' : html`<label>Nome<input name="title" required minlength="2" maxlength="${messages.TITLE_MAX}" value="${m.title || ''}" placeholder="Ex.: Convite para o plano anual"></label>`}
    <label>Texto<textarea name="text" required minlength="5" maxlength="${messages.TEXT_MAX}" rows="4" placeholder="Oi, {nome}! Aqui é da equipe ClubPay...">${m.text || ''}</textarea></label>`;
  return appPage(req, res, 'Mensagens prontas', html`
<p><a class="btn btn-ghost btn-sm" href="/adm/followup">← Follow-up</a></p>
<section class="card"><h2>Nova mensagem</h2>
  <p class="small muted">Escreva <strong>{nome}</strong> e <strong>{loja}</strong> onde devem entrar o primeiro nome da pessoa e o nome da loja.</p>
  <form method="post" action="/adm/followup/mensagens" class="form">${csrfField(res)}${fields()}<button class="btn btn-primary" type="submit">Criar mensagem</button></form></section>
<ul class="fu-list">${messages.list().map((m) => html`<li class="card fu-item"><details><summary class="fu-sum"><strong>${m.title}</strong> <span class="badge ${m.own ? 'badge-info' : 'badge-muted'}">${m.own ? 'Sua' : m.edited ? 'Editada' : 'Pronta'}</span><span class="small muted">${m.text}</span></summary>
  <form method="post" action="/adm/followup/mensagens" class="form fu-form">${csrfField(res)}<input type="hidden" name="id" value="${m.id}">${fields(m)}<button class="btn btn-primary btn-sm" type="submit">Salvar</button></form>
  ${m.own || m.edited ? html`<form method="post" action="/adm/followup/mensagens" class="fu-form">${csrfField(res)}<input type="hidden" name="id" value="${m.id}"><input type="hidden" name="remove" value="1">
    <button class="btn btn-ghost btn-sm" type="submit" data-confirm="${m.own ? `Apagar a mensagem ${m.title}?` : 'Voltar ao texto original?'}">${m.own ? 'Apagar' : 'Voltar ao texto original'}</button></form>` : ''}</details></li>`)}</ul>`, { active: '/adm/followup', adm: true });
}

module.exports = { page, companyCard, messagesPage };

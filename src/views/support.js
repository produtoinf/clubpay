'use strict';
const { html, fmtInt, fmtDate } = require('./html');
const { appPage } = require('./layout');
const { csrfField, emptyState } = require('./components');
const push = require('../services/push');
const whatsapp = require('../services/whatsapp');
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

// ---------------- Conversa (estilo WhatsApp) ----------------
const TZ = 'America/Sao_Paulo';
const toDate = (s) => new Date(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(s)) ? '' : 'Z'));
const dayKey = (d) => d.toLocaleDateString('pt-BR', { timeZone: TZ });
const hhmm = (d) => d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
function dayLabel(d, now = new Date()) {
  const k = dayKey(d);
  if (k === dayKey(now)) return 'Hoje';
  if (k === dayKey(new Date(now.getTime() - 86400000))) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: 'long', year: 'numeric' });
}
const SEND_ICON = html`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" fill="currentColor"/></svg>`;
const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

/**
 * Conversa do chamado no estilo WhatsApp: as mensagens de quem está vendo ficam à direita.
 * @param {object} o
 * @param {object} o.t        chamado com messages
 * @param {'owner'|'staff'} o.me  quem está vendo
 * @param {string} o.title    nome no topo da conversa
 * @param {*} o.subtitle      linha de baixo do topo
 * @param {*} o.badge         etiqueta da situação
 * @param {*} o.menu          ações extras no topo (encerrar, reabrir)
 * @param {string} o.action   URL do formulário de resposta
 * @param {*} o.csrf          campo CSRF
 * @param {*} [o.composeExtra] campos extras no envio (ex.: encerrar junto)
 */
function chat({ t, me, title, subtitle, badge, menu = '', action, csrf, composeExtra = '' }) {
  const items = [];
  let lastDay = '', lastAuthor = '';
  for (const m of t.messages) {
    const d = toDate(m.created_at);
    const k = dayKey(d);
    if (k !== lastDay) { items.push(html`<li class="chat-day"><span>${dayLabel(d)}</span></li>`); lastDay = k; lastAuthor = ''; }
    const mine = m.author_type === me;
    const who = `${m.author_type}:${m.author_name}`;
    const first = who !== lastAuthor;
    lastAuthor = who;
    items.push(html`<li class="bub ${mine ? 'is-me' : 'is-them'}${first ? ' is-first' : ''}">
      ${!mine && first ? html`<span class="bub-name">${m.author_name}</span>` : ''}<p>${m.body}</p><time datetime="${d.toISOString()}" title="${fmtDate(m.created_at)}">${hhmm(d)}</time></li>`);
  }
  const closed = t.status === 'closed';
  if (closed) items.push(html`<li class="chat-day chat-note"><span>Chamado encerrado · envie uma mensagem para reabrir</span></li>`);
  return html`<section class="chat" data-chat>
  <header class="chat-head">
    <span class="chat-ava" aria-hidden="true">${initial(title)}</span>
    <div class="chat-who"><strong>${title}</strong><small>${subtitle}</small></div>
    <div class="chat-tools"><span class="chat-badge" data-live>${badge}</span>${menu}</div>
  </header>
  <ol class="chat-body" data-chat-scroll data-live>${items}</ol>
  <form method="post" action="${action}" class="chat-compose" data-chat-form>${csrf}
    ${composeExtra}
    <label class="sr-only" for="chat-msg">Mensagem</label>
    <textarea id="chat-msg" name="body" required maxlength="${BODY_MAX}" rows="1" placeholder="${closed ? 'Escreva para reabrir o chamado' : 'Mensagem'}" data-chat-input></textarea>
    <button class="chat-send" type="submit" aria-label="Enviar mensagem" title="Enviar (Enter)">${SEND_ICON}</button>
  </form>
</section>`;
}

/** Convite para receber os avisos de chamado neste aparelho, mesmo com o site fechado (o script é o mesmo do cartão do cliente). */
function deviceBox(res, { area, personId, text }) {
  return html`<section class="card aviso-box" data-push="/${area}/avisos/aparelho" data-push-flag="${area}-${personId}" data-push-consent="1" data-push-key="${push.publicKey()}" hidden>${csrfField(res)}
  <div data-push-state="ask" hidden><p><strong>Receba o aviso neste aparelho</strong><br><span class="muted">${text}</span></p><button class="btn btn-primary" type="button" data-push-on>Ativar notificações</button><p class="small aviso-err" data-push-err hidden role="alert">Não deu para ativar agora. Tente de novo.</p></div>
  <div data-push-state="on" hidden><p><strong>Notificações ativadas neste aparelho.</strong><br><span class="muted">${text}</span></p><button class="btn btn-ghost btn-sm" type="button" data-aviso-off>Desativar</button></div>
  <div data-push-state="blocked" hidden><p><strong>As notificações estão bloqueadas neste navegador.</strong><br><span class="muted">Toque no cadeado ao lado do endereço do site, libere "Notificações" e recarregue a página.</span></p></div>
  <div data-push-state="ios" hidden><p><strong>Receba o aviso neste iPhone</strong><br><span class="muted">No Safari, toque em Compartilhar e em "Adicionar à Tela de Início". Abra o ClubPay pelo ícone novo, entre e volte nesta página para ativar.</span></p></div>
  <div data-push-state="other" hidden><p class="muted">Este navegador não recebe notificações. O aviso continua aparecendo no sino e no e-mail.</p></div>
  <button class="btn btn-ghost btn-sm aviso-som" type="button" data-aviso-som>Testar o som do aviso</button>
</section>`;
}

// ---------------- Painel do comércio ----------------
function whatsappBox(req, { number, hours }) {
  if (!number) return '';
  const text = `Olá! Sou da empresa ${req.user.company.name} e preciso de ajuda com o ClubPay.`;
  return html`<section class="card wa-sup"><div><h2>Fale com a gente no WhatsApp</h2>
    <p class="muted">${whatsapp.format(number)}${hours ? html` · ${hours}` : ''}</p></div>
  <a class="btn btn-primary" href="${whatsapp.link(number)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">Chamar no WhatsApp</a></section>`;
}

function ownerList(req, res, { tickets, wa }) {
  return appPage(req, res, 'Suporte', html`
${whatsappBox(req, wa)}
${req.session.readOnly ? '' : deviceBox(res, { area: 'app', personId: req.user.id, text: 'Quando o suporte responder, a notificação chega aqui mesmo com o site fechado.' })}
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
  <section class="card" data-live>
    <h2>Seus chamados</h2>
    ${tickets.length ? html`<ul class="activity ticket-list">${tickets.map((t) => html`<li><a class="act-main" href="/app/suporte/${t.id}">
      <strong>#${t.id} · ${t.subject}</strong><small>Atualizado em ${fmtDate(t.updated_at)} · ${fmtInt(t.messages)} ${t.messages === 1 ? 'mensagem' : 'mensagens'}</small></a>
      ${t.unread ? html`<span class="badge badge-new">Nova resposta</span>` : statusTag(t.status, OWNER_LABELS)}</li>`)}</ul>`
      : emptyState('Nenhum chamado ainda', 'Quando precisar de ajuda, abra um chamado nesta página.')}
  </section>
</div>`, { active: '/app/suporte' });
}

function ownerTicket(req, res, { t }) {
  const menu = t.status !== 'closed' ? html`<form method="post" action="/app/suporte/${t.id}/encerrar" class="chat-menu">${csrfField(res)}
    <button class="chat-link" type="submit" data-confirm="Encerrar este chamado? Você pode reabrir depois enviando uma nova mensagem.">Encerrar</button></form>` : '';
  return appPage(req, res, `Chamado #${t.id}`, html`
<p><a class="btn btn-ghost btn-sm" href="/app/suporte">← Todos os chamados</a></p>
${chat({
    t, me: 'owner', title: 'Suporte ClubPay', subtitle: html`#${t.id} · ${t.subject}`,
    badge: statusTag(t.status, OWNER_LABELS), menu, action: `/app/suporte/${t.id}/responder`, csrf: csrfField(res),
  })}`, { active: '/app/suporte' });
}

module.exports = { ownerList, ownerTicket, thread, chat, statusTag, deviceBox };

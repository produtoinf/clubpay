'use strict';
/**
 * Central de suporte: o comércio abre chamados no painel e a equipe ClubPay responde na área /adm.
 * Status: open (aguardando a equipe), answered (a equipe respondeu), closed (encerrado).
 */
const config = require('../config');
const dbm = require('../db');
const mailer = require('./mailer');
const push = require('./push');
const live = require('./live');
const { DomainError } = require('./loyalty');

const db = () => dbm.get();
const STATUS_LABELS = { open: 'Aguardando suporte', answered: 'Respondido', closed: 'Encerrado' };
const SUBJECT_MAX = 120;
const BODY_MAX = 4000;


function cleanSubject(v) {
  const s = String(v || '').replace(/\s+/g, ' ').trim().slice(0, SUBJECT_MAX);
  if (s.length < 3) throw new DomainError('Escreva um assunto com pelo menos 3 letras.');
  return s;
}
/** Abrir chamado pede um pouco de detalhe; respostas na conversa podem ser curtas ("ok", "obrigado"). */
function cleanBody(v, min = 5) {
  const s = String(v || '').replace(/\r\n/g, '\n').trim().slice(0, BODY_MAX);
  if (s.length < min) throw new DomainError(min > 1 ? 'Escreva a mensagem com um pouco mais de detalhe.' : 'Escreva a mensagem.');
  return s;
}

function addMessage(ticketId, { authorType, user, body }) {
  db().prepare(`INSERT INTO support_messages (ticket_id, author_type, author_user_id, author_name, body) VALUES (?, ?, ?, ?, ?)`)
    .run(ticketId, authorType, user.id, authorType === 'staff' ? 'Equipe ClubPay' : user.name, body);
}

function createTicket(user, { subject, body }) {
  const s = cleanSubject(subject), b = cleanBody(body);
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  try {
    const id = Number(d.prepare('INSERT INTO support_tickets (company_id, user_id, subject) VALUES (?, ?, ?)').run(user.company_id, user.id, s).lastInsertRowid);
    addMessage(id, { authorType: 'owner', user, body: b });
    d.exec('COMMIT');
    notifyStaff(id, user, `Novo chamado: ${s}`, b, `Novo chamado de ${user.company.name}`, s);
    return id;
  } catch (e) { d.exec('ROLLBACK'); throw e; }
}

/** Chamados de uma empresa (mais recentes primeiro). */
function listForCompany(companyId) {
  return db().prepare(`SELECT t.*, (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id) AS messages,
      EXISTS (SELECT 1 FROM support_messages m WHERE m.ticket_id = t.id AND m.author_type = 'staff' AND m.id > t.owner_seen) AS unread
    FROM support_tickets t WHERE t.company_id = ? ORDER BY t.updated_at DESC, t.id DESC LIMIT 100`).all(companyId);
}

/** Um chamado com as mensagens. Com companyId, só encontra chamados daquela empresa. */
function getTicket(id, companyId = null) {
  const t = db().prepare(`SELECT t.*, c.name AS company_name, c.slug AS company_slug, c.whatsapp AS company_whatsapp, u.name AS user_name, u.email AS user_email
    FROM support_tickets t JOIN companies c ON c.id = t.company_id LEFT JOIN users u ON u.id = t.user_id
    WHERE t.id = ?`).get(Number(id) || 0);
  if (!t || (companyId != null && t.company_id !== companyId)) throw new DomainError('Chamado não encontrado.', 404);
  t.messages = db().prepare('SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY id').all(t.id);
  return t;
}

/** Resposta do comércio: reabre o chamado para a equipe. */
function ownerReply(user, ticketId, body) {
  const t = getTicket(ticketId, user.company_id);
  const b = cleanBody(body, 1);
  addMessage(t.id, { authorType: 'owner', user, body: b });
  db().prepare(`UPDATE support_tickets SET status = 'open', updated_at = datetime('now') WHERE id = ?`).run(t.id);
  notifyStaff(t.id, user, `Nova mensagem no chamado #${t.id}: ${t.subject}`, b, `${user.company.name} respondeu o chamado #${t.id}`, b);
  return t;
}

/** Resposta da equipe ClubPay: marca como respondido e avisa quem abriu. */
function staffReply(user, ticketId, body, { close = false } = {}) {
  const t = getTicket(ticketId);
  const b = cleanBody(body, 1);
  addMessage(t.id, { authorType: 'staff', user, body: b });
  db().prepare(`UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(close ? 'closed' : 'answered', t.id);
  changed(t.company_id);
  if (t.user_id) alertDevices(push.sendToUser(t.user_id, notification('Resposta do suporte ClubPay', b, `/app/suporte/${t.id}`)));
  if (t.user_email) {
    const link = `${config.baseUrl}/app/suporte/${t.id}`;
    mailer.send({
      to: t.user_email,
      subject: `Resposta do suporte ClubPay: ${t.subject}`,
      text: `Olá! A equipe ClubPay respondeu o seu chamado "${t.subject}".\n\n${b}\n\nVer e responder: ${link}`,
      htmlBody: `<p>Olá! A equipe ClubPay respondeu o seu chamado <strong>${esc(t.subject)}</strong>.</p><blockquote style="border-left:3px solid #ddd;margin:0;padding:4px 12px;white-space:pre-wrap">${esc(b)}</blockquote><p><a href="${esc(link)}">Ver e responder no painel</a></p>`,
    }).catch(() => {});
  }
  return t;
}

function setStatus(ticketId, status, companyId = null) {
  if (!STATUS_LABELS[status]) throw new DomainError('Situação inválida.');
  const t = getTicket(ticketId, companyId);
  db().prepare(`UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, t.id);
  changed(t.company_id);
  return t;
}

/** Fila da equipe: todos os chamados, filtráveis por situação. */
function listAll({ status = '' } = {}) {
  const where = STATUS_LABELS[status] ? 'WHERE t.status = ?' : '';
  const args = STATUS_LABELS[status] ? [status] : [];
  return db().prepare(`SELECT t.*, c.name AS company_name,
      (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id) AS messages
    FROM support_tickets t JOIN companies c ON c.id = t.company_id ${where}
    ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'answered' THEN 1 ELSE 2 END, t.updated_at DESC LIMIT 300`).all(...args);
}

function counts() {
  const out = { open: 0, answered: 0, closed: 0 };
  for (const r of db().prepare('SELECT status, COUNT(*) AS n FROM support_tickets GROUP BY status').all()) out[r.status] = r.n;
  return out;
}

/** Empresas cadastradas, para a equipe ClubPay. */
function companies() {
  return db().prepare(`SELECT c.id, c.name, c.slug, c.status, c.created_at, c.plan, c.plan_cycle, c.paid_until,
      (SELECT u.name FROM users u WHERE u.company_id = c.id AND u.role = 'owner' ORDER BY u.id LIMIT 1) AS owner_name,
      (SELECT u.email FROM users u WHERE u.company_id = c.id AND u.role = 'owner' ORDER BY u.id LIMIT 1) AS owner_email,
      (SELECT COUNT(*) FROM customers k WHERE k.company_id = c.id) AS customers,
      (SELECT COUNT(*) FROM support_tickets t WHERE t.company_id = c.id AND t.status = 'open') AS open_tickets
    FROM companies c ORDER BY c.id DESC LIMIT 1000`).all();
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// ---------- Avisos dentro do sistema (sino, aviso na tela) e no aparelho ----------
const short = (s) => { const v = String(s).replace(/\s+/g, ' ').trim(); return v.length > 140 ? `${v.slice(0, 139)}…` : v; };
const notification = (title, body, url) => ({ title, body: short(body), url, icon: '/static/app/icone-192.png', tag: url, renotify: true });
/** O aviso no aparelho é um extra: falhar nele nunca atrapalha o chamado. */
const alertDevices = (sending) => { sending.catch((e) => console.error('[suporte] aviso no aparelho:', e.message)); };

/** Telas abertas da equipe e da loja se atualizam na hora. */
const changed = (companyId) => { live.notify('adm'); live.notify(`app:${companyId}`); };

/** O comércio abriu a conversa: as respostas da equipe contam como lidas. */
function markSeen(ticket) {
  const last = ticket.messages.length ? ticket.messages[ticket.messages.length - 1].id : 0;
  const r = db().prepare('UPDATE support_tickets SET owner_seen = ? WHERE id = ? AND owner_seen < ?').run(last, ticket.id, last);
  if (r.changes) live.notify(`app:${ticket.company_id}`); // apaga o número nas outras abas
}

/** O que o sino da equipe mostra: chamados esperando resposta e a mensagem mais recente deles. */
function staffNotice() {
  const m = db().prepare(`SELECT m.id, m.ticket_id, t.subject, c.name AS company FROM support_messages m JOIN support_tickets t ON t.id = m.ticket_id JOIN companies c ON c.id = t.company_id
    WHERE t.status = 'open' AND m.author_type = 'owner' ORDER BY m.id DESC LIMIT 1`).get();
  return { n: counts().open, last: m ? m.id : 0, title: m ? `Chamado de ${m.company}` : '', body: m ? short(m.subject) : '', url: m ? `/adm/chamados/${m.ticket_id}` : '' };
}
/** O que o sino do comércio mostra: chamados com resposta da equipe ainda não lida. */
function ownerNotice(companyId) {
  const rows = db().prepare(`SELECT MAX(m.id) AS id, t.id AS ticket_id, t.subject FROM support_messages m JOIN support_tickets t ON t.id = m.ticket_id
    WHERE t.company_id = ? AND m.author_type = 'staff' AND m.id > t.owner_seen GROUP BY t.id ORDER BY id DESC`).all(companyId);
  const m = rows[0];
  return { n: rows.length, last: m ? m.id : 0, title: m ? 'O suporte respondeu você' : '', body: m ? short(m.subject) : '', url: m ? `/app/suporte/${m.ticket_id}` : '' };
}

function notifyStaff(ticketId, user, subject, body, title, line) {
  changed(user.company_id);
  alertDevices(push.sendToStaff(notification(title, line, `/adm/chamados/${ticketId}`)));
  if (!config.adminEmails.length) return;
  const link = `${config.baseUrl}${require('./admindoor').link(`/adm/chamados/${ticketId}`)}`;
  for (const to of config.adminEmails) {
    mailer.send({
      to, subject: `[Suporte] ${subject}`,
      text: `${user.company ? user.company.name : 'Empresa'} (${user.name}) escreveu:\n\n${body}\n\nResponder: ${link}`,
      htmlBody: `<p><strong>${esc(user.company ? user.company.name : 'Empresa')}</strong> (${esc(user.name)}) escreveu:</p><blockquote style="border-left:3px solid #ddd;margin:0;padding:4px 12px;white-space:pre-wrap">${esc(body)}</blockquote><p><a href="${esc(link)}">Responder na área adm</a></p>`,
    }).catch(() => {});
  }
}

module.exports = {
  STATUS_LABELS, SUBJECT_MAX, BODY_MAX,
  createTicket, listForCompany, getTicket, ownerReply, staffReply, setStatus, listAll, counts, companies, markSeen, staffNotice, ownerNotice,
};

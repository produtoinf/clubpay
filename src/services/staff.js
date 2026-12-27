'use strict';
/**
 * Equipe ClubPay (área /adm): login próprio, separado das contas dos comércios.
 *
 * Quem pode ser da equipe: só e-mails listados em ADMIN_EMAILS (no Render). Tirar o e-mail da lista corta o acesso.
 * Primeiro acesso e "esqueci a senha": a pessoa pede um link de uso único, enviado para o e-mail (vale 30 minutos).
 */
const config = require('../config');
const dbm = require('../db');
const sec = require('../security');
const mailer = require('./mailer');
const billing = require('./billing');
const { DomainError } = require('./loyalty');
const { html } = require('../views/html');

const db = () => dbm.get();
const COOKIE = config.isProd ? '__Host-clubpay_adm' : 'clubpay_adm';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const TOKEN_TTL_MS = 30 * 60 * 1000;
const VIEW_TTL_MS = 60 * 60 * 1000;

const allowed = (email) => config.adminEmails.includes(String(email || '').trim().toLowerCase());
const cookieAttrs = (maxAgeSec) => `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${config.isProd ? '; Secure' : ''}`;

// ---------------- Sessão ----------------
function loadStaff(req) {
  const sid = sec.parseCookies(req.headers.cookie)[COOKIE];
  if (!sid) return null;
  const row = db().prepare(`SELECT s.id_hash, s.csrf, s.expires_at, u.id, u.email, u.name, u.totp_secret IS NOT NULL AS twofactor
    FROM staff_sessions s JOIN staff_users u ON u.id = s.staff_id WHERE s.id_hash = ?`).get(sec.sha256(sid));
  if (!row) return null;
  if (row.expires_at < Date.now() || !allowed(row.email)) {
    db().prepare('DELETE FROM staff_sessions WHERE id_hash = ?').run(row.id_hash);
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, csrf: row.csrf, idHash: row.id_hash, twofactor: !!row.twofactor };
}

function openSession(res, req, staff) {
  const sid = sec.randomToken(32);
  db().prepare('DELETE FROM staff_sessions WHERE staff_id = ? AND expires_at < ?').run(staff.id, Date.now());
  db().prepare('INSERT INTO staff_sessions (id_hash, staff_id, csrf, ip, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(sec.sha256(sid), staff.id, sec.randomToken(24), req.ip || '', Date.now() + SESSION_TTL_MS);
  res.append('Set-Cookie', `${COOKIE}=${sid}; ${cookieAttrs(SESSION_TTL_MS / 1000)}`);
}

function closeSession(req, res) {
  const sid = sec.parseCookies(req.headers.cookie)[COOKIE];
  if (sid) db().prepare('DELETE FROM staff_sessions WHERE id_hash = ?').run(sec.sha256(sid));
  res.append('Set-Cookie', `${COOKIE}=; ${cookieAttrs(0)}`);
}

/** Confere e-mail e senha. Devolve a pessoa da equipe ou lança DomainError com mensagem genérica. */
function login(emailIn, password) {
  const email = String(emailIn || '').trim().toLowerCase().slice(0, 254);
  const fail = () => new DomainError('E-mail ou senha incorretos.', 401);
  const u = db().prepare('SELECT * FROM staff_users WHERE email = ?').get(email);
  if (!u || !u.password_hash || !allowed(email)) { sec.verifyPassword(String(password || ''), sec.DUMMY_HASH); throw fail(); }
  if (u.locked_until && billing.sqlDate(u.locked_until) > new Date()) {
    throw new DomainError('Acesso bloqueado por 15 minutos depois de várias tentativas erradas.', 429);
  }
  if (!sec.verifyPassword(String(password || ''), u.password_hash)) {
    const n = u.failed_logins + 1;
    db().prepare(`UPDATE staff_users SET failed_logins = ?, locked_until = CASE WHEN ? >= 5 THEN datetime('now', '+15 minutes') ELSE locked_until END WHERE id = ?`)
      .run(n >= 5 ? 0 : n, n, u.id);
    log({ email }, n >= 5 ? 'auth.locked' : 'auth.failed', null, null, null);
    throw fail();
  }
  db().prepare(`UPDATE staff_users SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`).run(u.id);
  return u;
}

// ---------------- Primeiro acesso / nova senha ----------------
/**
 * Envia o link para criar a senha. Responde igual exista ou não o e-mail (não revela quem é da equipe).
 * Sem e-mail configurado (Resend), o link vai para o log do servidor, que só o dono do Render vê.
 */
async function requestAccess(emailIn) {
  const email = String(emailIn || '').trim().toLowerCase().slice(0, 254);
  if (!allowed(email)) return;
  const token = sec.randomToken(32);
  db().prepare('DELETE FROM staff_tokens WHERE email = ? OR expires_at < ?').run(email, Date.now());
  db().prepare('INSERT INTO staff_tokens (token_hash, email, expires_at) VALUES (?, ?, ?)').run(sec.sha256(token), email, Date.now() + TOKEN_TTL_MS);
  const link = `${config.baseUrl}${require('./admindoor').link(`/adm/senha/${token}`)}`;
  log({ email }, 'auth.access_link', null, null, null);
  const sent = await mailer.send({
    to: email,
    subject: 'ClubPay adm: crie a sua senha',
    text: `Use este link para criar ou trocar a sua senha da área adm do ClubPay (vale 30 minutos, uma vez só):\n\n${link}\n\nSe não foi você que pediu, ignore este e-mail.`,
    htmlBody: `<p>Use o botão abaixo para criar ou trocar a sua senha da área adm do ClubPay. O link vale <strong>30 minutos</strong> e funciona uma vez só.</p><p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#ab561e;color:#fff;border-radius:8px;text-decoration:none">Criar minha senha</a></p><p style="color:#666;font-size:13px">Se não foi você que pediu, ignore este e-mail.</p>`,
  });
  // O link é uma senha de uso único: em produção nunca vai para o log, só para o e-mail.
  if (!sent) {
    if (config.isProd) console.warn(`[ClubPay] Link de acesso da área adm NÃO enviado para ${email}: confira RESEND_API_KEY e EMAIL_FROM.`);
    else console.warn(`[ClubPay] E-mail não configurado. Link de acesso da área adm para ${email}: ${link}`);
  }
}

function checkToken(token) {
  const row = db().prepare('SELECT * FROM staff_tokens WHERE token_hash = ?').get(sec.sha256(String(token || '')));
  if (!row || row.used_at || row.expires_at < Date.now() || !allowed(row.email)) {
    throw new DomainError('Este link expirou ou já foi usado. Peça um novo.', 400);
  }
  return row;
}

/** Define a senha usando o link. Cria a pessoa da equipe no primeiro acesso. */
function setPassword(token, { name, password, confirm }) {
  const row = checkToken(token);
  const err = sec.validatePasswordStrength(password);
  if (err) throw new DomainError(err);
  if (password !== confirm) throw new DomainError('A confirmação não bate com a senha.');
  const hash = sec.hashPassword(password);
  const existing = db().prepare('SELECT * FROM staff_users WHERE email = ?').get(row.email);
  let id;
  if (existing) {
    db().prepare('UPDATE staff_users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?').run(hash, existing.id);
    db().prepare('DELETE FROM staff_sessions WHERE staff_id = ?').run(existing.id);
    id = existing.id;
  } else {
    const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (n.length < 2) throw new DomainError('Escreva o seu nome.');
    id = Number(db().prepare('INSERT INTO staff_users (email, name, password_hash) VALUES (?, ?, ?)').run(row.email, n, hash).lastInsertRowid);
  }
  db().prepare(`UPDATE staff_tokens SET used_at = datetime('now') WHERE token_hash = ?`).run(row.token_hash);
  const staff = db().prepare('SELECT * FROM staff_users WHERE id = ?').get(id);
  log(staff, existing ? 'auth.password_reset' : 'auth.first_access', null, null, null);
  return staff;
}

const tokenIsNew = (token) => !db().prepare('SELECT 1 FROM staff_users WHERE email = ?').get(checkToken(token).email);

// ---------------- Registro de atividade da equipe ----------------
function log(staff, action, companyId, details, req) {
  db().prepare('INSERT INTO staff_audit (staff_id, staff_email, action, company_id, details, ip) VALUES (?, ?, ?, ?, ?, ?)')
    .run(staff && staff.id ? staff.id : null, staff ? staff.email : null, action, companyId || null, details ? JSON.stringify(details) : null, req ? req.ip || null : null);
}

function activity(limit = 300) {
  return db().prepare(`SELECT a.*, c.name AS company_name FROM staff_audit a LEFT JOIN companies c ON c.id = a.company_id
    ORDER BY a.id DESC LIMIT ?`).all(limit);
}

// ---------------- Números e listas ----------------
function stateOf(c, now = new Date()) {
  if (c.blocked) return 'blocked';
  return billing.status(c.id, now).state;
}

function overview() {
  const one = (sql) => db().prepare(sql).get().n;
  const companies = db().prepare('SELECT id, blocked FROM companies').all();
  const states = { trial: 0, active: 0, expired: 0, blocked: 0 };
  for (const c of companies) states[stateOf(c)]++;
  const signups = db().prepare(`SELECT date(created_at) AS day, COUNT(*) AS n FROM companies
    WHERE created_at >= datetime('now', '-30 days') GROUP BY day ORDER BY day`).all();
  return {
    companies: companies.length, states, signups,
    signups7: one(`SELECT COUNT(*) AS n FROM companies WHERE created_at >= datetime('now', '-7 days')`),
    users: one('SELECT COUNT(*) AS n FROM users'),
    customers: one('SELECT COUNT(*) AS n FROM customers'),
    cards: one(`SELECT COUNT(*) AS n FROM cards WHERE status != 'canceled'`),
    openTickets: one(`SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'`),
    revenueCents: one(`SELECT COALESCE(SUM(amount_cents), 0) AS n FROM billing_orders WHERE paid_at IS NOT NULL`),
    recent: db().prepare(`SELECT id, name, created_at FROM companies ORDER BY id DESC LIMIT 6`).all(),
    tickets: db().prepare(`SELECT t.id, t.subject, t.updated_at, c.name AS company_name FROM support_tickets t JOIN companies c ON c.id = t.company_id
      WHERE t.status = 'open' ORDER BY t.updated_at LIMIT 5`).all(),
    ...subscriptions(),
  };
}

/** Assinaturas pagas em vigor: receita mensal recorrente (anual conta 1/12), por plano. Cortesias à parte. */
function subscriptions(now = new Date()) {
  const rows = db().prepare(`SELECT id, plan, plan_cycle, paid_until, blocked FROM companies WHERE plan IS NOT NULL AND paid_until IS NOT NULL`).all();
  const byPlan = Object.fromEntries(Object.keys(billing.PLANS).map((k) => [k, { id: k, name: billing.PLANS[k].name, paying: 0, courtesy: 0, mrrCents: 0 }]));
  let mrrCents = 0, paying = 0, courtesy = 0;
  for (const r of rows) {
    const plan = billing.PLANS[r.plan];
    if (!plan || billing.sqlDate(r.paid_until) <= now) continue;
    if (r.plan_cycle === 'mensal' || r.plan_cycle === 'anual') {
      const m = r.plan_cycle === 'anual' ? Math.round(plan.yearly / 12) : plan.monthly;
      mrrCents += m; paying++; byPlan[r.plan].paying++; byPlan[r.plan].mrrCents += m;
    } else { courtesy++; byPlan[r.plan].courtesy++; }
  }
  return { mrrCents, paying, courtesy, plans: Object.values(byPlan) };
}

/** Dos comércios cadastrados no período, quantos já pagam um plano. */
function convertedBetween(from, to) {
  return db().prepare(`SELECT COUNT(*) AS n FROM companies WHERE date(created_at, '-3 hours') BETWEEN ? AND ?
    AND plan_cycle IN ('mensal', 'anual') AND paid_until > datetime('now')`).get(from, to).n;
}

const STATE_FILTERS = ['trial', 'active', 'expired', 'blocked'];
function companies({ q = '', state = '', noWhatsapp = false, id = null } = {}) {
  const term = String(q || '').trim().toLowerCase().slice(0, 80);
  const digits = /[a-z@]/.test(term) ? '' : term.replace(/\D/g, ''); // busca por telefone
  const rows = db().prepare(`SELECT c.id, c.name, c.slug, c.created_at, c.plan, c.plan_cycle, c.paid_until, c.blocked, c.whatsapp,
      (SELECT u.name FROM users u WHERE u.company_id = c.id AND u.role = 'owner' ORDER BY u.id LIMIT 1) AS owner_name,
      (SELECT u.email FROM users u WHERE u.company_id = c.id AND u.role = 'owner' ORDER BY u.id LIMIT 1) AS owner_email,
      (SELECT MAX(u.last_login_at) FROM users u WHERE u.company_id = c.id) AS last_login_at,
      (SELECT COUNT(*) FROM customers k WHERE k.company_id = c.id) AS customers,
      (SELECT COUNT(*) FROM support_tickets t WHERE t.company_id = c.id AND t.status = 'open') AS open_tickets
    FROM companies c
    WHERE (? IS NULL OR c.id = ?) AND (? = '' OR lower(c.name) LIKE ? OR lower(c.slug) LIKE ? OR (? != '' AND c.whatsapp LIKE ?) OR EXISTS (SELECT 1 FROM users u WHERE u.company_id = c.id AND (lower(u.email) LIKE ? OR lower(u.name) LIKE ?)))
    ORDER BY c.id DESC LIMIT 2000`).all(id, id, term, `%${term}%`, `%${term}%`, digits, `%${digits}%`, `%${term}%`, `%${term}%`).filter((r) => !noWhatsapp || !r.whatsapp);
  for (const r of rows) { r.billing = billing.status(r.id); r.state = r.blocked ? 'blocked' : r.billing.state; }
  return STATE_FILTERS.includes(state) ? rows.filter((r) => r.state === state) : rows;
}

function company(id) {
  const c = db().prepare('SELECT * FROM companies WHERE id = ?').get(Number(id) || 0);
  if (!c) throw new DomainError('Empresa não encontrada.', 404);
  c.billing = billing.status(c.id);
  c.state = c.blocked ? 'blocked' : c.billing.state;
  c.users = db().prepare('SELECT id, name, email, role, active, last_login_at, created_at FROM users WHERE company_id = ? ORDER BY (role = \'owner\') DESC, id').all(c.id);
  const n = (sql) => db().prepare(sql).get(c.id).n;
  c.counts = {
    customers: n('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?'),
    cards: n(`SELECT COUNT(*) AS n FROM cards WHERE company_id = ? AND status != 'canceled'`),
    transactions: n('SELECT COUNT(*) AS n FROM transactions WHERE company_id = ?'),
    campaigns: n('SELECT COUNT(*) AS n FROM campaigns WHERE company_id = ?'),
  };
  c.orders = db().prepare('SELECT * FROM billing_orders WHERE company_id = ? AND paid_at IS NOT NULL ORDER BY id DESC LIMIT 20').all(c.id);
  c.tickets = db().prepare('SELECT id, subject, status, updated_at FROM support_tickets WHERE company_id = ? ORDER BY id DESC LIMIT 20').all(c.id);
  c.history = db().prepare('SELECT * FROM staff_audit WHERE company_id = ? ORDER BY id DESC LIMIT 30').all(c.id);
  return c;
}

function users({ q = '' } = {}) {
  const term = String(q || '').trim().toLowerCase().slice(0, 80);
  return db().prepare(`SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at, c.id AS company_id, c.name AS company_name
    FROM users u JOIN companies c ON c.id = u.company_id
    WHERE (? = '' OR lower(u.name) LIKE ? OR lower(u.email) LIKE ? OR lower(c.name) LIKE ?)
    ORDER BY u.id DESC LIMIT 2000`).all(term, `%${term}%`, `%${term}%`, `%${term}%`);
}

// ---------------- Ações sobre uma empresa ----------------
const sqlTs = (d) => d.toISOString().replace('T', ' ').slice(0, 19);
function parseDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) throw new DomainError('Escolha uma data válida.');
  // Vale até o fim do dia escolhido, no horário de Brasília (UTC-3).
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 23 + 3, 59, 59));
  if (Number.isNaN(d.getTime()) || d <= new Date()) throw new DomainError('A data precisa ser depois de hoje.');
  if (d > new Date(Date.now() + 10 * 365 * 86400000)) throw new DomainError('Escolha uma data dentro dos próximos 10 anos.');
  return d;
}

function grantPlan(staff, req, companyId, { plan, until }) {
  const c = company(companyId);
  if (!billing.PLANS[plan]) throw new DomainError('Escolha um plano.');
  const d = parseDay(until);
  db().prepare(`UPDATE companies SET plan = ?, plan_cycle = 'cortesia', paid_until = ? WHERE id = ?`).run(plan, sqlTs(d), c.id);
  log(staff, 'company.plan_granted', c.id, { plan, until: sqlTs(d), before: { plan: c.plan, paid_until: c.paid_until } }, req);
}

function removePlan(staff, req, companyId) {
  const c = company(companyId);
  db().prepare('UPDATE companies SET plan = NULL, plan_cycle = NULL, paid_until = NULL WHERE id = ?').run(c.id);
  log(staff, 'company.plan_removed', c.id, { before: { plan: c.plan, paid_until: c.paid_until } }, req);
}

function extendTrial(staff, req, companyId, daysIn) {
  const c = company(companyId);
  const days = Math.trunc(Number(daysIn));
  if (!(days >= 1 && days <= 365)) throw new DomainError('Escolha de 1 a 365 dias.');
  const current = billing.trialEndOf(c);
  const from = current > new Date() ? current : new Date();
  const until = new Date(from.getTime() + days * 86400000);
  db().prepare('UPDATE companies SET trial_until = ? WHERE id = ?').run(sqlTs(until), c.id);
  log(staff, 'company.trial_extended', c.id, { days, until: sqlTs(until) }, req);
  return until;
}

function setBlocked(staff, req, companyId, blocked) {
  const c = company(companyId);
  db().prepare('UPDATE companies SET blocked = ? WHERE id = ?').run(blocked ? 1 : 0, c.id);
  // Bloquear desconecta todo mundo da empresa na hora.
  if (blocked) db().prepare('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id = ?)').run(c.id);
  log(staff, blocked ? 'company.blocked' : 'company.unblocked', c.id, null, req);
}

/** Abre o painel da empresa em modo somente leitura (sessão de 1 hora, marcada como da equipe). */
function viewAs(staff, req, res, companyId) {
  const c = company(companyId);
  const user = db().prepare(`SELECT * FROM users WHERE company_id = ? AND active = 1 ORDER BY (role = 'owner') DESC, (role = 'admin') DESC, id LIMIT 1`).get(c.id);
  if (!user) throw new DomainError('Esta empresa não tem nenhum usuário ativo para visualizar.');
  sec.createSession(res, user, req, { readOnly: true, staffId: staff.id, ttlMs: VIEW_TTL_MS });
  log(staff, 'company.viewed', c.id, null, req);
}

/**
 * A equipe define uma nova senha para uma pessoa da empresa (ex.: o dono esqueceu a senha).
 * Desconecta todos os aparelhos dessa pessoa, destrava o login e avisa por e-mail (sem a senha).
 * A senha nunca vai para o registro de atividade.
 */
function resetUserPassword(staff, req, companyId, userId, { password, confirm }) {
  const c = company(companyId);
  const u = db().prepare('SELECT id, name, email FROM users WHERE id = ? AND company_id = ?').get(Number(userId) || 0, c.id);
  if (!u) throw new DomainError('Pessoa não encontrada nesta empresa.', 404);
  const pw = String(password || '');
  if (pw !== String(confirm || '')) throw new DomainError('A confirmação não bate com a nova senha.');
  const err = sec.validatePasswordStrength(pw);
  if (err) throw new DomainError(err);
  db().prepare('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?').run(sec.hashPassword(pw), u.id);
  db().prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  log(staff, 'user.password_reset', c.id, { user: u.id, email: u.email }, req);
  const first = String(u.name || '').trim().split(/\s+/)[0] || 'Olá';
  mailer.send({
    to: u.email,
    subject: 'Sua senha do ClubPay foi alterada',
    text: `${first}, a equipe ClubPay definiu uma nova senha para o seu acesso ao painel de ${c.name}, a seu pedido.\n\n`
      + `Entre em ${config.baseUrl}/entrar com a senha que a equipe passou para você e troque por uma só sua em Minha conta.\n\n`
      + 'Se você não pediu isso, responda este e-mail ou abra um chamado no Suporte.',
    htmlBody: String(html`<p>${first}, a equipe ClubPay definiu uma nova senha para o seu acesso ao painel de <strong>${c.name}</strong>, a seu pedido.</p>
<p>Entre em <a href="${config.baseUrl}/entrar">${config.baseUrl}/entrar</a> com a senha que a equipe passou para você e troque por uma só sua em <strong>Minha conta</strong>.</p>
<p>Se você não pediu isso, abra um chamado no Suporte.</p>`),
  }).catch(() => {});
  return u;
}

module.exports = {
  COOKIE, allowed, loadStaff, openSession, closeSession, login, requestAccess, checkToken, tokenIsNew, setPassword,
  log, activity, overview, subscriptions, convertedBetween, companies, company, users, grantPlan, removePlan, extendTrial, setBlocked, viewAs, resetUserPassword, STATE_FILTERS,
};

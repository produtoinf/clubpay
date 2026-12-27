'use strict';
/**
 * Verificação em duas etapas da equipe (/adm): código de 6 números do aplicativo autenticador (TOTP, RFC 6238)
 * ou um dos códigos de reserva. Vale também depois de "esqueci a senha": ter só o e-mail da pessoa não basta.
 */
const crypto = require('node:crypto');
const config = require('../config');
const dbm = require('../db');
const sec = require('../security');
const mailer = require('./mailer');
const settings = require('./settings');
const { DomainError } = require('./loyalty');

const db = () => dbm.get();
const COOKIE = config.isProd ? '__Host-clubpay_adm2' : 'clubpay_adm2';
const STEP_MS = 30 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // tempo para digitar o código depois da senha
const SETUP_TTL_MS = 15 * 60 * 1000;
const MAX_WRONG = 5, BACKUPS = 8;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// ---------------- TOTP ----------------
function toBase32(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; out += B32[(value >>> bits) & 31]; }
    value &= (1 << bits) - 1;
  }
  return bits ? out + B32[(value << (5 - bits)) & 31] : out;
}
function fromBase32(text) {
  let bits = 0, value = 0; const out = [];
  for (const ch of text) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >>> bits) & 255); value &= (1 << bits) - 1; }
  }
  return Buffer.from(out);
}
function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromBase32(secret)).update(msg).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
/** Passo de 30 s em que o código vale (aceita o relógio adiantado ou atrasado em um passo) ou null. Nunca aceita um passo já usado. */
function matchStep(secret, code, lastStep = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = Math.floor(now / STEP_MS);
  for (const step of [cur, cur - 1, cur + 1]) if (step > lastStep && sec.safeEqual(codeAt(secret, step), code)) return step;
  return null;
}

// ---------------- Pessoa da equipe ----------------
const row = (id) => db().prepare('SELECT * FROM staff_users WHERE id = ?').get(id);
const isOn = (id) => !!row(id)?.totp_secret;
const hashBackup = (id, code) => sec.sha256(`${id}:${code}`);
const audit = (u, action, req) => require('./staff').log(u, action, null, null, req);
const warn = (u, subject, text) => mailer.send({ to: u.email, subject, text, htmlBody: `<p>${text}</p>` }).catch(() => {});

function state(id) {
  const u = row(id);
  const pending = u.totp_pending && u.totp_pending_at > Date.now() - SETUP_TTL_MS ? u.totp_pending : null;
  return {
    on: !!u.totp_secret,
    backups: db().prepare('SELECT COUNT(*) AS n FROM staff_backup_codes WHERE staff_id = ?').get(id).n,
    pending, uri: pending && `otpauth://totp/${encodeURIComponent('ClubPay adm')}:${encodeURIComponent(u.email)}?secret=${pending}&issuer=${encodeURIComponent('ClubPay adm')}`,
  };
}

/** Confere o código do aplicativo ou de reserva e o gasta. Cinco erros travam os códigos por 15 minutos, mesmo que a senha seja digitada de novo. */
function spend(id, input, req) {
  const u = row(id);
  if (!u || !u.totp_secret) throw new DomainError('A verificação em duas etapas não está ligada.', 400);
  if (u.totp_locked_until > Date.now()) throw new DomainError('Muitos códigos errados. Espere 15 minutos e tente de novo.', 429);
  const code = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  const step = matchStep(u.totp_secret, code, u.totp_last_step);
  if (step) {
    db().prepare('UPDATE staff_users SET totp_last_step = ?, totp_failed = 0 WHERE id = ?').run(step, id);
    return;
  }
  if (db().prepare('DELETE FROM staff_backup_codes WHERE staff_id = ? AND code_hash = ?').run(id, hashBackup(id, code)).changes) {
    db().prepare('UPDATE staff_users SET totp_failed = 0 WHERE id = ?').run(id);
    audit(u, 'auth.2fa_backup', req);
    warn(u, 'ClubPay adm: código de reserva usado', 'Um código de reserva foi usado na sua conta da área adm do ClubPay. Se não foi você, troque a sua senha agora.');
    return;
  }
  const wrong = u.totp_failed + 1, lock = wrong >= MAX_WRONG;
  db().prepare('UPDATE staff_users SET totp_failed = ?, totp_locked_until = ? WHERE id = ?').run(lock ? 0 : wrong, lock ? Date.now() + 15 * 60 * 1000 : 0, id);
  audit(u, lock ? 'auth.2fa_locked' : 'auth.2fa_failed', req);
  if (lock) warn(u, 'ClubPay adm: vários códigos errados', 'Alguém passou pela etapa da senha na sua conta da área adm do ClubPay e errou o código 5 vezes. Se não foi você, troque a sua senha agora.');
  throw new DomainError('Código errado ou já usado. Confira o código que aparece agora no aplicativo.', 401);
}

function newBackups(id) {
  const codes = Array.from({ length: BACKUPS }, () => sec.humanCode(10));
  db().prepare('DELETE FROM staff_backup_codes WHERE staff_id = ?').run(id);
  const add = db().prepare('INSERT INTO staff_backup_codes (staff_id, code_hash) VALUES (?, ?)');
  for (const c of codes) add.run(id, hashBackup(id, c));
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

/** Começa a ativação (a rota já conferiu a senha). */
function start(id) {
  if (isOn(id)) throw new DomainError('A verificação em duas etapas já está ligada.');
  db().prepare('UPDATE staff_users SET totp_pending = ?, totp_pending_at = ? WHERE id = ?').run(toBase32(crypto.randomBytes(20)), Date.now(), id);
}
/** Confirma o primeiro código, liga a proteção, desconecta os outros aparelhos e devolve os códigos de reserva (mostrados uma vez). */
function confirm(staff, input, req) {
  const s = state(staff.id);
  if (s.on || !s.pending) throw new DomainError('Esta ativação expirou. Comece de novo.');
  const step = matchStep(s.pending, String(input || '').replace(/\D/g, ''));
  if (!step) throw new DomainError('Código errado. Confira o código que aparece agora no aplicativo.');
  db().prepare(`UPDATE staff_users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_step = ?, totp_failed = 0, totp_locked_until = 0 WHERE id = ?`).run(step, staff.id);
  db().prepare('DELETE FROM staff_sessions WHERE staff_id = ? AND id_hash != ?').run(staff.id, staff.idHash);
  audit(staff, 'auth.2fa_on', req);
  return newBackups(staff.id);
}
function renewBackups(staff, input, req) {
  spend(staff.id, input, req);
  audit(staff, 'auth.2fa_codes', req);
  return newBackups(staff.id);
}
function clear(id) {
  db().prepare('UPDATE staff_users SET totp_secret = NULL, totp_pending = NULL, totp_failed = 0, totp_locked_until = 0 WHERE id = ?').run(id);
  db().prepare('DELETE FROM staff_backup_codes WHERE staff_id = ?').run(id);
}
function disable(staff, input, req) {
  spend(staff.id, input, req);
  clear(staff.id);
  audit(staff, 'auth.2fa_off', req);
  warn(staff, 'ClubPay adm: duas etapas desligadas', 'A verificação em duas etapas da sua conta da área adm do ClubPay foi desligada. Se não foi você, troque a sua senha agora.');
}

/**
 * Emergência (perdeu o celular e os códigos): quem controla o servidor define ADMIN_2FA_RESET com o e-mail.
 * Cada valor vale uma vez só, então esquecer a variável lá não deixa a conta sem proteção. Para repetir: "email 2".
 */
function applyReset(u, req) {
  const value = config.admin2faReset;
  if (!value || value.split(/\s+/)[0] !== u.email || settings.read('admin_2fa_reset').used === value) return;
  settings.write('admin_2fa_reset', { used: value });
  clear(u.id);
  audit(u, 'auth.2fa_reset', req);
}

// ---------------- Entre a senha e o código ----------------
const cookieAttrs = (maxAge) => `Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${config.isProd ? '; Secure' : ''}`;
function openChallenge(res, id) {
  const token = sec.randomToken(32);
  db().prepare('DELETE FROM staff_challenges WHERE expires_at < ?').run(Date.now());
  db().prepare('INSERT INTO staff_challenges (id_hash, staff_id, expires_at) VALUES (?, ?, ?)').run(sec.sha256(token), id, Date.now() + CHALLENGE_TTL_MS);
  res.append('Set-Cookie', `${COOKIE}=${token}; ${cookieAttrs(CHALLENGE_TTL_MS / 1000)}`);
}
/** Quem já acertou a senha e falta digitar o código, ou null. */
function challenged(req) {
  const token = sec.parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const c = db().prepare('SELECT staff_id FROM staff_challenges WHERE id_hash = ? AND expires_at >= ?').get(sec.sha256(token), Date.now());
  const u = c && row(c.staff_id);
  return u && config.adminEmails.includes(u.email) ? u : null;
}
function closeChallenge(res, id) {
  db().prepare('DELETE FROM staff_challenges WHERE staff_id = ?').run(id);
  res.append('Set-Cookie', `${COOKIE}=; ${cookieAttrs(0)}`);
}

module.exports = { isOn, state, spend, start, confirm, renewBackups, disable, applyReset, openChallenge, challenged, closeChallenge, codeAt, matchStep, STEP_MS };

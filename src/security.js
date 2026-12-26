'use strict';
const crypto = require('node:crypto');
const config = require('./config');
const dbm = require('./db');

// ---------- Senhas (scrypt) ----------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  try {
    const [alg, N, r, p, saltB64, hashB64] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(N), r: Number(r), p: Number(p),
    });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

// Hash fixo usado para gastar o mesmo tempo quando o e-mail não existe (evita enumeração por tempo).
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

function validatePasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'A senha deve ter pelo menos 10 caracteres.';
  if (pw.length > 200) return 'Senha muito longa.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use letras e números na senha.';
  return null;
}

// ---------- Tokens ----------
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

// Códigos legíveis sem caracteres ambíguos (0/O, 1/I/L).
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function humanCode(len = 8) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

// ---------- Sessões ----------
const SESSION_COOKIE = config.isProd ? '__Host-clubpay_sid' : 'clubpay_sid';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
// Mesmo em uso contínuo, a sessão termina depois de 7 dias e pede login de novo.
const SESSION_MAX_DAYS = 7;

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(part.slice(idx + 1).trim()); } catch { /* ignora cookie malformado */ }
  }
  return out;
}

function cookieAttrs(maxAgeSec) {
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${config.isProd ? '; Secure' : ''}`;
}

/** Abre uma sessão do painel. `readOnly`/`staffId`: visualização aberta pela equipe ClubPay. */
function createSession(res, user, req, { readOnly = false, staffId = null, ttlMs = SESSION_TTL_MS } = {}) {
  const db = dbm.get();
  const sid = randomToken(32);
  db.prepare(`INSERT INTO sessions (id_hash, user_id, csrf, ip, user_agent, expires_at, read_only, staff_id) VALUES (?,?,?,?,?,?,?,?)`)
    .run(sha256(sid), user.id, randomToken(24), req.ip || '', String(req.get('user-agent') || '').slice(0, 200), Date.now() + ttlMs, readOnly ? 1 : 0, staffId);
  res.append('Set-Cookie', `${SESSION_COOKIE}=${sid}; ${cookieAttrs(Math.floor(ttlMs / 1000))}`);
}

function destroySession(req, res) {
  const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (sid) dbm.get().prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256(sid));
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttrs(0)}`);
}

/** Carrega req.user e req.session se houver sessão válida. */
function loadSession(req, res, next) {
  const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!sid) return next();
  const db = dbm.get();
  const row = db.prepare(`
    SELECT s.id_hash, s.csrf, s.expires_at, s.read_only, s.staff_id, u.id, u.company_id, u.name, u.email, u.role, u.permissions, u.active,
           c.name AS company_name, c.slug AS company_slug, c.status AS company_status, c.blocked AS company_blocked, c.whatsapp AS company_whatsapp,
           (julianday('now') - julianday(s.created_at)) > ${SESSION_MAX_DAYS} AS too_old
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN companies c ON c.id = u.company_id
    WHERE s.id_hash = ?`).get(sha256(sid));
  if (!row || row.expires_at < Date.now() || row.too_old || !row.active || row.company_status !== 'active' || (row.company_blocked && !row.read_only)) {
    if (row) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(row.id_hash);
    return next();
  }
  // expiração deslizante (atualiza no máximo a cada 5 min)
  // O sino pergunta sozinho: isso não é uso, então não prolonga o login.
  if (!row.read_only && !['/app/avisos', '/app/avisos/vivo'].includes(req.path) && row.expires_at - Date.now() < SESSION_TTL_MS - 5 * 60 * 1000) {
    db.prepare('UPDATE sessions SET expires_at = ? WHERE id_hash = ?').run(Date.now() + SESSION_TTL_MS, row.id_hash);
  }
  req.session = { csrf: row.csrf, idHash: row.id_hash, readOnly: !!row.read_only, staffId: row.staff_id || null };
  req.user = {
    id: row.id, company_id: row.company_id, name: row.name, email: row.email, role: row.role,
    permissions: new Set(effectivePermissions(row.role, row.permissions)),
    company: { id: row.company_id, name: row.company_name, slug: row.company_slug, whatsapp: row.company_whatsapp || '' },
  };
  next();
}

// ---------- CSRF ----------
// Visitantes sem sessão recebem um token em cookie próprio (double submit); usuários logados usam o da sessão.
const CSRF_COOKIE = 'clubpay_csrf';

function ensureCsrf(req, res, next) {
  if (req.session) {
    res.locals.csrf = req.session.csrf;
  } else {
    let token = parseCookies(req.headers.cookie)[CSRF_COOKIE];
    if (!token || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
      token = randomToken(24);
      res.append('Set-Cookie', `${CSRF_COOKIE}=${token}; ${cookieAttrs(4 * 3600)}`);
    }
    res.locals.csrf = token;
  }
  next();
}

function verifyCsrf(req, res, next) {
  if (req.method !== 'POST') return next();
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token') || '';
  const expected = req.session ? req.session.csrf : parseCookies(req.headers.cookie)[CSRF_COOKIE];
  if (!expected || !sent || !safeEqual(sent, expected)) {
    return res.status(403).send('Sessão expirada ou requisição inválida (CSRF). Volte e tente novamente.');
  }
  next();
}

// ---------- Rate limit (memória, por processo) ----------
function rateLimit({ windowMs, max, key = (req) => req.ip, message = 'Muitas tentativas. Aguarde alguns minutos.' }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    let entry = hits.get(k);
    if (!entry || entry.reset < now) { entry = { count: 0, reset: now + windowMs }; hits.set(k, entry); }
    entry.count++;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.reset - now) / 1000));
      return res.status(429).send(message);
    }
    next();
  };
}

// ---------- Cabeçalhos ----------
function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "form-action 'self' https://pay.google.com https://checkout.infinitepay.io https://checkout.infinitepay.com.br",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Localização liberada só na página do programa (botão "Usar minha localização" do aviso perto da loja)
  const geo = req.path === '/app/programa' ? 'geolocation=(self)' : 'geolocation=()';
  res.setHeader('Permissions-Policy', `camera=(self), ${geo}, microphone=()`);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  // Páginas com dados da empresa, da equipe ou do cliente não ficam guardadas no navegador nem em proxies.
  if (/^\/(app|adm|cartao)(\/|$)/.test(req.path)) res.setHeader('Cache-Control', 'no-store');
  if (config.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

/**
 * Endereço de volta seguro: só aceita a página anterior (Referer) se ela for deste mesmo site e, se pedido,
 * deste caminho. Comparar a origem evita que "https://site.com.evil.com" passe por "começa com https://site.com".
 */
function safeBack(req, fallback, prefix = '/') {
  const ref = req.get('referer');
  if (!ref) return fallback;
  try {
    const u = new URL(ref);
    if (u.origin !== new URL(config.baseUrl).origin && u.host !== req.get('host')) return fallback;
    if (!u.pathname.startsWith(prefix)) return fallback;
    return u.pathname + u.search + u.hash;
  } catch { return fallback; }
}

// ---------- Permissões ----------
const PERMISSIONS = {
  'customers.view': 'Ver clientes e cartões',
  'customers.edit': 'Cadastrar e editar clientes',
  'cards.manage': 'Emitir, suspender e cancelar cartões',
  'transactions.earn': 'Registrar compras (acumular pontos)',
  'transactions.redeem': 'Validar resgates de recompensas',
  'transactions.adjust': 'Ajustar pontos manualmente',
  'program.edit': 'Editar programa e recompensas',
  'reports.view': 'Ver relatórios',
  'reports.export': 'Exportar dados (CSV)',
  'notifications.send': 'Enviar campanhas e notificações',
  'users.manage': 'Gerenciar equipe e permissões',
  'audit.view': 'Ver registros de auditoria',
  'billing.manage': 'Pagar e trocar o plano da assinatura',
};
const ALL_PERMISSIONS = Object.keys(PERMISSIONS);
const ROLE_DEFAULTS = {
  owner: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS.filter((p) => p !== 'users.manage' && p !== 'billing.manage'),
  staff: ['customers.view', 'customers.edit', 'transactions.earn', 'transactions.redeem'],
};
const ROLE_LABELS = { owner: 'Proprietário', admin: 'Administrador', staff: 'Funcionário' };

function effectivePermissions(role, permissionsJson) {
  if (role === 'owner') return ALL_PERMISSIONS;
  try {
    const list = JSON.parse(permissionsJson || '[]');
    return Array.isArray(list) ? list.filter((p) => PERMISSIONS[p]) : [];
  } catch { return []; }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.redirect(`/entrar?next=${encodeURIComponent(req.originalUrl)}`);
  next();
}

function requirePerm(...perms) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/entrar');
    if (!perms.every((p) => req.user.permissions.has(p))) {
      const err = new Error('Você não tem permissão para acessar esta área. Peça acesso a um administrador.');
      err.status = 403;
      return next(err);
    }
    next();
  };
}

// ---------- Auditoria ----------
function audit(req, action, entity = null, entityId = null, details = null, companyId = undefined) {
  dbm.get().prepare(`INSERT INTO audit_logs (company_id, user_id, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?,?)`).run(
    companyId !== undefined ? companyId : (req.user ? req.user.company_id : null),
    req.user ? req.user.id : null,
    action, entity, entityId == null ? null : String(entityId),
    details ? JSON.stringify(details) : null,
    req.ip || null,
  );
}

module.exports = {
  hashPassword, verifyPassword, DUMMY_HASH, validatePasswordStrength, cookieAttrs, SESSION_COOKIE,
  randomToken, sha256, safeEqual, humanCode,
  createSession, destroySession, loadSession, parseCookies,
  ensureCsrf, verifyCsrf, rateLimit, securityHeaders, safeBack,
  PERMISSIONS, ALL_PERMISSIONS, ROLE_DEFAULTS, ROLE_LABELS, effectivePermissions, requireAuth, requirePerm,
  audit,
};

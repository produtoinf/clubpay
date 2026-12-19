'use strict';
const { EventEmitter } = require('node:events');
const dbm = require('../db');
const sec = require('../security');

/** Erro de regra de negócio com mensagem segura para exibir ao usuário. */
class DomainError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; this.expose = true; }
}

/** Emite 'card:changed' ({ cardId, message? }) para sincronizar as carteiras digitais. */
const events = new EventEmitter();

const REDEMPTION_TTL_MS = 10 * 60 * 1000;
const db = () => dbm.get();

function slugify(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'empresa';
}

function clean(s, max = 200) { return String(s ?? '').trim().slice(0, max); }
function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254; }
function isHexColor(s) { return /^#[0-9A-Fa-f]{6}$/.test(s); }
function toInt(v, { min = -Infinity, max = Infinity, name = 'valor' } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new DomainError(`${name} inválido.`);
  return n;
}
/** "1.234,56" | "1234.56" | "50" -> centavos */
function parseMoneyToCents(v) {
  let s = String(v ?? '').trim().replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new DomainError('Valor da compra inválido. Use, por exemplo, 49,90.');
  const cents = Math.round(Number(s) * 100);
  if (cents <= 0 || cents > 100_000_000) throw new DomainError('Valor da compra fora do limite permitido.');
  return cents;
}

// ---------------- Empresas ----------------
async function createCompany({ companyName, ownerName, email, password }) {
  companyName = clean(companyName, 80);
  ownerName = clean(ownerName, 80);
  email = clean(email, 254).toLowerCase();
  if (companyName.length < 2) throw new DomainError('Informe o nome da empresa.');
  if (ownerName.length < 2) throw new DomainError('Informe seu nome.');
  if (!isEmail(email)) throw new DomainError('Informe um e-mail válido.');
  const pwErr = sec.validatePasswordStrength(password);
  if (pwErr) throw new DomainError(pwErr);
  if ((await db().prepare('SELECT 1 FROM users WHERE email = ?').get(email))) {
    throw new DomainError('Já existe uma conta com este e-mail. Use “Entrar”.');
  }
  const passwordHash = sec.hashPassword(password);
  let slug = slugify(companyName);
  while ((await db().prepare('SELECT 1 FROM companies WHERE slug = ?').get(slug))) {
    slug = `${slugify(companyName).slice(0, 33)}-${sec.humanCode(5).toLowerCase()}`;
  }
  // Tudo ou nada: empresa, programa e dono são criados no mesmo batch (last_insert_rowid() liga os registros).
  let rs;
  try {
    rs = await db().batch([
      ['INSERT INTO companies (name, slug) VALUES (?, ?)', companyName, slug],
      ['INSERT INTO programs (company_id, name, terms) VALUES (last_insert_rowid(), ?, ?)',
        `Clube ${companyName}`.slice(0, 60), 'Pontos são pessoais e intransferíveis. Recompensas sujeitas à disponibilidade.'],
      [`INSERT INTO users (company_id, name, email, password_hash, role, permissions)
        SELECT id, ?, ?, ?, 'owner', '[]' FROM companies WHERE slug = ?`, ownerName, email, passwordHash, slug],
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: users\.email/i.test(String(e.message))) throw new DomainError('Já existe uma conta com este e-mail. Use “Entrar”.');
    throw e;
  }
  const companyId = rs[0].lastId;
  const userId = rs[2].lastId;
  return { companyId, userId, slug };
}

async function getCompanyBySlug(slug) {
  return (await db().prepare(`SELECT * FROM companies WHERE slug = ? AND status = 'active'`).get(String(slug)));
}

// ---------------- Programa e recompensas ----------------
/** Unidade do programa: pontos (proporcional ao valor) ou selos (por compra). */
const UNITS = {
  points: { mode: 'points', one: 'ponto', many: 'pontos', short: 'pts', upper: 'PONTOS', title: 'Pontos' },
  stamps: { mode: 'stamps', one: 'selo', many: 'selos', short: 'selos', upper: 'SELOS', title: 'Selos' },
};
function unitOf(program) { return UNITS[program?.loyalty_mode] || UNITS.points; }
/** "1 selo", "3 selos", "120 pontos". */
function qty(n, program) {
  const u = unitOf(program);
  return `${Number(n).toLocaleString('pt-BR')} ${Math.abs(n) === 1 ? u.one : u.many}`;
}

/** Cartela em texto para as carteiras: "●●●●○○○○○○" (só no modo selos, até 20 casas). */
function stampBar(program, balance, goal) {
  if (program?.loyalty_mode !== 'stamps' || !(goal > 0 && goal <= 20)) return null;
  const on = Math.min(balance, goal);
  return '●'.repeat(on) + '○'.repeat(goal - on);
}

async function getProgram(companyId) {
  return (await db().prepare('SELECT * FROM programs WHERE company_id = ?').get(companyId));
}

async function updateProgram(companyId, input) {
  const name = clean(input.name, 60);
  if (name.length < 2) throw new DomainError('Informe o nome do programa.');
  for (const k of ['bg_color', 'fg_color', 'label_color']) {
    if (!isHexColor(input[k])) throw new DomainError('Cores devem estar no formato #RRGGBB.');
  }
  const current = (await getProgram(companyId));
  const mode = input.loyalty_mode === undefined ? current.loyalty_mode : input.loyalty_mode;
  if (!UNITS[mode]) throw new DomainError('Tipo de programa inválido.');
  if (mode !== current.loyalty_mode) {
    // Pontos e selos não têm conversão: trocar com saldos abertos daria (ou tiraria) recompensas indevidas.
    const open = (await db().prepare(`SELECT COUNT(*) AS n FROM cards WHERE company_id = ? AND status != 'canceled' AND points_balance > 0`).get(companyId)).n;
    if (open) {
      throw new DomainError(`Não é possível trocar entre pontos e selos com saldos em aberto (${open} cartão(ões) com saldo). `
        + 'Aguarde os resgates ou zere os saldos com ajustes manuais antes da troca.');
    }
  }
  let ppr = Number(String(input.points_per_real ?? '').replace(',', '.'));
  if (mode === 'stamps' && !(ppr > 0 && ppr <= 100)) ppr = current.points_per_real; // campo oculto no modo selos
  if (!(ppr > 0 && ppr <= 100)) throw new DomainError('Pontos por real deve ser entre 0,01 e 100.');
  const spp = mode === 'stamps'
    ? toInt(input.stamps_per_purchase || 1, { min: 1, max: 10, name: 'Selos por compra' })
    : current.stamps_per_purchase;
  const fields = {
    name,
    bg_color: input.bg_color, fg_color: input.fg_color, label_color: input.label_color,
    loyalty_mode: mode,
    stamps_per_purchase: spp,
    points_per_real: Math.round(ppr * 100) / 100,
    min_purchase_cents: input.min_purchase ? parseMoneyToCents(input.min_purchase) : 0,
    welcome_points: toInt(input.welcome_points || 0, { min: 0, max: 100000, name: 'Bônus de boas-vindas' }),
    max_points_per_purchase: toInt(input.max_points_per_purchase, { min: 1, max: 1_000_000, name: 'Limite de pontos por compra' }),
    max_purchases_per_day: toInt(input.max_purchases_per_day, { min: 1, max: 1000, name: 'Limite de compras por dia' }),
    terms: clean(input.terms, 2000),
  };
  if (mode === 'stamps' && fields.stamps_per_purchase > fields.max_points_per_purchase) {
    throw new DomainError('Selos por compra não pode passar do limite por compra.');
  }
  (await db().prepare(`UPDATE programs SET name=?, bg_color=?, fg_color=?, label_color=?, loyalty_mode=?, stamps_per_purchase=?, points_per_real=?, min_purchase_cents=?,
     welcome_points=?, max_points_per_purchase=?, max_purchases_per_day=?, terms=?, updated_at=datetime('now') WHERE company_id=?`)
    .run(fields.name, fields.bg_color, fields.fg_color, fields.label_color, fields.loyalty_mode, fields.stamps_per_purchase, fields.points_per_real, fields.min_purchase_cents,
      fields.welcome_points, fields.max_points_per_purchase, fields.max_purchases_per_day, fields.terms, companyId));
  (await touchAllCards(companyId));
  return fields;
}

/** Valida um PNG (assinatura + dimensões) e grava como logotipo. */
async function setLogo(companyId, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || buffer.length > 512 * 1024) {
    throw new DomainError('O logotipo deve ser um PNG de até 512 KB.');
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(sig) || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new DomainError('Arquivo inválido: envie uma imagem PNG.');
  }
  const w = buffer.readUInt32BE(16), h = buffer.readUInt32BE(20);
  if (w < 29 || h < 29 || w > 2000 || h > 2000) throw new DomainError('O logotipo deve ter entre 29 e 2000 pixels de lado.');
  (await db().prepare(`UPDATE programs SET logo_png = ?, updated_at = datetime('now') WHERE company_id = ?`).run(buffer, companyId));
  (await touchAllCards(companyId));
}

async function setNews(companyId, text) {
  (await db().prepare(`UPDATE programs SET news = ? WHERE company_id = ?`).run(clean(text, 300), companyId));
}

async function listRewards(companyId, { onlyActive = false } = {}) {
  return (await db().prepare(`SELECT * FROM rewards WHERE company_id = ? ${onlyActive ? 'AND active = 1' : ''} ORDER BY points_cost, id`).all(companyId));
}

async function saveReward(companyId, input, rewardId = null) {
  const name = clean(input.name, 60);
  if (name.length < 2) throw new DomainError('Informe o nome da recompensa.');
  const cost = toInt(input.points_cost, { min: 1, max: 10_000_000, name: 'Custo em pontos' });
  const stock = input.stock === '' || input.stock == null ? null : toInt(input.stock, { min: 0, max: 10_000_000, name: 'Estoque' });
  const active = input.active ? 1 : 0;
  const description = clean(input.description, 300);
  if (rewardId) {
    const r = (await db().prepare(`UPDATE rewards SET name=?, description=?, points_cost=?, stock=?, active=? WHERE id=? AND company_id=?`)
      .run(name, description, cost, stock, active, rewardId, companyId));
    if (!r.changes) throw new DomainError('Recompensa não encontrada.', 404);
  } else {
    rewardId = Number((await db().prepare(`INSERT INTO rewards (company_id, name, description, points_cost, stock, active) VALUES (?,?,?,?,?,?)`)
      .run(companyId, name, description, cost, stock, active)).lastInsertRowid);
  }
  (await touchAllCards(companyId));
  return rewardId;
}

// ---------------- Clientes e cartões ----------------
function newCardTokens() {
  return {
    serial: sec.humanCode(12),
    public_token: sec.randomToken(32),
    auth_token: sec.randomToken(24), // >= 16 caracteres, exigido pelo PassKit
  };
}

async function createCustomerWithCard(companyId, input, { userId = null } = {}) {
  const name = clean(input.name, 80);
  const email = clean(input.email, 254).toLowerCase() || null;
  const phone = clean(input.phone, 30).replace(/[^\d+()\s-]/g, '') || null;
  if (name.length < 2) throw new DomainError('Informe o nome.');
  if (email && !isEmail(email)) throw new DomainError('E-mail inválido.');
  if (!email && !phone) throw new DomainError('Informe e-mail ou telefone.');
  const consent = input.marketing_consent ? 1 : 0;
  const birth = parseBirthday(input.birth_day, input.birth_month);
  await require('./billing').assertCanAddCustomer(companyId);
  if (email && (await db().prepare('SELECT 1 FROM customers WHERE company_id = ? AND email = ?').get(companyId, email))) {
    throw new DomainError('Já existe um cliente com este e-mail neste programa.', 409);
  }
  const program = await getProgram(companyId);
  const t = newCardTokens();
  const welcome = program.welcome_points > 0 ? program.welcome_points : 0;
  const stmts = [
    [`INSERT INTO customers (company_id, name, email, phone, marketing_consent, birth_day, birth_month) VALUES (?,?,?,?,?,?,?)`,
      companyId, name, email, phone, consent, birth.day, birth.month],
    [`INSERT INTO cards (company_id, customer_id, serial, public_token, auth_token, points_balance, lifetime_points, updated_at)
      VALUES (?, last_insert_rowid(), ?, ?, ?, ?, ?, ?)`, companyId, t.serial, t.public_token, t.auth_token, welcome, welcome, nowSec()],
  ];
  if (welcome) {
    stmts.push([`INSERT INTO transactions (company_id, card_id, type, points, user_id, note)
      SELECT company_id, id, 'welcome', ?, ?, 'Bônus de boas-vindas' FROM cards WHERE serial = ?`, welcome, userId, t.serial]);
  }
  let rs;
  try { rs = await db().batch(stmts); } catch (e) {
    if (/UNIQUE constraint failed: customers\./i.test(String(e.message))) throw new DomainError('Já existe um cliente com este e-mail neste programa.', 409);
    throw e;
  }
  return { customerId: rs[0].lastId, cardId: rs[1].lastId, ...t };
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** Aniversário opcional (dia e mês, sem ano). Os dois juntos ou nenhum. */
function parseBirthday(dayIn, monthIn) {
  const d = String(dayIn ?? '').trim(), m = String(monthIn ?? '').trim();
  if (!d && !m) return { day: null, month: null };
  const day = Number(d), month = Number(m);
  if (!Number.isInteger(day) || !Number.isInteger(month) || month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) {
    throw new DomainError('Aniversário inválido: escolha o dia e o mês.');
  }
  return { day, month };
}

/** Liga ou desliga os avisos de presentes e novidades, pelo próprio cliente (link do cartão). */
async function setMarketingConsentByToken(token, on) {
  const row = (await db().prepare('SELECT customer_id, company_id FROM cards WHERE public_token = ?').get(String(token || '')));
  if (!row) throw new DomainError('Cartão não encontrado.', 404);
  (await db().prepare('UPDATE customers SET marketing_consent = ? WHERE id = ? AND company_id = ?').run(on ? 1 : 0, row.customer_id, row.company_id));
  return row;
}

/** Cartão ativo de um cliente pelo e-mail (para reenviar o link ao próprio dono do e-mail). */
async function findActiveCardByEmail(companyId, email) {
  return (await db().prepare(`SELECT k.public_token, c.name, c.email FROM customers c JOIN cards k ON k.customer_id = c.id
    WHERE c.company_id = ? AND c.email = ? AND k.status = 'active' ORDER BY k.id DESC LIMIT 1`).get(companyId, clean(email, 254).toLowerCase()));
}

async function issueCardTx(companyId, customerId, userId) {
  const program = await getProgram(companyId);
  const t = newCardTokens();
  const welcome = program.welcome_points > 0 ? program.welcome_points : 0;
  const stmts = [[`INSERT INTO cards (company_id, customer_id, serial, public_token, auth_token, points_balance, lifetime_points, updated_at)
    VALUES (?,?,?,?,?,?,?,?)`, companyId, customerId, t.serial, t.public_token, t.auth_token, welcome, welcome, nowSec()]];
  if (welcome) {
    stmts.push([`INSERT INTO transactions (company_id, card_id, type, points, user_id, note)
      SELECT company_id, id, 'welcome', ?, ?, 'Bônus de boas-vindas' FROM cards WHERE serial = ?`, welcome, userId, t.serial]);
  }
  const rs = await db().batch(stmts);
  return { cardId: rs[0].lastId, ...t };
}

/** Emite um novo cartão para cliente cujo cartão anterior foi cancelado. */
async function issueCard(companyId, customerId, userId) {
  const customer = (await db().prepare('SELECT id FROM customers WHERE id = ? AND company_id = ?').get(customerId, companyId));
  if (!customer) throw new DomainError('Cliente não encontrado.', 404);
  if ((await db().prepare(`SELECT 1 FROM cards WHERE customer_id = ? AND status != 'canceled'`).get(customerId))) {
    throw new DomainError('Este cliente já possui um cartão ativo ou suspenso.');
  }
  return (await dbm.tx(db(), async () => (await issueCardTx(companyId, customerId, userId))));
}

async function updateCustomer(companyId, customerId, input) {
  const name = clean(input.name, 80);
  const email = clean(input.email, 254).toLowerCase() || null;
  const phone = clean(input.phone, 30).replace(/[^\d+()\s-]/g, '') || null;
  if (name.length < 2) throw new DomainError('Informe o nome.');
  if (email && !isEmail(email)) throw new DomainError('E-mail inválido.');
  try {
    const r = (await db().prepare(`UPDATE customers SET name=?, email=?, phone=?, marketing_consent=? WHERE id=? AND company_id=?`)
      .run(name, email, phone, input.marketing_consent ? 1 : 0, customerId, companyId));
    if (!r.changes) throw new DomainError('Cliente não encontrado.', 404);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new DomainError('Outro cliente já usa este e-mail.');
    throw e;
  }
  for (const c of (await db().prepare('SELECT id FROM cards WHERE customer_id = ? AND company_id = ?').all(customerId, companyId))) (await touchCard(c.id));
}

async function setCardStatus(companyId, cardId, status) {
  if (!['active', 'suspended', 'canceled'].includes(status)) throw new DomainError('Status inválido.');
  const card = (await getCard(companyId, cardId));
  if (card.status === 'canceled') throw new DomainError('Cartões cancelados não podem ser reativados. Emita um novo cartão.');
  (await db().prepare('UPDATE cards SET status = ?, updated_at = ? WHERE id = ? AND company_id = ?').run(status, nowSec(), cardId, companyId));
  if (status !== 'active') {
    (await db().prepare(`UPDATE redemptions SET status='canceled' WHERE card_id = ? AND status='pending'`).run(cardId));
  }
  events.emit('card:changed', { cardId });
}

async function getCard(companyId, cardId) {
  const card = (await db().prepare(`SELECT k.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
    FROM cards k JOIN customers c ON c.id = k.customer_id WHERE k.id = ? AND k.company_id = ?`).get(cardId, companyId));
  if (!card) throw new DomainError('Cartão não encontrado.', 404);
  return card;
}

async function getCardBySerial(companyId, serial) {
  const s = String(serial || '').trim().toUpperCase().replace(/^CP:/, '');
  return (await db().prepare('SELECT id FROM cards WHERE company_id = ? AND serial = ?').get(companyId, s));
}

/** Usado pela página pública do cliente e pelas carteiras (sem company_id: o token é o segredo). */
async function getCardContextByToken(publicToken) {
  if (typeof publicToken !== 'string' || publicToken.length < 20) return null;
  const card = (await db().prepare(`SELECT k.*, c.name AS customer_name, c.email AS customer_email, c.marketing_consent,
    co.name AS company_name, co.slug AS company_slug
    FROM cards k JOIN customers c ON c.id = k.customer_id JOIN companies co ON co.id = k.company_id
    WHERE k.public_token = ? AND co.status = 'active'`).get(publicToken));
  return card ? (await withProgram(card)) : null;
}

async function getCardContextBySerial(serial) {
  const card = (await db().prepare(`SELECT k.*, c.name AS customer_name, co.name AS company_name, co.slug AS company_slug
    FROM cards k JOIN customers c ON c.id = k.customer_id JOIN companies co ON co.id = k.company_id
    WHERE k.serial = ?`).get(String(serial)));
  return card ? (await withProgram(card)) : null;
}

async function getCardContextById(cardId) {
  const card = (await db().prepare(`SELECT k.*, c.name AS customer_name, co.name AS company_name, co.slug AS company_slug
    FROM cards k JOIN customers c ON c.id = k.customer_id JOIN companies co ON co.id = k.company_id
    WHERE k.id = ?`).get(cardId));
  return card ? (await withProgram(card)) : null;
}

async function withProgram(card) {
  const program = (await getProgram(card.company_id));
  const rewards = (await listRewards(card.company_id, { onlyActive: true })).filter((r) => r.stock === null || r.stock > 0);
  const available = rewards.filter((r) => r.points_cost <= card.points_balance);
  const next = rewards.find((r) => r.points_cost > card.points_balance) || null;
  return { card, program, rewards, available, next };
}

async function searchCustomers(companyId, q = '', { limit = 50, offset = 0 } = {}) {
  const like = `%${String(q).trim().replace(/[%_]/g, '')}%`;
  return (await db().prepare(`SELECT c.*, k.id AS card_id, k.serial, k.status AS card_status, k.points_balance
    FROM customers c
    LEFT JOIN cards k ON k.id = (SELECT id FROM cards WHERE customer_id = c.id ORDER BY (status='canceled'), id DESC LIMIT 1)
    WHERE c.company_id = ? AND (c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR k.serial LIKE ?)
    ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`).all(companyId, like, like, like, like, limit, offset));
}

async function getCustomer(companyId, customerId) {
  const customer = (await db().prepare('SELECT * FROM customers WHERE id = ? AND company_id = ?').get(customerId, companyId));
  if (!customer) throw new DomainError('Cliente não encontrado.', 404);
  const cards = (await db().prepare('SELECT * FROM cards WHERE customer_id = ? AND company_id = ? ORDER BY id DESC').all(customerId, companyId));
  const history = (await db().prepare(`SELECT t.*, r.name AS reward_name, u.name AS user_name FROM transactions t
    LEFT JOIN rewards r ON r.id = t.reward_id LEFT JOIN users u ON u.id = t.user_id
    WHERE t.company_id = ? AND t.card_id IN (SELECT id FROM cards WHERE customer_id = ?) ORDER BY t.id DESC LIMIT 200`).all(companyId, customerId));
  return { customer, cards, history };
}

// ---------------- Pontos ----------------
const nowSec = () => Math.floor(Date.now() / 1000);

/** Aplica pontos (positivos ou negativos) dentro de uma transação já aberta. */
async function applyPoints(companyId, cardId, points, { type, userId = null, note = null, amountCents = null, rewardId = null, idemKey = null }) {
  if (idemKey) {
    const dup = (await db().prepare('SELECT id FROM transactions WHERE company_id = ? AND idempotency_key = ?').get(companyId, idemKey));
    if (dup) return { duplicate: true, transactionId: dup.id };
  }
  const t = nowSec();
  const update = points >= 0
    ? [`UPDATE cards SET points_balance = points_balance + ?, lifetime_points = lifetime_points + ?, updated_at = ?
        WHERE id = ? AND company_id = ? AND status = 'active'`, points, type === 'adjust' ? 0 : points, t, cardId, companyId]
    : [`UPDATE cards SET points_balance = points_balance - ?, redeemed_points = redeemed_points + ?, updated_at = ?
        WHERE id = ? AND company_id = ? AND status = 'active' AND points_balance >= ?`,
        -points, type === 'redeem' ? -points : 0, t, cardId, companyId, -points];
  let rs;
  try {
    rs = await db().batch([
      update,
      // só lança no extrato se o saldo mudou (changes() é do UPDATE logo acima)
      [`INSERT INTO transactions (company_id, card_id, type, points, amount_cents, reward_id, user_id, note, idempotency_key)
        SELECT ?,?,?,?,?,?,?,?,? WHERE changes() > 0`, companyId, cardId, type, points, amountCents, rewardId, userId, note, idemKey],
    ]);
  } catch (e) {
    // mesma chave de idempotência usada ao mesmo tempo: o batch inteiro foi desfeito, devolve o lançamento que venceu
    if (idemKey && /UNIQUE constraint failed: transactions\./i.test(String(e.message))) {
      const dup = await db().prepare('SELECT id FROM transactions WHERE company_id = ? AND idempotency_key = ?').get(companyId, idemKey);
      if (dup) return { duplicate: true, transactionId: dup.id };
    }
    throw e;
  }
  if (!rs[0].changes) {
    const card = (await db().prepare('SELECT status, points_balance FROM cards WHERE id = ? AND company_id = ?').get(cardId, companyId));
    if (!card) throw new DomainError('Cartão não encontrado.', 404);
    if (card.status !== 'active') throw new DomainError(`Cartão ${card.status === 'suspended' ? 'suspenso' : 'cancelado'}: operação bloqueada.`);
    throw new DomainError(`Saldo insuficiente (${qty(card.points_balance, (await getProgram(companyId)))}).`);
  }
  return { duplicate: false, transactionId: rs[1].lastId };
}

async function earnPoints(companyId, cardId, amountInput, { userId, idemKey }) {
  const program = (await getProgram(companyId));
  const amountCents = parseMoneyToCents(amountInput);
  if (amountCents < program.min_purchase_cents) {
    throw new DomainError(`Compra mínima para ${program.loyalty_mode === 'stamps' ? 'ganhar selo' : 'pontuar'}: R$ ${(program.min_purchase_cents / 100).toFixed(2).replace('.', ',')}.`);
  }
  // Selos: quantidade fixa por compra (o valor fica registrado para relatórios). Pontos: proporcional ao valor.
  const points = program.loyalty_mode === 'stamps'
    ? program.stamps_per_purchase
    : Math.floor((amountCents / 100) * program.points_per_real);
  if (points < 1) throw new DomainError(`Esta compra não gera ${unitOf(program).many}.`);
  if (points > program.max_points_per_purchase) {
    throw new DomainError(`Limite de ${qty(program.max_points_per_purchase, program)} por compra excedido. Verifique o valor ou peça um ajuste a um administrador.`);
  }
  const result = (await dbm.tx(db(), async () => {
    const today = (await db().prepare(`SELECT COUNT(*) AS n FROM transactions WHERE card_id = ? AND type = 'earn' AND created_at >= datetime('now','-1 day')`).get(cardId)).n;
    if (today >= program.max_purchases_per_day) {
      throw new DomainError(`Limite de ${program.max_purchases_per_day} compras em 24 h para este cartão atingido (proteção antifraude).`);
    }
    return (await applyPoints(companyId, cardId, points, { type: 'earn', userId, amountCents, idemKey, note: 'Compra' }));
  }));
  if (!result.duplicate) events.emit('card:changed', { cardId });
  return { ...result, points, unit: unitOf(program) };
}

async function adjustPoints(companyId, cardId, deltaInput, note, { userId, idemKey }) {
  const delta = toInt(deltaInput, { min: -1_000_000, max: 1_000_000, name: 'Ajuste' });
  if (delta === 0) throw new DomainError('O ajuste não pode ser zero.');
  note = clean(note, 200);
  if (note.length < 3) throw new DomainError('Descreva o motivo do ajuste.');
  const result = (await dbm.tx(db(), async () => (await applyPoints(companyId, cardId, delta, { type: 'adjust', userId, note, idemKey }))));
  if (!result.duplicate) events.emit('card:changed', { cardId });
  return result;
}

// ---------------- Resgates ----------------
/** Cliente solicita um código de resgate (não desconta pontos ainda). */
async function requestRedemption(publicToken, rewardId) {
  const ctx = (await getCardContextByToken(publicToken));
  if (!ctx) throw new DomainError('Cartão não encontrado.', 404);
  const { card } = ctx;
  if (card.status !== 'active') throw new DomainError('Este cartão não está ativo.');
  const reward = (await db().prepare('SELECT * FROM rewards WHERE id = ? AND company_id = ? AND active = 1').get(Number(rewardId), card.company_id));
  if (!reward) throw new DomainError('Recompensa indisponível.');
  if (reward.stock !== null && reward.stock <= 0) throw new DomainError('Recompensa esgotada.');
  if (card.points_balance < reward.points_cost) throw new DomainError('Pontos insuficientes para esta recompensa.');
  return (await dbm.tx(db(), async () => {
    (await db().prepare(`UPDATE redemptions SET status='canceled' WHERE card_id = ? AND reward_id = ? AND status='pending'`).run(card.id, reward.id));
    const pending = (await db().prepare(`SELECT COUNT(*) AS n FROM redemptions WHERE card_id = ? AND status='pending' AND expires_at > ?`).get(card.id, Date.now())).n;
    if (pending >= 3) throw new DomainError('Você já tem códigos de resgate pendentes. Use-os ou aguarde expirarem.');
    let code;
    do { code = sec.humanCode(8); } while ((await db().prepare('SELECT 1 FROM redemptions WHERE company_id = ? AND code = ?').get(card.company_id, code)));
    const expiresAt = Date.now() + REDEMPTION_TTL_MS;
    (await db().prepare(`INSERT INTO redemptions (company_id, card_id, reward_id, code, points_cost, expires_at) VALUES (?,?,?,?,?,?)`)
      .run(card.company_id, card.id, reward.id, code, reward.points_cost, expiresAt));
    return { code, expiresAt, reward };
  }));
}

async function lookupRedemption(companyId, codeInput) {
  const code = String(codeInput || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const r = (await db().prepare(`SELECT d.*, w.name AS reward_name, k.serial, k.points_balance, k.status AS card_status, c.name AS customer_name
    FROM redemptions d JOIN rewards w ON w.id = d.reward_id JOIN cards k ON k.id = d.card_id JOIN customers c ON c.id = k.customer_id
    WHERE d.company_id = ? AND d.code = ?`).get(companyId, code));
  if (!r) throw new DomainError('Código de resgate não encontrado.', 404);
  if (r.status === 'pending' && r.expires_at < Date.now()) {
    (await db().prepare(`UPDATE redemptions SET status='expired' WHERE id = ? AND status='pending'`).run(r.id));
    r.status = 'expired';
  }
  return r;
}

/** Funcionário confirma o código: desconta pontos e marca como usado, uma única vez. */
async function confirmRedemption(companyId, codeInput, { userId }) {
  const r = (await lookupRedemption(companyId, codeInput));
  if (r.status === 'used') throw new DomainError(`Código já utilizado em ${r.used_at} (UTC). Resgate não repetido.`, 409);
  if (r.status !== 'pending') throw new DomainError(`Código ${r.status === 'expired' ? 'expirado' : 'cancelado'}. Peça ao cliente para gerar outro.`);
  await redeemAtomic(companyId, {
    card_id: r.card_id, reward_id: r.reward_id, cost: r.points_cost, userId, note: `Resgate ${r.code}`,
    markUsed: [`UPDATE redemptions SET status='used', used_at=datetime('now'), used_by=? WHERE id=? AND company_id=? AND status='pending' AND expires_at > ?`,
      userId, r.id, companyId, Date.now()],
  });
  events.emit('card:changed', { cardId: r.card_id });
  return r;
}

/** Resgate direto no balcão (sem código), com chave de idempotência. */
async function redeemDirect(companyId, cardId, rewardId, { userId, idemKey }) {
  const reward = (await db().prepare('SELECT * FROM rewards WHERE id = ? AND company_id = ? AND active = 1').get(Number(rewardId), companyId));
  if (!reward) throw new DomainError('Recompensa indisponível.');
  if (idemKey) {
    const dup = await db().prepare('SELECT id FROM transactions WHERE company_id = ? AND idempotency_key = ?').get(companyId, idemKey);
    if (dup) return { duplicate: true, transactionId: dup.id, reward };
  }
  const result = await redeemAtomic(companyId, {
    card_id: cardId, reward_id: reward.id, cost: reward.points_cost, userId, note: 'Resgate no balcão', idemKey,
  });
  if (!result.duplicate) events.emit('card:changed', { cardId });
  return { ...result, reward };
}

/**
 * Resgate TUDO-OU-NADA em um único batch: (opcional) marca o código como usado, baixa o estoque, desconta os pontos
 * e lança no extrato. Cada etapa tem um "assert" (INSERT em _assert com NULL) que desfaz o batch inteiro se a
 * condição falhar, então nunca sobra meia operação (ex.: código usado sem desconto).
 */
async function redeemAtomic(companyId, { card_id, reward_id, cost, userId, note, idemKey = null, markUsed = null }) {
  const stmts = [];
  if (markUsed) stmts.push(markUsed, ['INSERT INTO _assert (race) SELECT NULL WHERE changes() = 0']);
  stmts.push(
    [`UPDATE rewards SET stock = stock - 1 WHERE id = ? AND company_id = ? AND (stock IS NULL OR stock > 0)`, reward_id, companyId],
    ['INSERT INTO _assert (stock) SELECT NULL WHERE changes() = 0'],
    [`UPDATE cards SET points_balance = points_balance - ?, redeemed_points = redeemed_points + ?, updated_at = ?
      WHERE id = ? AND company_id = ? AND status = 'active' AND points_balance >= ?`, cost, cost, nowSec(), card_id, companyId, cost],
    ['INSERT INTO _assert (funds) SELECT NULL WHERE changes() = 0'],
    [`INSERT INTO transactions (company_id, card_id, type, points, reward_id, user_id, note, idempotency_key)
      VALUES (?,?,?,?,?,?,?,?)`, companyId, card_id, 'redeem', -cost, reward_id, userId, note, idemKey],
  );
  let rs;
  try { rs = await db().batch(stmts); } catch (e) {
    const m = String(e.message);
    if (/_assert\.race/.test(m)) throw new DomainError('Este código acabou de ser utilizado ou expirou.', 409);
    if (/_assert\.stock/.test(m)) throw new DomainError('Recompensa esgotada.');
    if (/_assert\.funds/.test(m)) {
      const card = await db().prepare('SELECT status, points_balance FROM cards WHERE id = ? AND company_id = ?').get(card_id, companyId);
      if (!card) throw new DomainError('Cartão não encontrado.', 404);
      if (card.status !== 'active') throw new DomainError(`Cartão ${card.status === 'suspended' ? 'suspenso' : 'cancelado'}: operação bloqueada.`);
      throw new DomainError(`Saldo insuficiente (${qty(card.points_balance, await getProgram(companyId))}).`);
    }
    if (idemKey && /UNIQUE constraint failed: transactions\./i.test(m)) {
      const dup = await db().prepare('SELECT id FROM transactions WHERE company_id = ? AND idempotency_key = ?').get(companyId, idemKey);
      if (dup) return { duplicate: true, transactionId: dup.id };
    }
    throw e;
  }
  return { duplicate: false, transactionId: rs[rs.length - 1].lastId };
}

async function consumeStock(companyId, rewardId) {
  const r = (await db().prepare(`UPDATE rewards SET stock = stock - 1 WHERE id = ? AND company_id = ? AND (stock IS NULL OR stock > 0)`).run(rewardId, companyId));
  if (!r.changes) throw new DomainError('Recompensa esgotada.');
}

// ---------------- Sincronização ----------------
async function touchCard(cardId) {
  (await db().prepare('UPDATE cards SET updated_at = ? WHERE id = ?').run(nowSec(), cardId));
  events.emit('card:changed', { cardId });
}
async function touchAllCards(companyId) {
  (await db().prepare(`UPDATE cards SET updated_at = ? WHERE company_id = ? AND status != 'canceled'`).run(nowSec(), companyId));
  events.emit('program:changed', { companyId });
}

// ---------------- Painel e relatórios ----------------
async function dashboard(companyId) {
  const one = async (sql, ...a) => (await db().prepare(sql).get(companyId, ...a));
  const totals = {
    customers: (await one('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?')).n,
    activeCards: (await one(`SELECT COUNT(*) AS n FROM cards WHERE company_id = ? AND status = 'active'`)).n,
    issuedCards: (await one('SELECT COUNT(*) AS n FROM cards WHERE company_id = ?')).n,
    pointsIssued: (await one(`SELECT COALESCE(SUM(points),0) AS n FROM transactions WHERE company_id = ? AND type IN ('earn','welcome')`)).n,
    pointsRedeemed: (await one(`SELECT COALESCE(-SUM(points),0) AS n FROM transactions WHERE company_id = ? AND type = 'redeem'`)).n,
    pointsOutstanding: (await one(`SELECT COALESCE(SUM(points_balance),0) AS n FROM cards WHERE company_id = ? AND status != 'canceled'`)).n,
    rewardsRedeemed: (await one(`SELECT COUNT(*) AS n FROM transactions WHERE company_id = ? AND type = 'redeem'`)).n,
    activeRewards: (await one('SELECT COUNT(*) AS n FROM rewards WHERE company_id = ? AND active = 1')).n,
    revenue30: (await one(`SELECT COALESCE(SUM(amount_cents),0) AS n FROM transactions WHERE company_id = ? AND type='earn' AND created_at >= datetime('now','-30 days')`)).n,
  };
  const daily = (await db().prepare(`SELECT date(created_at) AS day,
      SUM(CASE WHEN type IN ('earn','welcome') THEN points ELSE 0 END) AS earned,
      SUM(CASE WHEN type = 'redeem' THEN -points ELSE 0 END) AS redeemed
    FROM transactions WHERE company_id = ? AND created_at >= date('now','-13 days') GROUP BY day ORDER BY day`).all(companyId));
  const recent = (await db().prepare(`SELECT t.*, c.name AS customer_name, c.id AS customer_id, r.name AS reward_name, u.name AS user_name
    FROM transactions t JOIN cards k ON k.id = t.card_id JOIN customers c ON c.id = k.customer_id
    LEFT JOIN rewards r ON r.id = t.reward_id LEFT JOIN users u ON u.id = t.user_id
    WHERE t.company_id = ? ORDER BY t.id DESC LIMIT 12`).all(companyId));
  return { totals, daily, recent };
}

async function exportRows(companyId, kind, { from, to } = {}) {
  const range = [from || '1970-01-01', to ? `${to} 23:59:59` : '9999-12-31'];
  if (kind === 'clientes') {
    return (await db().prepare(`SELECT c.id, c.name AS nome, c.email, c.phone AS telefone, c.marketing_consent AS consentimento_comunicacao,
        c.created_at AS cadastrado_em, k.serial AS cartao, k.status AS status_cartao, k.points_balance AS saldo,
        k.lifetime_points AS pontos_acumulados, k.redeemed_points AS pontos_resgatados
      FROM customers c LEFT JOIN cards k ON k.customer_id = c.id
      WHERE c.company_id = ? AND c.created_at BETWEEN ? AND ? ORDER BY c.id`).all(companyId, ...range));
  }
  if (kind === 'transacoes') {
    return (await db().prepare(`SELECT t.id, t.created_at AS data_utc, t.type AS tipo, t.points AS pontos,
        ROUND(t.amount_cents / 100.0, 2) AS valor_compra, r.name AS recompensa, c.name AS cliente, k.serial AS cartao,
        u.name AS operador, t.note AS observacao
      FROM transactions t JOIN cards k ON k.id = t.card_id JOIN customers c ON c.id = k.customer_id
      LEFT JOIN rewards r ON r.id = t.reward_id LEFT JOIN users u ON u.id = t.user_id
      WHERE t.company_id = ? AND t.created_at BETWEEN ? AND ? ORDER BY t.id`).all(companyId, ...range));
  }
  if (kind === 'resgates') {
    return (await db().prepare(`SELECT d.id, d.code AS codigo, d.status, d.points_cost AS pontos, w.name AS recompensa, c.name AS cliente,
        k.serial AS cartao, d.created_at AS gerado_em_utc, d.used_at AS usado_em_utc
      FROM redemptions d JOIN rewards w ON w.id = d.reward_id JOIN cards k ON k.id = d.card_id JOIN customers c ON c.id = k.customer_id
      WHERE d.company_id = ? AND d.created_at BETWEEN ? AND ? ORDER BY d.id`).all(companyId, ...range));
  }
  throw new DomainError('Relatório desconhecido.');
}

function toCsv(rows) {
  if (!rows.length) return '\uFEFFsem dados\n';
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    if (v == null) return '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita injeção de fórmulas em planilhas
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\n') + '\n';
}

module.exports = {
  DomainError, events, slugify, UNITS, unitOf, qty, stampBar, parseMoneyToCents, isEmail,
  createCompany, getCompanyBySlug,
  getProgram, updateProgram, setLogo, setNews, listRewards, saveReward,
  createCustomerWithCard, parseBirthday, setMarketingConsentByToken, findActiveCardByEmail, issueCard, updateCustomer, setCardStatus, getCard, getCardBySerial,
  getCardContextByToken, getCardContextBySerial, getCardContextById, searchCustomers, getCustomer,
  earnPoints, adjustPoints, requestRedemption, lookupRedemption, confirmRedemption, redeemDirect,
  touchCard, dashboard, exportRows, toCsv, REDEMPTION_TTL_MS,
};

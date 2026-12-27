'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS programs (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  logo_png BLOB,
  bg_color TEXT NOT NULL DEFAULT '#5C2D0E',
  fg_color TEXT NOT NULL DEFAULT '#FFFFFF',
  label_color TEXT NOT NULL DEFAULT '#FDDBC4',
  loyalty_mode TEXT NOT NULL DEFAULT 'points' CHECK (loyalty_mode IN ('points','stamps')),
  stamps_per_purchase INTEGER NOT NULL DEFAULT 1,
  points_per_real REAL NOT NULL DEFAULT 1,
  min_purchase_cents INTEGER NOT NULL DEFAULT 0,
  welcome_points INTEGER NOT NULL DEFAULT 0,
  max_points_per_purchase INTEGER NOT NULL DEFAULT 5000,
  max_purchases_per_day INTEGER NOT NULL DEFAULT 10,
  terms TEXT NOT NULL DEFAULT '',
  news TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rewards (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  points_cost INTEGER NOT NULL CHECK (points_cost > 0),
  stock INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rewards_company ON rewards(company_id);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','staff')),
  permissions TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT COLLATE NOCASE,
  phone TEXT,
  marketing_consent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, email)
);
CREATE INDEX IF NOT EXISTS idx_customers_company ON customers(company_id);

CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  serial TEXT NOT NULL UNIQUE,
  public_token TEXT NOT NULL UNIQUE,
  auth_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','canceled')),
  points_balance INTEGER NOT NULL DEFAULT 0 CHECK (points_balance >= 0),
  lifetime_points INTEGER NOT NULL DEFAULT 0,
  redeemed_points INTEGER NOT NULL DEFAULT 0,
  last_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cards_company ON cards(company_id);
CREATE INDEX IF NOT EXISTS idx_cards_customer ON cards(customer_id);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('earn','welcome','redeem','adjust')),
  points INTEGER NOT NULL,
  amount_cents INTEGER,
  reward_id INTEGER,
  user_id INTEGER,
  note TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_tx_company_date ON transactions(company_id, created_at);
CREATE INDEX IF NOT EXISTS idx_tx_card ON transactions(card_id);

CREATE TABLE IF NOT EXISTS redemptions (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  reward_id INTEGER NOT NULL REFERENCES rewards(id),
  code TEXT NOT NULL,
  points_cost INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','used','expired','canceled')),
  expires_at INTEGER NOT NULL,
  used_at TEXT,
  used_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, code)
);
CREATE INDEX IF NOT EXISTS idx_redemptions_card ON redemptions(card_id);

CREATE TABLE IF NOT EXISTS apple_registrations (
  device_library_id TEXT NOT NULL,
  pass_type_id TEXT NOT NULL,
  serial TEXT NOT NULL,
  push_token TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (device_library_id, pass_type_id, serial)
);
CREATE INDEX IF NOT EXISTS idx_applereg_serial ON apple_registrations(serial);

-- Aparelhos que ativaram as mensagens da loja (Web Push)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (card_id, endpoint)
);

-- Chaves criadas pelo próprio sistema (nunca exibidas)
CREATE TABLE IF NOT EXISTS app_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Assistente de IA: só totais por dia (as conversas não são guardadas)
CREATE TABLE IF NOT EXISTS assistant_usage (
  day TEXT PRIMARY KEY,
  questions INTEGER NOT NULL DEFAULT 0,
  neurons REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  audience TEXT NOT NULL,
  cards_targeted INTEGER NOT NULL DEFAULT 0,
  apple_pushes INTEGER NOT NULL DEFAULT 0,
  google_messages INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY,
  company_id INTEGER,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_company ON audit_logs(company_id, created_at);

CREATE TABLE IF NOT EXISTS billing_orders (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id INTEGER,
  order_nsu TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL,
  cycle TEXT NOT NULL CHECK (cycle IN ('mensal','anual')),
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  checkout_url TEXT,
  invoice_slug TEXT,
  transaction_nsu TEXT,
  capture_method TEXT,
  paid_amount_cents INTEGER,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_billing_company ON billing_orders(company_id, id);

-- Lembretes de vencimento já enviados (um por empresa, tipo e período: nunca repete).
CREATE TABLE IF NOT EXISTS billing_reminders (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  period TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (company_id, kind, period)
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_support_company ON support_tickets(company_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_support_status ON support_tickets(status, updated_at);

CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL CHECK (author_type IN ('owner','staff')),
  author_user_id INTEGER,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_support_msgs ON support_messages(ticket_id, id);

-- Follow-up da equipe ClubPay com os comércios
CREATE TABLE IF NOT EXISTS followups (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT 'novo',
  next_on TEXT,      -- dia do retorno (AAAA-MM-DD, Brasília)
  handled TEXT,      -- último motivo já tratado
  contacted_at TEXT
);
CREATE TABLE IF NOT EXISTS followup_notes (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  staff_id INTEGER,
  staff_name TEXT NOT NULL,
  channel TEXT NOT NULL,
  stage TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  next_on TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_followup_notes ON followup_notes(company_id, id);

-- Aparelhos que recebem avisos de chamados: 'adm' = equipe ClubPay (staff_users), 'app' = pessoa do comércio (users)
CREATE TABLE IF NOT EXISTS support_devices (
  id INTEGER PRIMARY KEY,
  area TEXT NOT NULL CHECK (area IN ('adm','app')),
  person_id INTEGER NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (area, endpoint)
);

-- Equipe ClubPay (área /adm): login próprio, separado das contas dos comércios.
CREATE TABLE IF NOT EXISTS staff_users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS staff_sessions (
  id_hash TEXT PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Links de uso único para criar/redefinir a senha da equipe (guardamos só o hash).
CREATE TABLE IF NOT EXISTS staff_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at TEXT
);
-- Senha certa, falta o código da verificação em duas etapas (guardamos só o hash do cookie).
CREATE TABLE IF NOT EXISTS staff_challenges (
  id_hash TEXT PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_backup_codes (
  staff_id INTEGER NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  PRIMARY KEY (staff_id, code_hash)
);
CREATE TABLE IF NOT EXISTS staff_audit (
  id INTEGER PRIMARY KEY,
  staff_id INTEGER,
  staff_email TEXT,
  action TEXT NOT NULL,
  company_id INTEGER,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_audit ON staff_audit(created_at);

-- Visitas ao site (sem dados pessoais): visualizações por dia e página, e visitantes do dia
-- identificados só por um hash com sal diário (o sal é apagado depois de 2 dias; não dá para ligar dias nem pessoas).
CREATE TABLE IF NOT EXISTS site_pageviews (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
CREATE TABLE IF NOT EXISTS site_visitors (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  device TEXT NOT NULL,
  source TEXT NOT NULL,
  landing TEXT NOT NULL,
  PRIMARY KEY (day, visitor)
);
CREATE TABLE IF NOT EXISTS site_salts (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
`;

function open(file = config.databasePath) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Colunas adicionadas depois da primeira versão (bancos existentes não as têm). */
const ADDED_COLUMNS = {
  campaigns: {
    push_sent: 'INTEGER NOT NULL DEFAULT 0', // clientes que receberam a notificação com o texto da loja
  },
  customers: {
    birth_day: 'INTEGER',
    birth_month: 'INTEGER',
  },
  companies: {
    plan: 'TEXT',
    plan_cycle: 'TEXT',
    paid_until: 'TEXT',
    // Bloqueio pela equipe ClubPay: o painel fica fechado, os cartões dos clientes continuam funcionando.
    blocked: 'INTEGER NOT NULL DEFAULT 0',
    // Fim do teste grátis quando a equipe estende (sem valor: cadastro + TRIAL_DAYS).
    trial_until: 'TEXT',
    // WhatsApp do assinante, só números com o código do país (acompanhamento pela equipe ClubPay).
    whatsapp: 'TEXT',
  },
  sessions: {
    // Sessão aberta pela equipe ClubPay para ver o painel do comércio (somente leitura).
    read_only: 'INTEGER NOT NULL DEFAULT 0',
    staff_id: 'INTEGER',
  },
  staff_users: {
    totp_secret: 'TEXT',
    totp_pending: 'TEXT',
    totp_pending_at: 'INTEGER NOT NULL DEFAULT 0',
    totp_last_step: 'INTEGER NOT NULL DEFAULT 0',
    totp_failed: 'INTEGER NOT NULL DEFAULT 0',
    totp_locked_until: 'INTEGER NOT NULL DEFAULT 0',
  },
  support_tickets: {
    // Última mensagem que o comércio já viu: resposta da equipe depois dela conta como não lida.
    owner_seen: 'INTEGER NOT NULL DEFAULT 0',
  },
  programs: {
    loyalty_mode: "TEXT NOT NULL DEFAULT 'points' CHECK (loyalty_mode IN ('points','stamps'))",
    stamps_per_purchase: 'INTEGER NOT NULL DEFAULT 1',
    // Localização da loja: o celular do cliente avisa quando ele passa perto (Apple Wallet e Google Wallet)
    store_lat: 'REAL',
    store_lng: 'REAL',
    store_msg: 'TEXT',
  },
};
function migrate(db) {
  for (const [table, cols] of Object.entries(ADDED_COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [name, def] of Object.entries(cols)) {
      if (have.has(name)) continue;
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
      // Conversas de antes desta coluna entram como lidas.
      if (name === 'owner_seen') db.exec('UPDATE support_tickets SET owner_seen = (SELECT COALESCE(MAX(m.id), 0) FROM support_messages m WHERE m.ticket_id = support_tickets.id)');
    }
  }
}

let instance = null;
function get() {
  if (!instance) instance = open();
  return instance;
}
function setInstance(db) { instance = db; }

/** Executa fn dentro de uma transação (BEGIN IMMEDIATE evita corridas de escrita). */
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { open, get, setInstance, tx };

'use strict';
/**
 * Planos do ClubPay e cobrança pela InfinitePay (Checkout Integrado).
 *
 * Como funciona (documentação: https://www.infinitepay.io/checkout-documentacao):
 *  1. O servidor cria um link de pagamento: POST https://api.checkout.infinitepay.io/links
 *     com a InfiniteTag (handle), o item (preço em centavos), order_nsu, redirect_url e webhook_url.
 *  2. A empresa paga na página da InfinitePay (Pix ou cartão de crédito).
 *  3. A InfinitePay avisa pelo webhook e devolve a pessoa para a redirect_url.
 *     O webhook NÃO é assinado: cada aviso é confirmado em POST /payment_check antes de liberar o plano.
 *  4. O Checkout Integrado não faz cobrança recorrente: cada mês (ou ano) é um novo link.
 */
const dbm = require('../db');
const config = require('../config');
const sec = require('../security');

const db = () => dbm.get();
const API = 'https://api.checkout.infinitepay.io';
const TRIAL_DAYS = 3;

class BillingError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; this.expose = true; }
}

/** Planos. Preços em centavos. Anual com desconto próprio de cada plano. `null` = ilimitado. */
const PLANS = {
  essencial: {
    id: 'essencial', name: 'Essencial', tagline: 'Para começar a fidelizar.',
    monthly: 6990, yearly: 59900,
    limits: { customers: null, users: 2, campaignsPerMonth: 2, export: false },
  },
  profissional: {
    id: 'profissional', name: 'Profissional', tagline: 'Para quem já tem movimento.',
    monthly: 10990, yearly: 94900, featured: true,
    limits: { customers: null, users: 5, campaignsPerMonth: 8, export: true },
  },
  premium: {
    id: 'premium', name: 'Premium', tagline: 'Sem limites, para crescer.',
    monthly: 16990, yearly: 150900,
    limits: { customers: null, users: null, campaignsPerMonth: null, export: true },
  },
};
const PLAN_IDS = Object.keys(PLANS);
const CYCLES = { mensal: { label: 'mensal', months: 1, key: 'monthly' }, anual: { label: 'anual', months: 12, key: 'yearly' } };

/** Recursos de todos os planos (o que o ClubPay realmente faz hoje). */
const ALL_FEATURES = [
  'Cartão no Apple Wallet e no Google Wallet',
  'Programa de pontos ou de selos',
  'Caixa com leitura de QR Code',
  'Recompensas e resgates com código único',
  'Relatórios e registro de auditoria',
];

function planFeatures(plan) {
  const l = plan.limits;
  return [
    l.customers == null ? 'Clientes ilimitados' : `Até ${l.customers.toLocaleString('pt-BR')} clientes`,
    l.users == null ? 'Equipe ilimitada' : `Até ${l.users} usuários na equipe`,
    l.campaignsPerMonth == null ? 'Campanhas ilimitadas' : `${l.campaignsPerMonth} campanhas por mês`,
    l.export ? 'Exportação de dados (CSV)' : null,
  ].filter(Boolean);
}

const price = (plan, cycle) => plan[CYCLES[cycle].key];

// ---------------- Situação da assinatura ----------------
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
function addMonths(d, n) {
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCMonth(r.getUTCMonth() + n);
  if (r.getUTCDate() < day) r.setUTCDate(0); // 31/01 + 1 mês = 28 ou 29/02
  return r;
}
const sqlDate = (s) => (s ? new Date(String(s).replace(' ', 'T') + (String(s).endsWith('Z') ? '' : 'Z')) : null);

/**
 * Situação da empresa: em teste, ativa ou vencida.
 * Durante o teste, valem os limites do Premium.
 */
function status(companyId, now = new Date()) {
  const c = db().prepare('SELECT id, plan, plan_cycle, paid_until, created_at, trial_until FROM companies WHERE id = ?').get(companyId);
  if (!c) throw new BillingError('Empresa não encontrada.', 404);
  const paidUntil = sqlDate(c.paid_until);
  const trialEnds = trialEndOf(c);
  if (c.plan && PLANS[c.plan] && paidUntil) {
    const active = paidUntil > now;
    return {
      state: active ? 'active' : 'expired', plan: PLANS[c.plan], cycle: c.plan_cycle, until: paidUntil,
      daysLeft: Math.max(0, Math.ceil((paidUntil - now) / 86400000)),
      limits: active ? PLANS[c.plan].limits : PLANS.essencial.limits,
    };
  }
  const inTrial = trialEnds > now;
  return {
    state: inTrial ? 'trial' : 'expired', plan: null, cycle: null, until: trialEnds,
    daysLeft: Math.max(0, Math.ceil((trialEnds - now) / 86400000)),
    limits: inTrial ? PLANS.premium.limits : PLANS.essencial.limits,
  };
}
/** Fim do teste grátis: cadastro + TRIAL_DAYS, ou a data estendida pela equipe ClubPay. */
function trialEndOf(c) {
  const base = addDays(sqlDate(c.created_at), TRIAL_DAYS);
  const ext = sqlDate(c.trial_until);
  return ext && ext > base ? ext : base;
}
const isBlocked = (companyId) => status(companyId).state === 'expired';

// ---------------- Limites ----------------
function assertCanAddCustomer(companyId) {
  const max = status(companyId).limits.customers;
  if (max == null) return;
  const n = db().prepare('SELECT COUNT(*) AS n FROM customers WHERE company_id = ?').get(companyId).n;
  if (n >= max) throw new BillingError(`O plano atual permite até ${max.toLocaleString('pt-BR')} clientes. Mude de plano em Assinatura para cadastrar mais.`, 402);
}
function assertCanAddUser(companyId) {
  const max = status(companyId).limits.users;
  if (max == null) return;
  const n = db().prepare('SELECT COUNT(*) AS n FROM users WHERE company_id = ? AND active = 1').get(companyId).n;
  if (n >= max) throw new BillingError(`O plano atual permite até ${max} usuários ativos. Mude de plano em Assinatura para adicionar mais.`, 402);
}
function assertCanSendCampaign(companyId) {
  const max = status(companyId).limits.campaignsPerMonth;
  if (max == null) return;
  const n = db().prepare(`SELECT COUNT(*) AS n FROM campaigns WHERE company_id = ? AND created_at >= datetime('now','start of month')`).get(companyId).n;
  if (n >= max) throw new BillingError(`O plano atual permite ${max} campanhas por mês. Mude de plano em Assinatura para enviar mais.`, 402);
}
function assertCanExport(companyId) {
  if (!status(companyId).limits.export) throw new BillingError('A exportação de dados está disponível a partir do plano Profissional.', 402);
}

// ---------------- InfinitePay ----------------
const configured = () => Boolean(config.infinitepay.handle);

async function callApi(path, body) {
  let res;
  try {
    res = await fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new BillingError('Não foi possível falar com a InfinitePay agora. Tente de novo em instantes.', 502);
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* resposta não-JSON */ }
  if (!res.ok) {
    console.error(`[ClubPay] InfinitePay ${path} respondeu ${res.status}: ${text.slice(0, 300)}`);
    const notEnabled = /external_checkout_not_enabled/.test(text);
    throw new BillingError(notEnabled
      ? 'O Checkout Integrado não está habilitado na conta InfinitePay. Ative em Configurações do Checkout.'
      : 'A InfinitePay recusou o pedido de pagamento. Tente de novo em instantes.', 502);
  }
  return data || {};
}

/** Só aceita redirecionar para páginas de checkout da própria InfinitePay. */
function isCheckoutUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && /(^|\.)infinitepay\.(io|com\.br)$/.test(url.hostname);
  } catch { return false; }
}

/** Cria o pedido e o link de pagamento. Devolve a URL do checkout. */
async function createCheckout(companyId, user, planId, cycle) {
  const plan = PLANS[planId];
  if (!plan || !CYCLES[cycle]) throw new BillingError('Escolha um plano válido.');
  if (!configured()) throw new BillingError('O pagamento ainda não foi configurado nesta instalação do ClubPay (INFINITEPAY_HANDLE).', 503);
  const amount = price(plan, cycle);
  const orderNsu = `cp-${companyId}-${sec.randomToken(9)}`;
  const description = `ClubPay ${plan.name} · ${CYCLES[cycle].label}`;
  db().prepare(`INSERT INTO billing_orders (company_id, user_id, order_nsu, plan, cycle, amount_cents) VALUES (?,?,?,?,?,?)`)
    .run(companyId, user.id, orderNsu, plan.id, cycle, amount);
  const body = {
    handle: config.infinitepay.handle,
    order_nsu: orderNsu,
    items: [{ quantity: 1, price: amount, description }],
    redirect_url: `${config.baseUrl}/app/assinatura/retorno`,
    customer: { name: user.name, email: user.email },
  };
  // A InfinitePay só entrega webhooks em URL pública HTTPS.
  if (config.baseUrl.startsWith('https://')) body.webhook_url = `${config.baseUrl}/webhooks/infinitepay`;
  const data = await callApi('/links', body);
  if (!isCheckoutUrl(data.url)) {
    console.error('[ClubPay] InfinitePay /links sem URL de checkout válida:', JSON.stringify(data).slice(0, 300));
    throw new BillingError('A InfinitePay não devolveu o link de pagamento. Tente de novo em instantes.', 502);
  }
  db().prepare('UPDATE billing_orders SET checkout_url = ? WHERE order_nsu = ?').run(data.url, orderNsu);
  return { url: data.url, orderNsu };
}

/**
 * Confirma um pedido com a InfinitePay (payment_check) e, se estiver pago, libera o plano.
 * Idempotente: um pedido já pago não estende a assinatura de novo.
 * @returns {{ paid: boolean, already?: boolean, order: object }}
 */
async function confirmOrder(orderNsu, { transactionNsu, slug } = {}) {
  const order = db().prepare('SELECT * FROM billing_orders WHERE order_nsu = ?').get(String(orderNsu || ''));
  if (!order) throw new BillingError('Pedido não encontrado.', 404);
  if (order.status === 'paid') return { paid: true, already: true, order };
  if (!configured()) throw new BillingError('Pagamento não configurado.', 503);
  const check = await callApi('/payment_check', {
    handle: config.infinitepay.handle,
    order_nsu: order.order_nsu,
    transaction_nsu: String(transactionNsu || order.transaction_nsu || ''),
    slug: String(slug || order.invoice_slug || ''),
  });
  // `amount` é o valor do pedido; `paid_amount` pode ser maior (juros do parcelamento repassados).
  const amount = Number(check.amount ?? check.paid_amount ?? 0);
  if (check.paid !== true || amount < order.amount_cents) return { paid: false, order };
  // Um mesmo pagamento não libera dois pedidos (o aviso da InfinitePay não é assinado).
  const tx = String(transactionNsu || ''), inv = String(slug || '');
  const reused = (tx || inv) && db().prepare(`SELECT 1 FROM billing_orders WHERE status = 'paid' AND id <> ?
    AND ((? <> '' AND transaction_nsu = ?) OR (? <> '' AND invoice_slug = ?))`).get(order.id, tx, tx, inv, inv);
  if (reused) {
    console.error(`[ClubPay] pagamento já usado por outro pedido; pedido ${order.order_nsu} não liberado.`);
    return { paid: false, order };
  }
  return activate(order, {
    transactionNsu: String(transactionNsu || ''), slug: String(slug || ''),
    captureMethod: String(check.capture_method || ''), paidAmount: Number(check.paid_amount || amount),
  });
}

function activate(order, info, now = new Date()) {
  return dbm.tx(db(), () => {
    const fresh = db().prepare('SELECT status FROM billing_orders WHERE id = ?').get(order.id);
    if (fresh.status === 'paid') return { paid: true, already: true, order };
    const c = db().prepare('SELECT plan, paid_until FROM companies WHERE id = ?').get(order.company_id);
    const current = sqlDate(c.paid_until);
    // Renovação antecipada soma ao período que ainda resta.
    const start = current && current > now ? current : now;
    const until = addMonths(start, CYCLES[order.cycle].months);
    db().prepare(`UPDATE billing_orders SET status = 'paid', paid_at = datetime('now'), transaction_nsu = ?, invoice_slug = ?,
      capture_method = ?, paid_amount_cents = ? WHERE id = ?`)
      .run(info.transactionNsu || null, info.slug || null, info.captureMethod || null, info.paidAmount || null, order.id);
    db().prepare('UPDATE companies SET plan = ?, plan_cycle = ?, paid_until = ? WHERE id = ?')
      .run(order.plan, order.cycle, until.toISOString(), order.company_id);
    db().prepare(`INSERT INTO audit_logs (company_id, user_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?)`)
      .run(order.company_id, order.user_id, 'billing.paid', 'billing_order', order.order_nsu,
        JSON.stringify({ plan: order.plan, cycle: order.cycle, amount: order.amount_cents, method: info.captureMethod || null, until: until.toISOString() }));
    return { paid: true, order: { ...order, status: 'paid' }, until };
  });
}

function history(companyId, limit = 12) {
  return db().prepare(`SELECT * FROM billing_orders WHERE company_id = ? AND status = 'paid' ORDER BY id DESC LIMIT ?`).all(companyId, limit);
}

module.exports = {
  PLANS, PLAN_IDS, CYCLES, TRIAL_DAYS, trialEndOf, sqlDate, ALL_FEATURES, planFeatures, price, BillingError,
  status, isBlocked, assertCanAddCustomer, assertCanAddUser, assertCanSendCampaign, assertCanExport,
  configured, createCheckout, confirmOrder, activate, history, isCheckoutUrl, addMonths,
};

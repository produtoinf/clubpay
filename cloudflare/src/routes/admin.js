'use strict';
const express = require('express');
const config = require('../config');
const dbm = require('../db');
const sec = require('../security');
const loyalty = require('../services/loyalty');
const wallet = require('../wallet');
const views = require('../views/admin');
const { qrSvg } = require('./customer');
const billing = require('../services/billing');

const router = express.Router();
const { requireAuth, requirePerm: perm, verifyCsrf, audit } = sec;
const db = () => dbm.get();
const cid = (req) => req.user.company_id;
const idem = () => sec.randomToken(12);

router.use(requireAuth);
router.use(verifyCsrf);
// Assinatura: situação do plano para o aviso do painel; com o plano vencido, só a página de Assinatura abre.
router.use((req, res, next) => {
  const st = billing.status(cid(req));
  res.locals.billing = st;
  if (st.state === 'expired' && !req.path.startsWith('/assinatura')) {
    if (req.method === 'GET') return res.redirect('/app/assinatura');
    res.flash('error', 'O plano venceu. Renove a assinatura para continuar usando o painel.');
    return res.redirect('/app/assinatura');
  }
  next();
});
// Unidade do programa (pontos ou selos) para os textos do painel.
router.use(async (req, res, next) => { res.locals.unit = loyalty.unitOf((await loyalty.getProgram(cid(req)))); next(); });

/** Executa a ação; erros de negócio viram mensagem e voltam para `back`. */
function action(fn) {
  return async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (!e.expose) return next(e);
      res.flash('error', e.message);
      res.redirect(req.get('referer')?.startsWith(config.baseUrl) || req.get('referer')?.startsWith('/') ? req.get('referer') : '/app');
    }
  };
}
const send = (res, page) => res.send(String(page));

// ---------------- Visão geral ----------------
router.get('/', async (req, res) => send(res, views.dashboard(req, res, (await loyalty.dashboard(cid(req))), wallet.status())));

// ---------------- Caixa ----------------
router.get('/caixa', perm('customers.view'), async (req, res, next) => {
  try {
    let card = null, ctx = null, redemption = null;
    const query = String(req.query.cartao || '').trim().slice(0, 40);
    if (query) {
      const found = (await loyalty.getCardBySerial(cid(req), query));
      if (found) { card = (await loyalty.getCard(cid(req), found.id)); ctx = (await loyalty.getCardContextById(found.id)); }
      else res.locals.flash = { type: 'error', message: 'Cartão não encontrado nesta empresa.' };
    }
    if (req.query.codigo && req.user.permissions.has('transactions.redeem')) {
      try { redemption = (await loyalty.lookupRedemption(cid(req), req.query.codigo)); }
      catch (e) { if (!e.expose) throw e; res.locals.flash = { type: 'error', message: e.message }; }
    }
    send(res, views.counter(req, res, { card, ctx, redemption, query, idem: idem() }));
  } catch (e) { next(e); }
});

// ---------------- Pontos e resgates ----------------
async function backTo(req, cardId) {
  if (req.body.back === 'caixa') {
    const card = (await loyalty.getCard(cid(req), cardId));
    return `/app/caixa?cartao=${encodeURIComponent(card.serial)}`;
  }
  return `/app/clientes/${(await loyalty.getCard(cid(req), cardId)).customer_id}`;
}

router.post('/cartoes/:id/compra', perm('transactions.earn'), action(async (req, res) => {
  const cardId = Number(req.params.id);
  (await loyalty.getCard(cid(req), cardId)); // garante que o cartão pertence à empresa
  const r = (await loyalty.earnPoints(cid(req), cardId, req.body.amount, { userId: req.user.id, idemKey: req.body.idem || null }));
  if (!r.duplicate) (await audit(req, 'points.earn', 'card', cardId, { points: r.points, amount: req.body.amount }));
  res.flash('ok', r.duplicate ? 'Esta compra já havia sido registrada (envio repetido ignorado).' : `Compra registrada: +${r.points} ${r.points === 1 ? r.unit.one : r.unit.many}.`);
  res.redirect((await backTo(req, cardId)));
}));

router.post('/cartoes/:id/resgate', perm('transactions.redeem'), action(async (req, res) => {
  const cardId = Number(req.params.id);
  (await loyalty.getCard(cid(req), cardId));
  const r = (await loyalty.redeemDirect(cid(req), cardId, req.body.reward_id, { userId: req.user.id, idemKey: req.body.idem || null }));
  if (!r.duplicate) (await audit(req, 'reward.redeem', 'card', cardId, { reward: r.reward.name, points: r.reward.points_cost }));
  res.flash('ok', r.duplicate ? 'Este resgate já havia sido registrado.' : `Resgate confirmado: ${r.reward.name}.`);
  res.redirect((await backTo(req, cardId)));
}));

router.post('/cartoes/:id/ajuste', perm('transactions.adjust'), action(async (req, res) => {
  const cardId = Number(req.params.id);
  (await loyalty.getCard(cid(req), cardId));
  const r = (await loyalty.adjustPoints(cid(req), cardId, req.body.points, req.body.note, { userId: req.user.id, idemKey: req.body.idem || null }));
  if (!r.duplicate) (await audit(req, 'points.adjust', 'card', cardId, { points: Number(req.body.points), note: req.body.note }));
  res.flash('ok', 'Ajuste aplicado.');
  res.redirect((await backTo(req, cardId)));
}));

router.post('/cartoes/:id/status', perm('cards.manage'), action(async (req, res) => {
  const cardId = Number(req.params.id);
  (await loyalty.setCardStatus(cid(req), cardId, req.body.status));
  (await audit(req, `card.${req.body.status}`, 'card', cardId));
  res.flash('ok', { active: 'Cartão reativado.', suspended: 'Cartão suspenso.', canceled: 'Cartão cancelado.' }[req.body.status]);
  res.redirect((await backTo(req, cardId)));
}));

router.post('/resgates/confirmar', perm('transactions.redeem'), action(async (req, res) => {
  const r = (await loyalty.confirmRedemption(cid(req), req.body.code, { userId: req.user.id }));
  (await audit(req, 'reward.redeem_code', 'redemption', r.id, { code: r.code, reward: r.reward_name, points: r.points_cost }));
  res.flash('ok', `Resgate confirmado: ${r.reward_name} para ${r.customer_name}.`);
  res.redirect('/app/caixa');
}));

// ---------------- Clientes ----------------
router.get('/clientes', perm('customers.view'), async (req, res) => {
  const q = String(req.query.q || '').slice(0, 100);
  const page = Math.max(1, Number(req.query.p) || 1);
  const rows = (await loyalty.searchCustomers(cid(req), q, { limit: 51, offset: (page - 1) * 50 }));
  send(res, views.customers(req, res, { rows: rows.slice(0, 50), q, page, hasMore: rows.length > 50 }));
});

router.get('/clientes/novo', perm('customers.edit'), (req, res) => send(res, views.customerForm(req, res, {})));

router.post('/clientes', perm('customers.edit'), async (req, res, next) => {
  try {
    const r = (await loyalty.createCustomerWithCard(cid(req), req.body, { userId: req.user.id }));
    (await audit(req, 'customer.created', 'customer', r.customerId));
    (await audit(req, 'card.issued', 'card', r.cardId));
    res.flash('ok', 'Cliente cadastrado e cartão emitido.');
    res.redirect(`/app/clientes/${r.customerId}`);
  } catch (e) {
    if (!e.expose) return next(e);
    res.status(400); send(res, views.customerForm(req, res, { values: req.body, error: e.message }));
  }
});

router.get('/clientes/:id', perm('customers.view'), async (req, res, next) => {
  try {
    const data = (await loyalty.getCustomer(cid(req), Number(req.params.id)));
    const active = data.cards.find((c) => c.status !== 'canceled');
    const ctx = active ? (await loyalty.getCardContextById(active.id)) : null;
    const cardLinkQr = active ? await qrSvg(`${config.baseUrl}/cartao/${active.public_token}`) : '';
    send(res, views.customerDetail(req, res, { ...data, ctx, cardLinkQr, idem: idem() }));
  } catch (e) {
    if (e.status === 404) { e.expose = true; }
    next(e);
  }
});

router.post('/clientes/:id', perm('customers.edit'), action(async (req, res) => {
  (await loyalty.updateCustomer(cid(req), Number(req.params.id), req.body));
  (await audit(req, 'customer.updated', 'customer', req.params.id));
  res.flash('ok', 'Dados atualizados.');
  res.redirect(`/app/clientes/${Number(req.params.id)}`);
}));

router.post('/clientes/:id/cartao', perm('cards.manage'), action(async (req, res) => {
  const r = (await loyalty.issueCard(cid(req), Number(req.params.id), req.user.id));
  (await audit(req, 'card.issued', 'card', r.cardId));
  res.flash('ok', 'Novo cartão emitido.');
  res.redirect(`/app/clientes/${Number(req.params.id)}`);
}));

// ---------------- Programa e recompensas ----------------
router.get('/programa', perm('program.edit'), async (req, res) => {
  const program = (await loyalty.getProgram(cid(req)));
  send(res, views.program(req, res, {
    program, logoUrl: program.logo_png ? `/marca/${req.user.company.slug}/logo.png?v=${encodeURIComponent(program.updated_at)}` : null,
    rewardsCount: (await loyalty.listRewards(cid(req))).length,
  }));
});

router.post('/programa', perm('program.edit'), action(async (req, res) => {
  const fields = (await loyalty.updateProgram(cid(req), req.body));
  (await audit(req, 'program.updated', 'program', cid(req), fields));
  res.flash('ok', 'Programa salvo. Os cartões emitidos serão atualizados.');
  res.redirect('/app/programa');
}));

router.post('/programa/logo', perm('program.edit'), action(async (req, res) => {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.logo_base64 || ''));
  if (!m) throw new loyalty.DomainError('Selecione uma imagem PNG.');
  (await loyalty.setLogo(cid(req), Buffer.from(m[1], 'base64')));
  (await audit(req, 'program.logo_updated', 'program', cid(req)));
  res.flash('ok', 'Logotipo atualizado.');
  res.redirect('/app/programa');
}));

router.get('/recompensas', perm('program.edit'), async (req, res) => {
  const rows = (await loyalty.listRewards(cid(req)));
  const edit = req.query.editar ? rows.find((r) => r.id === Number(req.query.editar)) || null : null;
  send(res, views.rewards(req, res, { rows, edit }));
});

router.post('/recompensas', perm('program.edit'), action(async (req, res) => {
  const id = (await loyalty.saveReward(cid(req), req.body));
  (await audit(req, 'reward.created', 'reward', id, { name: req.body.name, points_cost: req.body.points_cost }));
  res.flash('ok', 'Recompensa criada.');
  res.redirect('/app/recompensas');
}));

router.post('/recompensas/:id', perm('program.edit'), action(async (req, res) => {
  (await loyalty.saveReward(cid(req), req.body, Number(req.params.id)));
  (await audit(req, 'reward.updated', 'reward', req.params.id, { name: req.body.name, points_cost: req.body.points_cost, active: !!req.body.active }));
  res.flash('ok', 'Recompensa atualizada.');
  res.redirect('/app/recompensas');
}));

// ---------------- Campanhas ----------------
router.get('/campanhas', perm('notifications.send'), async (req, res) => {
  const rows = (await db().prepare('SELECT * FROM campaigns WHERE company_id = ? ORDER BY id DESC LIMIT 50').all(cid(req)));
  const optedIn = (await db().prepare(`SELECT COUNT(*) AS n FROM cards k JOIN customers c ON c.id = k.customer_id
    WHERE k.company_id = ? AND k.status = 'active' AND c.marketing_consent = 1`).get(cid(req))).n;
  send(res, views.campaigns(req, res, { rows, wallets: wallet.status(), optedIn }));
});

const campaignLimiter = sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 5, key: (req) => `c${req.user.company_id}`, message: 'Limite de 5 campanhas por hora atingido.' });
router.post('/campanhas', perm('notifications.send'), campaignLimiter, action(async (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 60);
  const message = String(req.body.message || '').trim().slice(0, 240);
  const audience = req.body.audience === 'reward_ready' ? 'reward_ready' : 'all';
  if (title.length < 3 || message.length < 5) throw new loyalty.DomainError('Preencha título e mensagem.');
  (await billing.assertCanSendCampaign(cid(req)));
  const r = await wallet.sendCampaign(cid(req), { title, message, audience, userId: req.user.id });
  (await audit(req, 'campaign.sent', 'campaign', r.id, { audience, targeted: r.targeted }));
  res.flash('ok', `Campanha enviada para ${r.targeted} cartão(ões).`);
  res.redirect('/app/campanhas');
}));

// ---------------- Relatórios ----------------
router.get('/relatorios', perm('reports.view'), async (req, res) => {
  const topCustomers = (await db().prepare(`SELECT c.id, c.name, k.lifetime_points, k.points_balance FROM cards k JOIN customers c ON c.id = k.customer_id
    WHERE k.company_id = ? ORDER BY k.lifetime_points DESC LIMIT 10`).all(cid(req)));
  const topRewards = (await db().prepare(`SELECT r.name, COUNT(*) AS n, -SUM(t.points) AS points FROM transactions t JOIN rewards r ON r.id = t.reward_id
    WHERE t.company_id = ? AND t.type = 'redeem' GROUP BY r.id ORDER BY n DESC LIMIT 10`).all(cid(req)));
  send(res, views.reports(req, res, { totals: (await loyalty.dashboard(cid(req))).totals, topCustomers, topRewards }));
});

router.get('/relatorios/exportar', perm('reports.export'), action(async (req, res) => {
  billing.assertCanExport(cid(req));
  const kind = String(req.query.tipo || '');
  const dateOk = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : undefined);
  const rows = (await loyalty.exportRows(cid(req), kind, { from: dateOk(req.query.de), to: dateOk(req.query.ate) }));
  (await audit(req, 'report.exported', 'report', kind, { rows: rows.length, from: req.query.de || null, to: req.query.ate || null }));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="clubpay-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' });
  res.send(loyalty.toCsv(rows));
}));

// ---------------- Equipe ----------------
router.get('/equipe', perm('users.manage'), async (req, res) => {
  const users = (await db().prepare(`SELECT * FROM users WHERE company_id = ? ORDER BY role = 'owner' DESC, name`).all(cid(req)));
  send(res, views.team(req, res, { users }));
});

function parsePerms(body) {
  const list = [].concat(body.permissions || []);
  return [...new Set(list.filter((p) => sec.PERMISSIONS[p]))];
}

router.post('/equipe', perm('users.manage'), action(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase();
  const role = req.body.role === 'admin' ? 'admin' : 'staff';
  if (name.length < 2 || !loyalty.isEmail(email)) throw new loyalty.DomainError('Informe nome e e-mail válidos.');
  const pwErr = sec.validatePasswordStrength(req.body.password);
  if (pwErr) throw new loyalty.DomainError(pwErr);
  if ((await db().prepare('SELECT 1 FROM users WHERE email = ?').get(email))) throw new loyalty.DomainError('Este e-mail já está em uso no ClubPay.');
  (await billing.assertCanAddUser(cid(req)));
  const perms = parsePerms(req.body);
  const id = (await db().prepare(`INSERT INTO users (company_id, name, email, password_hash, role, permissions) VALUES (?,?,?,?,?,?)`)
    .run(cid(req), name, email, sec.hashPassword(req.body.password), role, JSON.stringify(perms))).lastInsertRowid;
  (await audit(req, 'user.created', 'user', id, { email, role, permissions: perms }));
  res.flash('ok', `${name} foi adicionado(a) à equipe.`);
  res.redirect('/app/equipe');
}));

router.post('/equipe/:id', perm('users.manage'), action(async (req, res) => {
  const id = Number(req.params.id);
  const target = (await db().prepare('SELECT * FROM users WHERE id = ? AND company_id = ?').get(id, cid(req)));
  if (!target) throw new loyalty.DomainError('Usuário não encontrado.', 404);
  if (target.role === 'owner') throw new loyalty.DomainError('O proprietário não pode ser alterado.');
  const role = req.body.role === 'admin' ? 'admin' : 'staff';
  const perms = parsePerms(req.body);
  const active = id === req.user.id ? 1 : (req.body.active ? 1 : 0);
  if (active && !target.active) (await billing.assertCanAddUser(cid(req)));
  (await db().prepare('UPDATE users SET role = ?, permissions = ?, active = ? WHERE id = ? AND company_id = ?').run(role, JSON.stringify(perms), active, id, cid(req)));
  if (!active) (await db().prepare('DELETE FROM sessions WHERE user_id = ?').run(id));
  (await audit(req, 'user.updated', 'user', id, { role, permissions: perms, active: !!active }));
  res.flash('ok', 'Permissões atualizadas.');
  res.redirect('/app/equipe');
}));

// ---------------- Assinatura ----------------
router.get('/assinatura', async (req, res) => {
  send(res, views.billing(req, res, {
    status: res.locals.billing, history: (await billing.history(cid(req))), configured: billing.configured(),
    cycle: req.query.ciclo === 'anual' ? 'anual' : 'mensal',
  }));
});

const checkoutLimiter = sec.rateLimit({ windowMs: 10 * 60 * 1000, max: 10, key: (req) => `b${req.user.company_id}`, message: 'Muitas tentativas de pagamento. Aguarde alguns minutos.' });
router.post('/assinatura/pagar', perm('billing.manage'), checkoutLimiter, action(async (req, res) => {
  const plan = String(req.body.plan || '');
  const cycle = req.body.cycle === 'anual' ? 'anual' : 'mensal';
  const { url, orderNsu } = await billing.createCheckout(cid(req), req.user, plan, cycle);
  (await audit(req, 'billing.checkout', 'billing_order', orderNsu, { plan, cycle }));
  res.redirect(303, url);
}));

// A InfinitePay devolve a pessoa para cá depois do pagamento (?order_nsu=&transaction_nsu=&slug=…).
router.get('/assinatura/retorno', action(async (req, res) => {
  const orderNsu = String(req.query.order_nsu || '').slice(0, 80);
  const order = (await db().prepare('SELECT * FROM billing_orders WHERE order_nsu = ? AND company_id = ?').get(orderNsu, cid(req)));
  if (!order) throw new loyalty.DomainError('Pedido de pagamento não encontrado.');
  const r = await billing.confirmOrder(orderNsu, {
    transactionNsu: String(req.query.transaction_nsu || '').slice(0, 80),
    slug: String(req.query.slug || '').slice(0, 80),
  });
  if (r.paid) res.flash('ok', `Pagamento confirmado! Plano ${billing.PLANS[order.plan].name} ativo.`);
  else res.flash('error', 'O pagamento ainda não foi confirmado pela InfinitePay. Se você pagou com Pix, aguarde alguns instantes e recarregue esta página.');
  res.redirect('/app/assinatura');
}));

// ---------------- Auditoria e integrações ----------------
router.get('/auditoria', perm('audit.view'), async (req, res) => {
  const rows = (await db().prepare(`SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.company_id = ? ORDER BY a.id DESC LIMIT 300`).all(cid(req)));
  send(res, views.auditLog(req, res, { rows }));
});

router.get('/integracoes', perm('program.edit'), (req, res) => send(res, views.integrations(req, res, { wallets: wallet.status() })));

module.exports = router;

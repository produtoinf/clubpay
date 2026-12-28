'use strict';
const express = require('express');
const config = require('../config');
const dbm = require('../db');
const sec = require('../security');
const push = require('../services/push');
const loyalty = require('../services/loyalty');
const wallet = require('../wallet');
const views = require('../views/admin');
const { qrSvg } = require('./customer');
const settings = require('../services/settings');
const qrViews = require('../views/qrcode');
const billing = require('../services/billing');
const support = require('../services/support');
const whatsapp = require('../services/whatsapp');
const live = require('../services/live');
const supportViews = require('../views/support');

const router = express.Router();
const { requireAuth, requirePerm: perm, verifyCsrf, audit } = sec;
const db = () => dbm.get();
const cid = (req) => req.user.company_id;
const idem = () => sec.randomToken(12);

router.use(requireAuth);
router.use(verifyCsrf);
// Visualização pela equipe ClubPay: só leitura (nada é gravado, nada é exportado).
router.use((req, res, next) => {
  if (!req.session.readOnly) return next();
  if (req.method === 'GET' && !/\/exportar/.test(req.path)) return next();
  res.flash('error', 'Modo visualização da equipe ClubPay: nada pode ser alterado ou exportado.');
  res.redirect(sec.safeBack(req, '/app', '/app'));
});
// Assinatura: situação do plano para o aviso do painel; com o plano vencido, só Assinatura, Suporte e Minha conta abrem.
router.use((req, res, next) => {
  const st = billing.status(cid(req));
  res.locals.billing = st;
  if (st.state === 'expired' && !req.path.startsWith('/assinatura') && !req.path.startsWith('/suporte') && !req.path.startsWith('/avisos') && !req.path.startsWith('/conta')) {
    if (req.method === 'GET') return res.redirect('/app/assinatura');
    res.flash('error', 'O plano venceu. Renove a assinatura para continuar usando o painel.');
    return res.redirect('/app/assinatura');
  }
  next();
});
// Unidade do programa (pontos ou selos) para os textos do painel.
router.use((req, res, next) => {
  const program = loyalty.getProgram(cid(req));
  res.locals.unit = loyalty.unitOf(program);
  // Foto/logo do comércio (aparece no menu do painel)
  res.locals.logoUrl = program.logo_png ? `/marca/${req.user.company.slug}/logo.png?v=${encodeURIComponent(program.updated_at)}` : null;
  next();
});

/** Executa a ação; erros de negócio viram mensagem e voltam para `back`. */
function action(fn) {
  return async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (!e.expose) return next(e);
      res.flash('error', e.message);
      res.redirect(sec.safeBack(req, '/app', '/app'));
    }
  };
}
const send = (res, page) => res.send(String(page));

// ---------------- Visão geral ----------------
router.get('/', (req, res) => send(res, views.dashboard(req, res, loyalty.dashboard(cid(req)), wallet.status())));

// ---------------- Caixa ----------------
router.get('/caixa', perm('customers.view'), async (req, res, next) => {
  try {
    let card = null, ctx = null, redemption = null;
    const query = String(req.query.cartao || '').trim().slice(0, 40);
    if (query) {
      const found = loyalty.getCardBySerial(cid(req), query);
      if (found) { card = loyalty.getCard(cid(req), found.id); ctx = loyalty.getCardContextById(found.id); }
      else res.locals.flash = { type: 'error', message: 'Cartão não encontrado nesta empresa.' };
    }
    if (req.query.codigo && req.user.permissions.has('transactions.redeem')) {
      try { redemption = loyalty.lookupRedemption(cid(req), req.query.codigo); }
      catch (e) { if (!e.expose) throw e; res.locals.flash = { type: 'error', message: e.message }; }
    }
    send(res, views.counter(req, res, { card, ctx, redemption, query, idem: idem() }));
  } catch (e) { next(e); }
});

// ---------------- Pontos e resgates ----------------
function backTo(req, cardId) {
  if (req.body.back === 'caixa') {
    const card = loyalty.getCard(cid(req), cardId);
    return `/app/caixa?cartao=${encodeURIComponent(card.serial)}`;
  }
  return `/app/clientes/${loyalty.getCard(cid(req), cardId).customer_id}`;
}

router.post('/cartoes/:id/compra', perm('transactions.earn'), action((req, res) => {
  const cardId = Number(req.params.id);
  loyalty.getCard(cid(req), cardId); // garante que o cartão pertence à empresa
  const r = loyalty.earnPoints(cid(req), cardId, req.body.amount, { userId: req.user.id, idemKey: req.body.idem || null });
  if (!r.duplicate) audit(req, 'points.earn', 'card', cardId, { points: r.points, amount: req.body.amount });
  res.flash('ok', r.duplicate ? 'Esta compra já havia sido registrada (envio repetido ignorado).' : `Compra registrada: +${r.points} ${r.points === 1 ? r.unit.one : r.unit.many}.`);
  res.redirect(backTo(req, cardId));
}));

router.post('/cartoes/:id/resgate', perm('transactions.redeem'), action((req, res) => {
  const cardId = Number(req.params.id);
  loyalty.getCard(cid(req), cardId);
  const r = loyalty.redeemDirect(cid(req), cardId, req.body.reward_id, { userId: req.user.id, idemKey: req.body.idem || null });
  if (!r.duplicate) audit(req, 'reward.redeem', 'card', cardId, { reward: r.reward.name, points: r.reward.points_cost });
  res.flash('ok', r.duplicate ? 'Este resgate já havia sido registrado.' : `Resgate confirmado: ${r.reward.name}.`);
  res.redirect(backTo(req, cardId));
}));

router.post('/cartoes/:id/ajuste', perm('transactions.adjust'), action((req, res) => {
  const cardId = Number(req.params.id);
  loyalty.getCard(cid(req), cardId);
  const r = loyalty.adjustPoints(cid(req), cardId, req.body.points, req.body.note, { userId: req.user.id, idemKey: req.body.idem || null });
  if (!r.duplicate) audit(req, 'points.adjust', 'card', cardId, { points: Number(req.body.points), note: req.body.note });
  res.flash('ok', 'Ajuste aplicado.');
  res.redirect(backTo(req, cardId));
}));

router.post('/cartoes/:id/status', perm('cards.manage'), action((req, res) => {
  const cardId = Number(req.params.id);
  loyalty.setCardStatus(cid(req), cardId, req.body.status);
  audit(req, `card.${req.body.status}`, 'card', cardId);
  res.flash('ok', { active: 'Cartão reativado.', suspended: 'Cartão suspenso.', canceled: 'Cartão cancelado.' }[req.body.status]);
  res.redirect(backTo(req, cardId));
}));

router.post('/resgates/confirmar', perm('transactions.redeem'), action((req, res) => {
  const r = loyalty.confirmRedemption(cid(req), req.body.code, { userId: req.user.id });
  audit(req, 'reward.redeem_code', 'redemption', r.id, { code: r.code, reward: r.reward_name, points: r.points_cost });
  res.flash('ok', `Resgate confirmado: ${r.reward_name} para ${r.customer_name}.`);
  res.redirect('/app/caixa');
}));

// ---------------- Clientes ----------------
router.get('/clientes', perm('customers.view'), (req, res) => {
  const q = String(req.query.q || '').slice(0, 100);
  const page = Math.max(1, Number(req.query.p) || 1);
  const rows = loyalty.searchCustomers(cid(req), q, { limit: 51, offset: (page - 1) * 50 });
  send(res, views.customers(req, res, { rows: rows.slice(0, 50), q, page, hasMore: rows.length > 50 }));
});

router.get('/clientes/novo', perm('customers.edit'), (req, res) => send(res, views.customerForm(req, res, {})));

router.post('/clientes', perm('customers.edit'), (req, res, next) => {
  try {
    const r = loyalty.createCustomerWithCard(cid(req), req.body, { userId: req.user.id });
    audit(req, 'customer.created', 'customer', r.customerId);
    audit(req, 'card.issued', 'card', r.cardId);
    res.flash('ok', 'Cliente cadastrado e cartão emitido.');
    res.redirect(`/app/clientes/${r.customerId}`);
  } catch (e) {
    if (!e.expose) return next(e);
    res.status(400); send(res, views.customerForm(req, res, { values: req.body, error: e.message }));
  }
});

router.get('/clientes/:id', perm('customers.view'), async (req, res, next) => {
  try {
    const data = loyalty.getCustomer(cid(req), Number(req.params.id));
    const active = data.cards.find((c) => c.status !== 'canceled');
    const ctx = active ? loyalty.getCardContextById(active.id) : null;
    const cardLinkQr = active ? await qrSvg(`${config.baseUrl}/cartao/${active.public_token}`) : '';
    send(res, views.customerDetail(req, res, { ...data, ctx, cardLinkQr, idem: idem() }));
  } catch (e) {
    if (e.status === 404) { e.expose = true; }
    next(e);
  }
});

router.post('/clientes/:id', perm('customers.edit'), action((req, res) => {
  loyalty.updateCustomer(cid(req), Number(req.params.id), req.body);
  audit(req, 'customer.updated', 'customer', req.params.id);
  res.flash('ok', 'Dados atualizados.');
  res.redirect(`/app/clientes/${Number(req.params.id)}`);
}));

router.post('/clientes/:id/cartao', perm('cards.manage'), action((req, res) => {
  const r = loyalty.issueCard(cid(req), Number(req.params.id), req.user.id);
  audit(req, 'card.issued', 'card', r.cardId);
  res.flash('ok', 'Novo cartão emitido.');
  res.redirect(`/app/clientes/${Number(req.params.id)}`);
}));

// ---------------- Programa e recompensas ----------------
router.get('/programa', perm('program.edit'), (req, res) => {
  const program = loyalty.getProgram(cid(req));
  send(res, views.program(req, res, {
    program, logoUrl: program.logo_png ? `/marca/${req.user.company.slug}/logo.png?v=${encodeURIComponent(program.updated_at)}` : null,
    nextReward: loyalty.listRewards(cid(req), { onlyActive: true }).sort((a, b) => a.points_cost - b.points_cost)[0] || null,
  }));
});

router.post('/programa', perm('program.edit'), action((req, res) => {
  const fields = loyalty.updateProgram(cid(req), req.body);
  audit(req, 'program.updated', 'program', cid(req), fields);
  res.flash('ok', 'Programa salvo. Os cartões emitidos serão atualizados.');
  res.redirect('/app/programa');
}));

router.post('/programa/logo', perm('program.edit'), action((req, res) => {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.logo_base64 || ''));
  if (!m) throw new loyalty.DomainError('Escolha uma foto antes de salvar.');
  loyalty.setLogo(cid(req), Buffer.from(m[1], 'base64'));
  audit(req, 'program.logo_updated', 'program', cid(req));
  res.flash('ok', 'Foto do comércio atualizada. Os cartões nas carteiras serão atualizados.');
  res.redirect('/app/programa#foto');
}));

router.post('/programa/localizacao', perm('program.edit'), action((req, res) => {
  const r = loyalty.setStoreLocation(cid(req), { location: req.body.remove ? '' : req.body.location, message: req.body.message });
  audit(req, r ? 'program.location_updated' : 'program.location_removed', 'program', cid(req), r || undefined);
  res.flash('ok', r ? 'Localização salva. Os cartões nas carteiras serão atualizados.' : 'Aviso por proximidade desligado.');
  res.redirect('/app/programa#perto-da-loja');
}));

// ---------------- QR Code da loja (cartaz para imprimir) ----------------
const joinUrl = (req) => `${config.baseUrl}/c/${req.user.company.slug}`;
router.get('/qrcode', (req, res) => send(res, qrViews.qrPage(req, res, {
  program: loyalty.getProgram(cid(req)), rewards: loyalty.listRewards(cid(req), { onlyActive: true }), joinUrl: joinUrl(req), logoUrl: res.locals.logoUrl,
})));
router.get('/qrcode/qr.svg', (req, res) => res.type('svg').send(qrViews.qrSvg(joinUrl(req))));
router.get('/qrcode/qr.png', (req, res, next) => { qrViews.qrPng(joinUrl(req)).then((png) => res.type('png').send(png)).catch(next); });

router.get('/recompensas', perm('program.edit'), (req, res) => {
  const rows = loyalty.listRewards(cid(req));
  const edit = req.query.editar ? rows.find((r) => r.id === Number(req.query.editar)) || null : null;
  send(res, views.rewards(req, res, { rows, edit }));
});

router.post('/recompensas', perm('program.edit'), action((req, res) => {
  const id = loyalty.saveReward(cid(req), req.body);
  audit(req, 'reward.created', 'reward', id, { name: req.body.name, points_cost: req.body.points_cost });
  res.flash('ok', 'Recompensa criada.');
  res.redirect('/app/recompensas');
}));

router.post('/recompensas/:id', perm('program.edit'), action((req, res) => {
  loyalty.saveReward(cid(req), req.body, Number(req.params.id));
  audit(req, 'reward.updated', 'reward', req.params.id, { name: req.body.name, points_cost: req.body.points_cost, active: !!req.body.active });
  res.flash('ok', 'Recompensa atualizada.');
  res.redirect('/app/recompensas');
}));

// ---------------- Minha conta ----------------
const canRenameCompany = (req) => req.user.role === 'owner' || req.user.role === 'admin';
router.get('/conta', (req, res) => send(res, views.account(req, res, { canRenameCompany: canRenameCompany(req) })));

router.post('/conta/perfil', action((req, res) => {
  const name = String(req.body.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (name.length < 2) throw new loyalty.DomainError('Escreva o seu nome com pelo menos 2 letras.');
  db().prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  const changes = { name };
  if (canRenameCompany(req) && req.body.company_name !== undefined) {
    const companyName = String(req.body.company_name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (companyName.length < 2) throw new loyalty.DomainError('Escreva o nome da empresa com pelo menos 2 letras.');
    db().prepare('UPDATE companies SET name = ? WHERE id = ?').run(companyName, cid(req));
    changes.company_name = companyName;
  }
  audit(req, 'account.updated', 'user', req.user.id, changes);
  res.flash('ok', 'Dados atualizados.');
  res.redirect('/app/conta');
}));

// WhatsApp do assinante, para a equipe ClubPay fazer o acompanhamento
router.post('/conta/whatsapp', action((req, res) => {
  if (!canRenameCompany(req)) throw new loyalty.DomainError('Só o proprietário ou um administrador pode mudar o WhatsApp da empresa.');
  const number = whatsapp.clean(req.body.whatsapp);
  if (!number) throw new loyalty.DomainError('Informe um WhatsApp válido, com DDD.');
  whatsapp.assertFree(number, cid(req));
  db().prepare('UPDATE companies SET whatsapp = ? WHERE id = ?').run(number, cid(req));
  audit(req, 'account.whatsapp', 'company', cid(req));
  res.flash('ok', 'WhatsApp salvo. Obrigado!');
  res.redirect(sec.safeBack(req, '/app/conta', '/app'));
}));

const passwordLimiter = sec.rateLimit({ windowMs: 15 * 60 * 1000, max: 10, key: (req) => `pw${req.user.id}`, message: 'Muitas tentativas. Espere alguns minutos e tente de novo.' });
router.post('/conta/senha', passwordLimiter, action((req, res) => {
  const row = db().prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!sec.verifyPassword(String(req.body.current || ''), row.password_hash)) throw new loyalty.DomainError('A senha atual está incorreta.');
  const next = String(req.body.password || '');
  if (next !== String(req.body.confirm || '')) throw new loyalty.DomainError('A confirmação não bate com a nova senha.');
  const err = sec.validatePasswordStrength(next);
  if (err) throw new loyalty.DomainError(err);
  db().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(sec.hashPassword(next), req.user.id);
  // Desconecta os outros aparelhos; este continua logado.
  db().prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?').run(req.user.id, req.session.idHash);
  audit(req, 'account.password_changed', 'user', req.user.id);
  res.flash('ok', 'Senha alterada. Outros aparelhos conectados foram desconectados.');
  res.redirect('/app/conta');
}));

// ---------------- Suporte ----------------
const supportLimiter = sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 30, key: (req) => `s${req.user.id}`, message: 'Muitas mensagens em pouco tempo. Tente de novo mais tarde.' });
// Avisos de resposta do suporte
router.get('/avisos', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(support.ownerNotice(cid(req))); });
router.get('/avisos/vivo', (req, res) => live.connect(req, res, `app:${cid(req)}`, `app-${req.user.id}`));
router.post('/avisos/aparelho', (req, res) => {
  const who = req.user.id;
  if (req.body.off === '1') { push.removeDevice('app', who, req.body.endpoint); return res.json({ ok: true }); }
  const ok = push.addDevice('app', who, req.body);
  res.status(ok ? 200 : 400).json({ ok });
});
router.get('/suporte', (req, res) => send(res, supportViews.ownerList(req, res, { tickets: support.listForCompany(cid(req)), wa: settings.supportWhatsapp() })));
router.post('/suporte', supportLimiter, action(async (req, res) => {
  const id = support.createTicket(req.user, { subject: req.body.subject, body: req.body.body });
  audit(req, 'support.ticket_opened', 'support_ticket', id);
  res.flash('ok', 'Chamado enviado. A equipe ClubPay vai responder por aqui.');
  res.redirect(`/app/suporte/${id}`);
}));
router.get('/suporte/:id', (req, res, next) => {
  try {
    const t = support.getTicket(req.params.id, cid(req));
    if (!req.session.readOnly) support.markSeen(t); // a equipe olhando o painel não conta como leitura do comércio
    send(res, supportViews.ownerTicket(req, res, { t }));
  } catch (e) { next(e); }
});
router.post('/suporte/:id/responder', supportLimiter, action(async (req, res) => {
  const t = support.ownerReply(req.user, req.params.id, req.body.body);
  audit(req, 'support.ticket_replied', 'support_ticket', t.id);
  res.flash('ok', 'Mensagem enviada.');
  res.redirect(`/app/suporte/${t.id}`);
}));
router.post('/suporte/:id/encerrar', action(async (req, res) => {
  const t = support.setStatus(req.params.id, 'closed', cid(req));
  audit(req, 'support.ticket_closed', 'support_ticket', t.id);
  res.flash('ok', 'Chamado encerrado.');
  res.redirect(`/app/suporte/${t.id}`);
}));

// ---------------- Campanhas ----------------
router.get('/campanhas', perm('notifications.send'), (req, res) => {
  const rows = db().prepare('SELECT * FROM campaigns WHERE company_id = ? ORDER BY id DESC LIMIT 50').all(cid(req));
  const optedIn = db().prepare(`SELECT COUNT(*) AS n FROM cards k JOIN customers c ON c.id = k.customer_id
    WHERE k.company_id = ? AND k.status = 'active' AND c.marketing_consent = 1`).get(cid(req)).n;
  send(res, views.campaigns(req, res, { rows, wallets: wallet.status(), optedIn, pushCards: push.countCards(cid(req)) }));
});

const campaignLimiter = sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 5, key: (req) => `c${req.user.company_id}`, message: 'Limite de 5 campanhas por hora atingido.' });
router.post('/campanhas', perm('notifications.send'), campaignLimiter, action(async (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 60);
  const message = String(req.body.message || '').trim().slice(0, 240);
  const audience = req.body.audience === 'reward_ready' ? 'reward_ready' : 'all';
  if (title.length < 3 || message.length < 5) throw new loyalty.DomainError('Preencha título e mensagem.');
  billing.assertCanSendCampaign(cid(req));
  const r = await wallet.sendCampaign(cid(req), { title, message, audience, userId: req.user.id });
  audit(req, 'campaign.sent', 'campaign', r.id, { audience, targeted: r.targeted });
  res.flash('ok', `Campanha enviada para ${r.targeted} cartão(ões).`);
  res.redirect('/app/campanhas');
}));

// ---------------- Relatórios ----------------
router.get('/relatorios', perm('reports.view'), (req, res) => {
  const topCustomers = db().prepare(`SELECT c.id, c.name, k.lifetime_points, k.points_balance FROM cards k JOIN customers c ON c.id = k.customer_id
    WHERE k.company_id = ? ORDER BY k.lifetime_points DESC LIMIT 10`).all(cid(req));
  const topRewards = db().prepare(`SELECT r.name, COUNT(*) AS n, -SUM(t.points) AS points FROM transactions t JOIN rewards r ON r.id = t.reward_id
    WHERE t.company_id = ? AND t.type = 'redeem' GROUP BY r.id ORDER BY n DESC LIMIT 10`).all(cid(req));
  send(res, views.reports(req, res, { totals: loyalty.dashboard(cid(req)).totals, topCustomers, topRewards }));
});

router.get('/relatorios/exportar', perm('reports.export'), action((req, res) => {
  billing.assertCanExport(cid(req));
  const kind = String(req.query.tipo || '');
  const dateOk = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : undefined);
  const rows = loyalty.exportRows(cid(req), kind, { from: dateOk(req.query.de), to: dateOk(req.query.ate) });
  audit(req, 'report.exported', 'report', kind, { rows: rows.length, from: req.query.de || null, to: req.query.ate || null });
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="clubpay-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' });
  res.send(loyalty.toCsv(rows));
}));

// ---------------- Equipe ----------------
router.get('/equipe', perm('users.manage'), (req, res) => {
  const users = db().prepare(`SELECT * FROM users WHERE company_id = ? ORDER BY role = 'owner' DESC, name`).all(cid(req));
  send(res, views.team(req, res, { users }));
});

// Quem não é o proprietário só repassa permissões que já tem, e nunca as de equipe e de pagamento.
const OWNER_ONLY = new Set(['users.manage', 'billing.manage']);
function parsePerms(body, actor) {
  const list = [].concat(body.permissions || []);
  return [...new Set(list.filter((p) => sec.PERMISSIONS[p]
    && (actor.role === 'owner' || (actor.permissions.has(p) && !OWNER_ONLY.has(p)))))];
}

router.post('/equipe', perm('users.manage'), action((req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase();
  const role = req.body.role === 'admin' ? 'admin' : 'staff';
  if (name.length < 2 || !loyalty.isEmail(email)) throw new loyalty.DomainError('Informe nome e e-mail válidos.');
  const pwErr = sec.validatePasswordStrength(req.body.password);
  if (pwErr) throw new loyalty.DomainError(pwErr);
  if (db().prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new loyalty.DomainError('Este e-mail já está em uso no ClubPay.');
  billing.assertCanAddUser(cid(req));
  const perms = parsePerms(req.body, req.user);
  const id = db().prepare(`INSERT INTO users (company_id, name, email, password_hash, role, permissions) VALUES (?,?,?,?,?,?)`)
    .run(cid(req), name, email, sec.hashPassword(req.body.password), role, JSON.stringify(perms)).lastInsertRowid;
  audit(req, 'user.created', 'user', id, { email, role, permissions: perms });
  res.flash('ok', `${name} foi adicionado(a) à equipe.`);
  res.redirect('/app/equipe');
}));

router.post('/equipe/:id', perm('users.manage'), action((req, res) => {
  const id = Number(req.params.id);
  const target = db().prepare('SELECT * FROM users WHERE id = ? AND company_id = ?').get(id, cid(req));
  if (!target) throw new loyalty.DomainError('Usuário não encontrado.', 404);
  if (target.role === 'owner') throw new loyalty.DomainError('O proprietário não pode ser alterado.');
  if (id === req.user.id) throw new loyalty.DomainError('Você não pode mudar as suas próprias permissões. Peça ao proprietário.');
  const role = req.body.role === 'admin' ? 'admin' : 'staff';
  const perms = parsePerms(req.body, req.user);
  const active = req.body.active ? 1 : 0;
  if (active && !target.active) billing.assertCanAddUser(cid(req));
  db().prepare('UPDATE users SET role = ?, permissions = ?, active = ? WHERE id = ? AND company_id = ?').run(role, JSON.stringify(perms), active, id, cid(req));
  if (!active) db().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  audit(req, 'user.updated', 'user', id, { role, permissions: perms, active: !!active });
  res.flash('ok', 'Permissões atualizadas.');
  res.redirect('/app/equipe');
}));

// ---------------- Assinatura ----------------
router.get('/assinatura', (req, res) => {
  send(res, views.billing(req, res, {
    status: res.locals.billing, history: billing.history(cid(req)), configured: billing.configured(),
    cycle: req.query.ciclo === 'anual' ? 'anual' : 'mensal',
  }));
});

const checkoutLimiter = sec.rateLimit({ windowMs: 10 * 60 * 1000, max: 10, key: (req) => `b${req.user.company_id}`, message: 'Muitas tentativas de pagamento. Aguarde alguns minutos.' });
router.post('/assinatura/pagar', perm('billing.manage'), checkoutLimiter, action(async (req, res) => {
  const plan = String(req.body.plan || '');
  const cycle = req.body.cycle === 'anual' ? 'anual' : 'mensal';
  const { url, orderNsu } = await billing.createCheckout(cid(req), req.user, plan, cycle);
  audit(req, 'billing.checkout', 'billing_order', orderNsu, { plan, cycle });
  res.redirect(303, url);
}));

// A InfinitePay devolve a pessoa para cá depois do pagamento (?order_nsu=&transaction_nsu=&slug=…).
router.get('/assinatura/retorno', action(async (req, res) => {
  const orderNsu = String(req.query.order_nsu || '').slice(0, 80);
  const order = db().prepare('SELECT * FROM billing_orders WHERE order_nsu = ? AND company_id = ?').get(orderNsu, cid(req));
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
router.get('/auditoria', perm('audit.view'), (req, res) => {
  const rows = db().prepare(`SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.company_id = ? ORDER BY a.id DESC LIMIT 300`).all(cid(req));
  send(res, views.auditLog(req, res, { rows }));
});

router.get('/integracoes', perm('program.edit'), (req, res) => send(res, views.integrations(req, res, { wallets: wallet.status(), appleNotice: settings.appleNotice() })));

module.exports = router;

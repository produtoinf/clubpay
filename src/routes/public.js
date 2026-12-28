'use strict';
const express = require('express');
const dbm = require('../db');
const sec = require('../security');
const loyalty = require('../services/loyalty');
const mailer = require('../services/mailer');
const billing = require('../services/billing');
const config = require('../config');
const views = require('../views/public');
const i18n = require('../i18n');

const router = express.Router();

const loginLimiter = sec.rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: 'Muitas tentativas de login. Aguarde 15 minutos.' });
const signupLimiter = sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: 'Muitos cadastros a partir deste endereço. Tente mais tarde.' });

// Assistente de IA: a resposta chega aos poucos, em texto. O final vem depois de um \0: "ok", "ocupado" ou "erro".
const assistant = require('../services/assistant');
const legal = require('../views/legal');
const who = (req) => (req.user ? `u${req.user.id}` : req.ip);
const iaBurst = sec.rateLimit({ windowMs: 10 * 60 * 1000, max: 15, key: who });
const iaDay = sec.rateLimit({ windowMs: 24 * 3600 * 1000, max: 60, key: who });
router.post('/assistente', (req, res, next) => {
  // JSON de outro site exige autorização prévia do navegador (CORS), que não damos; o cabeçalho reforça.
  const from = req.get('sec-fetch-site');
  if ((from && from !== 'same-origin') || !req.is('application/json')) return res.status(403).send('Requisição inválida.');
  if (!assistant.available()) return res.status(404).send('Assistente desligado.');
  next();
}, iaBurst, iaDay, express.json({ limit: '64kb' }), async (req, res) => {
  let messages;
  try { messages = assistant.cleanMessages(req.body && req.body.messages); } catch (e) { return res.status(400).send(e.expose ? e.message : 'Conversa inválida.'); }
  if (!assistant.takeQuestion()) return res.status(429).send('Limite de hoje atingido.');
  const ctl = new AbortController();
  res.on('close', () => ctl.abort()); // fechou a janela: para de gastar
  res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  try {
    const end = await assistant.ask(messages, { inPanel: Boolean(req.user && req.body.painel), signal: ctl.signal, onText: (t) => res.write(t.replace(/\0/g, '')) });
    res.end(`\0${end}`);
  } catch (e) {
    if (ctl.signal.aborted) return;
    console.error('[ClubPay] assistente:', e.name, e.message);
    res.end('\0erro');
  }
});

router.get('/', (req, res) => res.send(i18n.page(req, res, views.landing({ user: req.user }))));

// Endereços da antiga vitrine estática (GitHub Pages), para links já divulgados continuarem funcionando.
const legacy = { '/index.html': '/', '/crie-seu-cartao.html': '/crie-seu-cartao', '/pagina-do-cliente.html': '/pagina-do-cliente' };
for (const [from, to] of Object.entries(legacy)) router.get(from, (req, res) => res.redirect(301, to));

router.get('/termos', (req, res) => res.send(i18n.page(req, res, legal.terms(res, req.user))));
router.get('/privacidade', (req, res) => res.send(i18n.page(req, res, legal.privacy(res, req.user))));

router.get('/pagina-do-cliente', (req, res) => res.send(String(views.clientDemo())));

router.get('/crie-seu-cartao', (req, res) => res.send(i18n.page(req, res, views.builder({ user: req.user }))));

const planParam = (v) => (billing.PLANS[String(v || '')] ? String(v) : '');
const cycleParam = (v) => (v === 'anual' ? 'anual' : 'mensal');

router.get('/cadastro', (req, res) => {
  if (req.user) return res.redirect('/app');
  res.send(i18n.page(req, res, views.signup(res, { plan: planParam(req.query.plano), cycle: cycleParam(req.query.ciclo), plans: billing.PLANS })));
});

router.post('/cadastro', signupLimiter, sec.verifyCsrf, async (req, res, next) => {
  const b = req.body || {};
  try {
    if (!b.accept) throw new loyalty.DomainError('É necessário aceitar os termos de uso.');
    const { companyId, userId } = loyalty.createCompany({
      companyName: b.company_name, ownerName: b.owner_name, email: b.email, password: b.password, whatsapp: b.whatsapp,
    });
    const user = dbm.get().prepare('SELECT * FROM users WHERE id = ?').get(userId);
    sec.audit(req, 'company.created', 'company', companyId, { email: user.email, terms: legal.VERSION }, companyId);
    sec.createSession(res, user, req);
    // Boas-vindas por e-mail: não atrasa nem derruba o cadastro se o envio falhar.
    mailer.sendWelcome(user.email, {
      ownerName: b.owner_name, companyName: b.company_name, trialDays: billing.TRIAL_DAYS,
      panelUrl: `${config.baseUrl}/app/programa`, plansUrl: `${config.baseUrl}/app/assinatura`,
    }).catch(() => {});
    // Plano escolhido na página inicial: vai direto para o pagamento com o valor do plano.
    const plan = planParam(b.plan);
    const cycle = cycleParam(b.cycle);
    if (plan && billing.configured()) {
      try {
        const { url, orderNsu } = await billing.createCheckout(companyId, user, plan, cycle);
        sec.audit(req, 'billing.checkout', 'billing_order', orderNsu, { plan, cycle }, companyId);
        return res.redirect(303, url);
      } catch (err) {
        console.error('[ClubPay] checkout após o cadastro:', err.message);
        res.flash('error', 'Conta criada, mas não foi possível abrir o pagamento agora. Escolha o plano em Assinatura.');
        return res.redirect('/app/assinatura');
      }
    }
    // Depois de criar a conta, a pessoa escolhe o plano (com os dias grátis para testar antes de pagar).
    res.flash('ok', `Conta criada! Escolha o seu plano. Você tem ${billing.TRIAL_DAYS} dias grátis para testar antes de pagar.`);
    res.redirect('/app/assinatura');
  } catch (e) {
    if (!e.expose) return next(e);
    res.status(400).send(i18n.page(req, res, views.signup(res, { values: b, error: e.message, plan: planParam(b.plan), cycle: cycleParam(b.cycle), plans: billing.PLANS })));
  }
});

router.get('/entrar', (req, res) => {
  if (req.user) return res.redirect('/app');
  res.send(i18n.page(req, res, views.login(res, { next: safeNext(req.query.next) })));
});

router.post('/entrar', loginLimiter, sec.verifyCsrf, (req, res) => {
  const db = dbm.get();
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 254);
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  const user = db.prepare(`SELECT u.*, c.status AS company_status, c.blocked AS company_blocked FROM users u JOIN companies c ON c.id = u.company_id WHERE u.email = ?`).get(email);
  const fail = (msg = 'E-mail ou senha incorretos.') => res.status(401).send(i18n.page(req, res, views.login(res, { email, error: msg, next })));

  if (!user) { sec.verifyPassword(password, sec.DUMMY_HASH); return fail(); }
  if (user.locked_until && new Date(user.locked_until + 'Z') > new Date()) {
    return fail('Conta bloqueada temporariamente após várias tentativas. Tente novamente em 15 minutos.');
  }
  if (!sec.verifyPassword(password, user.password_hash)) {
    const attempts = user.failed_logins + 1;
    db.prepare(`UPDATE users SET failed_logins = ?, locked_until = CASE WHEN ? >= 5 THEN datetime('now','+15 minutes') ELSE locked_until END WHERE id = ?`)
      .run(attempts >= 5 ? 0 : attempts, attempts, user.id);
    sec.audit(req, attempts >= 5 ? 'auth.locked' : 'auth.failed', 'user', user.id, null, user.company_id);
    return fail();
  }
  if (!user.active || user.company_status !== 'active') return fail('Acesso desativado. Fale com o administrador da empresa.');
  if (user.company_blocked) return fail('O acesso ao painel desta empresa está suspenso pela equipe ClubPay.');
  db.prepare(`UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`).run(user.id);
  // remove sessões expiradas do usuário
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').run(user.id, Date.now());
  sec.createSession(res, user, req);
  sec.audit(req, 'auth.login', 'user', user.id, null, user.company_id);
  res.redirect(next || '/app');
});

router.post('/sair', sec.verifyCsrf, (req, res) => {
  const viewing = req.session && req.session.readOnly;
  if (req.user && !viewing) sec.audit(req, 'auth.logout', 'user', req.user.id);
  sec.destroySession(req, res);
  // Fim da visualização da equipe: volta para a ficha da empresa na área adm.
  res.redirect(viewing ? `/adm/empresas/${req.user.company_id}` : '/');
});

/** Só permite redirecionar para caminhos internos do painel. */
function safeNext(v) {
  const s = String(v || '');
  return /^\/app(\/[\w\-/?=&%.]*)?$/.test(s) ? s : '';
}

module.exports = router;

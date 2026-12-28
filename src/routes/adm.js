'use strict';
/**
 * Área da equipe ClubPay (/adm), com login próprio (separado das contas dos comércios).
 * Só e-mails em ADMIN_EMAILS entram. Tudo o que a equipe faz fica em staff_audit.
 */
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const sec = require('../security');
const staff = require('../services/staff');
const support = require('../services/support');
const push = require('../services/push');
const live = require('../services/live');
const followup = require('../services/followup');
const followupMessages = require('../services/followup-messages');
const followupViews = require('../views/followup');
const door = require('../services/admindoor');
const twofactor = require('../services/twofactor');
const twofactorViews = require('../views/twofactor');
const analytics = require('../services/analytics');
const settings = require('../services/settings');
const wallet = require('../wallet');
const views = require('../views/adm');

const router = express.Router();
const send = (res, page) => res.send(String(page));
const loginLimiter = sec.rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: 'Muitas tentativas. Aguarde alguns minutos.' });
const codeLimiter = sec.rateLimit({ windowMs: 15 * 60 * 1000, max: 15, message: 'Muitas tentativas. Aguarde alguns minutos.' });
const accessLimiter = sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 5, message: 'Muitos pedidos de link. Tente de novo mais tarde.' });

// Nada da área adm vai para cache nem para buscadores.
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  req.staff = staff.loadStaff(req);
  next();
});

// Atalho instalado no celular: abre pela porta, porque o aplicativo da Tela de Início não herda os cookies do navegador.
router.get('/app.webmanifest', (req, res) => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'app', 'adm.webmanifest'), 'utf8'));
  res.type('application/manifest+json').send(JSON.stringify(req.staff ? { ...m, start_url: door.link('/adm') } : m));
});

// ---------------- Entrada (sem login) ----------------
/** Senha conferida: abre a sessão ou, com as duas etapas ligadas, pede o código antes. */
function enter(req, res, s) {
  twofactor.applyReset(s, req);
  if (twofactor.isOn(s.id)) { twofactor.openChallenge(res, s.id); return res.redirect('/adm/codigo'); }
  staff.openSession(res, req, s);
  staff.log(s, 'auth.login', null, null, req);
  return res.redirect('/adm');
}

router.get('/codigo', (req, res) => {
  if (req.staff) return res.redirect('/adm');
  return twofactor.challenged(req) ? send(res, twofactorViews.challenge(res)) : res.redirect('/adm/entrar');
});
router.post('/codigo', codeLimiter, sec.verifyCsrf, (req, res, next) => {
  const s = twofactor.challenged(req);
  if (!s) return send(res.status(401), views.login(res, { error: 'O tempo para digitar o código acabou. Entre de novo.' }));
  try {
    twofactor.spend(s.id, req.body.code, req);
    twofactor.closeChallenge(res, s.id);
    staff.openSession(res, req, s);
    staff.log(s, 'auth.login', null, null, req);
    return res.redirect('/adm');
  } catch (e) {
    if (!e.expose) return next(e);
    return send(res.status(e.status || 400), twofactorViews.challenge(res, { error: e.message }));
  }
});

router.get('/entrar', (req, res) => (req.staff ? res.redirect('/adm') : send(res, views.login(res))));

router.post('/entrar', loginLimiter, sec.verifyCsrf, (req, res, next) => {
  try {
    const s = staff.login(req.body.email, req.body.password);
    enter(req, res, s);
  } catch (e) {
    if (!e.expose) return next(e);
    res.status(e.status || 400);
    send(res, views.login(res, { email: String(req.body.email || '').slice(0, 254), error: e.message }));
  }
});

router.get('/acesso', (req, res) => send(res, views.access(res)));
router.post('/acesso', accessLimiter, sec.verifyCsrf, async (req, res, next) => {
  try { await staff.requestAccess(req.body.email); send(res, views.access(res, { sent: true })); } catch (e) { next(e); }
});

router.get('/senha/:token', (req, res) => {
  try {
    const row = staff.checkToken(req.params.token);
    send(res, views.setPassword(res, { token: req.params.token, email: row.email, isNew: staff.tokenIsNew(req.params.token) }));
  } catch (e) {
    send(res.status(400), views.login(res, { error: e.message }));
  }
});
router.post('/senha/:token', loginLimiter, sec.verifyCsrf, (req, res, next) => {
  const token = req.params.token;
  try {
    const s = staff.setPassword(token, { name: req.body.name, password: String(req.body.password || ''), confirm: String(req.body.confirm || '') });
    enter(req, res, s); // trocar a senha não pula as duas etapas
  } catch (e) {
    if (!e.expose) return next(e);
    let row = null;
    try { row = staff.checkToken(token); } catch { /* link inválido */ }
    if (!row) return send(res.status(400), views.login(res, { error: e.message }));
    send(res.status(400), views.setPassword(res, { token, email: row.email, isNew: staff.tokenIsNew(token), error: e.message }));
  }
});

// ---------------- Daqui para baixo: só com login da equipe ----------------
router.use((req, res, next) => {
  if (!req.staff) return res.redirect('/adm/entrar');
  // Os formulários da área adm usam o token da sessão da equipe.
  res.locals.csrf = req.staff.csrf;
  if (req.method === 'POST') {
    const sent = String((req.body && req.body._csrf) || '');
    if (!sent || !sec.safeEqual(sent, req.staff.csrf)) {
      return res.status(403).send('Sessão expirada ou requisição inválida (CSRF). Volte e tente novamente.');
    }
  }
  next();
});

function action(fn) {
  return async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (!e.expose) return next(e);
      res.flash('error', e.message);
      res.redirect(sec.safeBack(req, '/adm', '/adm'));
    }
  };
}

router.post('/sair', (req, res) => {
  staff.log(req.staff, 'auth.logout', null, null, req);
  staff.closeSession(req, res);
  res.redirect('/adm/entrar');
});

router.get('/', (req, res) => {
  const range = [7, 30, 90].includes(Number(req.query.periodo)) ? Number(req.query.periodo) : 30;
  const a = analytics.report(range);
  send(res, views.overview(req, res, { o: staff.overview(), a, converted: staff.convertedBetween(a.from, a.to) }));
});

// Verificação em duas etapas (cada pessoa cuida da sua)
const security = (fn) => (req, res, next) => {
  let codes = null, error = null;
  try { codes = fn(req) || null; } catch (e) {
    if (!e.expose) return next(e);
    error = e.message; res.status(e.status || 400);
  }
  return send(res, twofactorViews.page(req, res, { s: twofactor.state(req.staff.id), codes, error }));
};
router.get('/seguranca', security(() => null));
router.post('/seguranca/iniciar', loginLimiter, security((req) => { staff.login(req.staff.email, req.body.password); twofactor.start(req.staff.id); }));
router.post('/seguranca/confirmar', codeLimiter, security((req) => twofactor.confirm(req.staff, req.body.code, req)));
router.post('/seguranca/codigos', codeLimiter, security((req) => twofactor.renewBackups(req.staff, req.body.code, req)));
router.post('/seguranca/desligar', codeLimiter, security((req) => { twofactor.disable(req.staff, req.body.code, req); }));

// Empresas
router.get('/empresas', (req, res) => {
  const q = String(req.query.q || '').slice(0, 80);
  const state = staff.STATE_FILTERS.includes(req.query.situacao) ? req.query.situacao : '';
  const noWhatsapp = req.query.whatsapp === 'sem';
  send(res, views.companies(req, res, { rows: staff.companies({ q, state, noWhatsapp }), q, state, noWhatsapp }));
});
router.get('/empresas/:id', (req, res, next) => {
  try {
    const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    send(res, views.companyDetail(req, res, { c: staff.company(req.params.id), today, followupCard: followupViews.companyCard(res, followup.forCompany(req.params.id)) }));
  } catch (e) { next(e); }
});
const back = (req) => `/adm/empresas/${Number(req.params.id) || ''}`;
router.post('/empresas/:id/plano', action((req, res) => {
  staff.grantPlan(req.staff, req, req.params.id, { plan: req.body.plan, until: req.body.until });
  res.flash('ok', 'Plano salvo.');
  res.redirect(back(req));
}));
router.post('/empresas/:id/tirar-plano', action((req, res) => {
  staff.removePlan(req.staff, req, req.params.id);
  res.flash('ok', 'Plano retirado.');
  res.redirect(back(req));
}));
router.post('/empresas/:id/teste', action((req, res) => {
  const until = staff.extendTrial(req.staff, req, req.params.id, req.body.days);
  res.flash('ok', `Teste grátis estendido até ${until.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`);
  res.redirect(back(req));
}));
router.post('/empresas/:id/bloquear', action((req, res) => {
  staff.setBlocked(req.staff, req, req.params.id, true);
  res.flash('ok', 'Painel bloqueado. Todos da empresa foram desconectados.');
  res.redirect(back(req));
}));
router.post('/empresas/:id/desbloquear', action((req, res) => {
  staff.setBlocked(req.staff, req, req.params.id, false);
  res.flash('ok', 'Painel desbloqueado.');
  res.redirect(back(req));
}));
router.post('/empresas/:id/usuarios/:userId/senha', action((req, res) => {
  const u = staff.resetUserPassword(req.staff, req, req.params.id, req.params.userId, { password: req.body.password, confirm: req.body.confirm });
  res.flash('ok', `Senha de ${u.name} trocada. Os aparelhos dessa pessoa foram desconectados. Passe a nova senha para ela por um canal seguro.`);
  res.redirect(back(req));
}));
router.post('/empresas/:id/visualizar', action((req, res) => {
  staff.viewAs(req.staff, req, res, req.params.id);
  res.redirect('/app');
}));

// Usuários
router.get('/usuarios', (req, res) => {
  const q = String(req.query.q || '').slice(0, 80);
  send(res, views.users(req, res, { rows: staff.users({ q }), q }));
});

// Follow-up
router.get('/followup', (req, res) => {
  const q = String(req.query.q || '').slice(0, 80);
  const tab = followup.TABS.includes(req.query.aba) ? req.query.aba : 'hoje';
  send(res, followupViews.page(req, res, { ...followup.list({ tab, q }), tab, q }));
});
router.get('/followup/mensagens', (req, res) => send(res, followupViews.messagesPage(req, res)));
router.post('/followup/mensagens', action((req, res) => {
  const id = String(req.body.id || '');
  if (req.body.remove === '1') followupMessages.remove(id); else followupMessages.save(id, req.body);
  staff.log(req.staff, 'followup.messages', null, null, req);
  res.flash('ok', req.body.remove === '1' ? 'Pronto, mensagem atualizada.' : 'Mensagem salva.');
  res.redirect('/adm/followup/mensagens');
}));
router.post('/followup/:id', action((req, res) => {
  const c = followup.save(req.staff, req.params.id, req.body);
  staff.log(req.staff, 'followup.saved', c.id, null, req);
  res.flash('ok', c.next_on ? `Contato com ${c.name} salvo. Retorno em ${c.next_on.split('-').reverse().join('/')}.` : `Contato com ${c.name} salvo.`);
  // Volta para onde a pessoa estava (só páginas do follow-up ou da empresa)
  const to = String(req.body.back || '');
  res.redirect(/^\/adm\/(followup\?aba=[a-z]+(&q=[\w%.~!*'()-]*)?|empresas\/\d+#followup)$/.test(to) ? to : '/adm/followup');
}));

// Avisos de chamados: o sino pergunta de tempos em tempos; o aparelho recebe mesmo com o site fechado
router.get('/avisos', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(support.staffNotice()); });
router.get('/avisos/vivo', (req, res) => live.connect(req, res, 'adm', `adm-${req.staff.id}`));
router.post('/avisos/aparelho', (req, res) => {
  const who = req.staff.id;
  if (req.body.off === '1') { push.removeDevice('adm', who, req.body.endpoint); return res.json({ ok: true }); }
  const ok = push.addDevice('adm', who, req.body);
  res.status(ok ? 200 : 400).json({ ok });
});

// Chamados
router.get('/chamados', (req, res) => {
  const q = String(req.query.status || 'open');
  const status = ['open', 'answered', 'closed'].includes(q) ? q : '';
  send(res, views.tickets(req, res, { rows: support.listAll({ status }), counts: support.counts(), status }));
});
router.get('/chamados/:id', (req, res, next) => {
  try { send(res, views.ticket(req, res, { t: support.getTicket(req.params.id) })); } catch (e) { next(e); }
});
router.post('/chamados/:id/responder', action((req, res) => {
  const close = req.body.close === '1';
  const t = support.staffReply(req.staff, req.params.id, req.body.body, { close });
  staff.log(req.staff, close ? 'support.staff_closed' : 'support.staff_replied', t.company_id, { ticket: t.id }, req);
  res.flash('ok', close ? 'Resposta enviada e chamado encerrado.' : 'Resposta enviada.');
  res.redirect(`/adm/chamados/${t.id}`);
}));
router.post('/chamados/:id/situacao', action((req, res) => {
  const status = req.body.status === 'open' ? 'open' : 'closed';
  const t = support.setStatus(req.params.id, status);
  staff.log(req.staff, status === 'open' ? 'support.staff_reopened' : 'support.staff_closed', t.company_id, { ticket: t.id }, req);
  res.flash('ok', status === 'open' ? 'Chamado reaberto.' : 'Chamado encerrado.');
  res.redirect(`/adm/chamados/${t.id}`);
}));

// Carteiras digitais: aviso da Apple Wallet para as lojas
router.get('/carteiras', (req, res) => send(res, views.wallets(req, res, { notice: settings.appleNotice(), status: wallet.status() })));
router.post('/carteiras/aviso-apple', action((req, res) => {
  const v = settings.setAppleNotice({ on: req.body.on === '1', days: req.body.days });
  staff.log(req.staff, v.on ? 'settings.apple_notice_on' : 'settings.apple_notice_off', null, { days: v.days }, req);
  res.flash('ok', v.on ? 'Aviso ativado. As lojas já estão vendo.' : 'Aviso desativado.');
  res.redirect('/adm/carteiras');
}));

// Assistente de IA
const assistant = require('../services/assistant');
router.get('/assistente', (req, res) => send(res, views.assistant(req, res, { conf: settings.assistant(), configured: assistant.configured(), usage: assistant.usage() })));
router.post('/assistente', action((req, res) => {
  const v = settings.setAssistant({ on: req.body.on === '1', daily: req.body.daily });
  staff.log(req.staff, v.on ? 'settings.assistant_on' : 'settings.assistant_off', null, { daily: v.daily }, req);
  res.flash('ok', v.on ? 'Assistente ligado.' : 'Assistente desligado.');
  res.redirect('/adm/assistente');
}));

// Termos e privacidade: e-mail público de contato
router.get('/documentos', (req, res) => send(res, views.documents(req, res, { email: settings.contact(), wa: settings.supportWhatsapp() })));
router.post('/documentos', action((req, res) => {
  const email = settings.setContact(req.body.email);
  staff.log(req.staff, 'settings.contact', null, null, req);
  res.flash('ok', email ? 'E-mail salvo. Ele já aparece nas duas páginas.' : 'E-mail retirado das páginas.');
  res.redirect('/adm/documentos');
}));

router.post('/documentos/whatsapp', action((req, res) => {
  const v = settings.setSupportWhatsapp({ number: req.body.number, hours: req.body.hours });
  staff.log(req.staff, 'settings.support_whatsapp', null, null, req);
  res.flash('ok', v.number ? 'WhatsApp salvo. As lojas já veem o botão em Suporte.' : 'WhatsApp retirado do painel das lojas.');
  res.redirect('/adm/documentos');
}));

// Atividade
router.get('/atividade', (req, res) => send(res, views.activity(req, res, { rows: staff.activity() })));

module.exports = router;

'use strict';
/** Área da equipe ClubPay: fila de chamados de suporte e lista de empresas. Só para e-mails em ADMIN_EMAILS. */
const express = require('express');
const sec = require('../security');
const support = require('../services/support');
const views = require('../views/support');

const router = express.Router();
const { requireAuth, verifyCsrf, audit } = sec;
const send = (res, page) => res.send(String(page));

router.use(requireAuth);
router.use((req, res, next) => {
  if (support.isStaff(req.user)) return next();
  // Não revela que a área existe para quem não é da equipe.
  const err = new Error('O endereço acessado não existe.');
  err.status = 404;
  next(err);
});
router.use(verifyCsrf);

function action(fn) {
  return async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (!e.expose) return next(e);
      res.flash('error', e.message);
      res.redirect(req.params.id ? `/adm/chamados/${Number(req.params.id) || ''}` : '/adm');
    }
  };
}

router.get('/', (req, res) => {
  const q = String(req.query.status || 'open');
  const status = ['open', 'answered', 'closed'].includes(q) ? q : '';
  send(res, views.admTickets(req, res, { tickets: support.listAll({ status }), counts: support.counts(), status }));
});

router.get('/chamados/:id', (req, res, next) => {
  try { send(res, views.admTicket(req, res, { t: support.getTicket(req.params.id) })); } catch (e) { next(e); }
});

router.post('/chamados/:id/responder', action(async (req, res) => {
  const close = req.body.close === '1';
  const t = support.staffReply(req.user, req.params.id, req.body.body, { close });
  audit(req, 'support.staff_replied', 'support_ticket', t.id, { close, company_id: t.company_id });
  res.flash('ok', close ? 'Resposta enviada e chamado encerrado.' : 'Resposta enviada.');
  res.redirect(`/adm/chamados/${t.id}`);
}));

router.post('/chamados/:id/situacao', action(async (req, res) => {
  const status = req.body.status === 'open' ? 'open' : 'closed';
  const t = support.setStatus(req.params.id, status);
  audit(req, `support.staff_${status === 'open' ? 'reopened' : 'closed'}`, 'support_ticket', t.id, { company_id: t.company_id });
  res.flash('ok', status === 'open' ? 'Chamado reaberto.' : 'Chamado encerrado.');
  res.redirect(`/adm/chamados/${t.id}`);
}));

router.get('/empresas', (req, res) => send(res, views.admCompanies(req, res, { companies: support.companies() })));

module.exports = router;

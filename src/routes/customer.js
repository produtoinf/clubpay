'use strict';
const express = require('express');
const QRCode = require('qrcode');
const config = require('../config');
const sec = require('../security');
const loyalty = require('../services/loyalty');
const wallet = require('../wallet');
const { solidPng } = require('../wallet/assets');
const views = require('../views/customer');

const router = express.Router();
const publicLimiter = sec.rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Muitas solicitações. Aguarde alguns minutos.' });

const qrSvg = (text) => QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } });
const logoUrlFor = (program, slug) => (program.logo_png ? `/marca/${slug}/logo.png` : null);

// Logotipo público (usado pela página do cliente e pela Google Wallet, que exige URL pública)
router.get('/marca/:slug/logo.png', (req, res) => {
  const company = loyalty.getCompanyBySlug(req.params.slug);
  if (!company) return res.sendStatus(404);
  const program = loyalty.getProgram(company.id);
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
  res.send(program.logo_png || solidPng(320, 320, program.bg_color));
});

// Cadastro do cliente
router.get('/c/:slug', (req, res) => {
  const company = loyalty.getCompanyBySlug(req.params.slug);
  if (!company) return res.status(404).send('Programa não encontrado.');
  const program = loyalty.getProgram(company.id);
  res.send(String(views.join(res, { company, program, logoUrl: logoUrlFor(program, company.slug) })));
});

router.post('/c/:slug', publicLimiter, sec.verifyCsrf, (req, res, next) => {
  const company = loyalty.getCompanyBySlug(req.params.slug);
  if (!company) return res.status(404).send('Programa não encontrado.');
  const program = loyalty.getProgram(company.id);
  const b = req.body || {};
  try {
    if (!b.privacy) throw new loyalty.DomainError('É necessário concordar com o uso dos dados para participar.');
    if (!b.email) throw new loyalty.DomainError('Informe seu e-mail.');
    const result = loyalty.createCustomerWithCard(company.id, b);
    sec.audit(req, 'customer.self_signup', 'customer', result.customerId, null, company.id);
    res.redirect(303, `/cartao/${result.public_token}?novo=1`);
  } catch (e) {
    if (!e.expose) return next(e);
    if (e.status === 409) return res.send(String(views.joinExists(program, company)));
    if (e.status === 402) e.message = 'As inscrições neste programa estão temporariamente fechadas. Fale com o estabelecimento.';
    res.status(400).send(String(views.join(res, { company, program, values: b, error: e.message, logoUrl: logoUrlFor(program, company.slug) })));
  }
});

// Página do cartão
async function renderCard(req, res, extra = {}) {
  const ctx = loyalty.getCardContextByToken(req.params.token);
  if (!ctx) return res.status(404).send('Cartão não encontrado.');
  const wallets = wallet.status();
  let googleUrl = null;
  if (wallets.google.configured && ctx.card.status === 'active') {
    try { googleUrl = wallet.google.saveUrl(ctx); } catch (e) { console.error('[google] saveUrl:', e.message); }
  }
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.send(String(views.card(res, {
    ctx, wallets, googleUrl,
    qrSvg: await qrSvg(`CP:${ctx.card.serial}`),
    logoUrl: logoUrlFor(ctx.program, ctx.card.company_slug),
    created: req.query.novo === '1',
    ...extra,
  })));
}

router.get('/cartao/:token', (req, res, next) => renderCard(req, res).catch(next));

router.post('/cartao/:token/resgatar', publicLimiter, sec.verifyCsrf, async (req, res, next) => {
  try {
    const redemption = loyalty.requestRedemption(req.params.token, req.body.reward_id);
    await renderCard(req, res, { redemption, redemptionQr: await qrSvg(redemption.code) });
  } catch (e) {
    if (!e.expose) return next(e);
    res.status(400);
    renderCard(req, res, { error: e.message }).catch(next);
  }
});

// Download do passe da Apple Wallet
router.get('/cartao/:token/apple.pkpass', (req, res) => {
  const ctx = loyalty.getCardContextByToken(req.params.token);
  if (!ctx) return res.sendStatus(404);
  if (!wallet.apple.isConfigured()) return res.status(503).send('Apple Wallet não configurada nesta instalação do ClubPay.');
  if (ctx.card.status !== 'active') return res.status(409).send('Cartão inativo.');
  res.set({
    'Content-Type': 'application/vnd.apple.pkpass',
    'Content-Disposition': `attachment; filename="${ctx.card.serial}.pkpass"`,
    'Last-Modified': new Date(ctx.card.updated_at * 1000).toUTCString(),
    'Cache-Control': 'no-store',
  });
  res.send(wallet.apple.buildPkpass(ctx));
});

module.exports = { router, qrSvg, baseUrl: config.baseUrl };

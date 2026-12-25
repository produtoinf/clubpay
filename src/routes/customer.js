'use strict';
const express = require('express');
const QRCode = require('qrcode');
const config = require('../config');
const sec = require('../security');
const loyalty = require('../services/loyalty');
const wallet = require('../wallet');
const { letterPng } = require('../wallet/assets');
const push = require('../services/push');
const { storePreview } = require('../services/preview');
const views = require('../views/customer');
const joinViews = require('../views/join');
const mailer = require('../services/mailer');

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
  res.send(program.logo_png || letterPng(320, company.name, program.fg_color, program.bg_color));
});

// Imagem do link da loja no WhatsApp, Instagram etc.
router.get('/marca/:slug/previa.png', (req, res) => {
  const company = loyalty.getCompanyBySlug(req.params.slug);
  if (!company) return res.sendStatus(404);
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=300' });
  res.send(storePreview(company, loyalty.getProgram(company.id)));
});

// Cadastro do cliente
router.get('/c/:slug', (req, res) => {
  const company = loyalty.getCompanyBySlug(req.params.slug);
  if (!company) return res.status(404).send('Programa não encontrado.');
  const program = loyalty.getProgram(company.id);
  res.send(String(joinViews.join(res, { company, program, rewards: loyalty.listRewards(company.id, { onlyActive: true }), logoUrl: logoUrlFor(program, company.slug), mailOn: mailer.configured() })));
});

const cardUrl = (token) => `${config.baseUrl}/cartao/${token}`;
const mailInfo = (company, program, name) => ({ name, companyName: company.name, programName: program.name, accent: joinViews.accentFor(program.bg_color) });

router.post('/c/:slug', publicLimiter, sec.verifyCsrf, async (req, res, next) => {
  const company = loyalty.getCompanyBySlug(req.params.slug);
  if (!company) return res.status(404).send('Programa não encontrado.');
  const program = loyalty.getProgram(company.id);
  const rewards = loyalty.listRewards(company.id, { onlyActive: true });
  const logoUrl = logoUrlFor(program, company.slug);
  const b = req.body || {};
  try {
    if (!String(b.email || '').trim()) throw new loyalty.DomainError('Informe seu e-mail.');
    if (!b.privacy) throw new loyalty.DomainError('Para participar, aceite a política de privacidade.');
    const result = loyalty.createCustomerWithCard(company.id, { name: b.name, email: b.email, marketing_consent: b.marketing_consent, birth_day: b.birth_day, birth_month: b.birth_month });
    sec.audit(req, 'customer.self_signup', 'customer', result.customerId, null, company.id);
    const sent = await mailer.sendCardLink(String(b.email).trim().toLowerCase(), { ...mailInfo(company, program, b.name), cardUrl: cardUrl(result.public_token) });
    res.redirect(303, `/cartao/${result.public_token}/pronto${sent ? '?email=1' : ''}`);
  } catch (e) {
    if (!e.expose) return next(e);
    if (e.status === 409) {
      // Reenvia o link só para o próprio e-mail cadastrado; nada é mostrado na tela.
      const found = loyalty.findActiveCardByEmail(company.id, b.email);
      const sent = found ? await mailer.sendCardLink(found.email, { ...mailInfo(company, program, found.name), cardUrl: cardUrl(found.public_token) }) : false;
      return res.send(String(joinViews.joinExists(res, { company, program, rewards, logoUrl, emailSent: sent })));
    }
    if (e.status === 402) e.message = 'As inscrições neste programa estão temporariamente fechadas. Fale com o estabelecimento.';
    res.status(400).send(String(joinViews.join(res, { company, program, rewards, values: b, error: e.message, logoUrl, mailOn: mailer.configured() })));
  }
});

// Cartão pronto (logo depois do cadastro)
router.get('/cartao/:token/pronto', (req, res) => {
  const ctx = loyalty.getCardContextByToken(req.params.token);
  if (!ctx) return res.status(404).send('Cartão não encontrado.');
  const wallets = wallet.status();
  let googleUrl = null;
  if (wallets.google.configured && ctx.card.status === 'active') {
    try { googleUrl = wallet.google.saveUrl(ctx); } catch (e) { console.error('[google] saveUrl:', e.message); }
  }
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.send(String(joinViews.joinDone(res, {
    ctx, wallets, googleUrl, logoUrl: logoUrlFor(ctx.program, ctx.card.company_slug),
    emailSent: req.query.email === '1', optinDone: req.query.avisos === '1',
  })));
});

// Avisos de presentes e novidades: o próprio cliente liga ou desliga
router.post('/cartao/:token/avisos', publicLimiter, sec.verifyCsrf, (req, res, next) => {
  try {
    const on = req.body.on === '1';
    const row = loyalty.setMarketingConsentByToken(req.params.token, on);
    if (!on) push.unsubscribeCard(row.card_id);
    sec.audit(req, on ? 'customer.optin' : 'customer.optout', 'customer', row.customer_id, null, row.company_id);
    if (req.body.volta === 'pronto') return res.redirect(303, `/cartao/${req.params.token}/pronto${on ? '?avisos=1' : ''}`);
    res.redirect(303, `/cartao/${req.params.token}?avisos=${on ? 'on' : 'off'}#avisos`);
  } catch (e) {
    if (!e.expose) return next(e);
    res.status(e.status || 400).send(e.message);
  }
});

// Mensagens da loja neste celular: guarda o aparelho. O toque no botão é a autorização do cliente.
router.post('/cartao/:token/push', publicLimiter, sec.verifyCsrf, (req, res, next) => {
  try {
    const ctx = loyalty.getCardContextByToken(req.params.token);
    if (!ctx || ctx.card.status !== 'active') return res.status(404).json({ ok: false });
    if (!push.subscribe(ctx.card.id, req.body)) return res.status(400).json({ ok: false });
    if (!ctx.card.marketing_consent) {
      const row = loyalty.setMarketingConsentByToken(req.params.token, true);
      sec.audit(req, 'customer.optin', 'customer', row.customer_id, null, row.company_id);
    }
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// Instalação do cartão na tela de início (o iPhone só aceita notificações de páginas instaladas)
router.get('/cartao/:token/app.webmanifest', (req, res) => {
  const ctx = loyalty.getCardContextByToken(req.params.token);
  if (!ctx) return res.sendStatus(404);
  const url = `/cartao/${ctx.card.public_token}`;
  res.type('application/manifest+json').send(JSON.stringify({
    id: url, name: ctx.program.name, short_name: ctx.card.company_name.slice(0, 24), lang: 'pt-BR', start_url: url, scope: '/', display: 'standalone',
    background_color: ctx.program.bg_color, theme_color: ctx.program.bg_color,
    icons: [{ src: `/marca/${ctx.card.company_slug}/logo.png?v=${encodeURIComponent(ctx.program.updated_at)}`, sizes: 'any', type: 'image/png' }],
  }));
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
    avisos: ['on', 'off'].includes(req.query.avisos) ? req.query.avisos : null,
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

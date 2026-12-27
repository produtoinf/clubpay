'use strict';
const path = require('node:path');
const express = require('express');
const config = require('./config');
const sec = require('./security');
const loyalty = require('./services/loyalty');
const wallet = require('./wallet');
const views = require('./views/public');
const i18n = require('./i18n');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(sec.securityHeaders);

  // Web service da Apple Wallet (JSON, autenticação própria "ApplePass", sem cookies/CSRF)
  app.use('/wallet/apple', wallet.apple.router(loyalty));

  // Aviso de pagamento da InfinitePay (JSON, sem cookies/CSRF). Não é assinado: cada aviso é conferido no /payment_check.
  const billing = require('./services/billing');
  const webhookLimiter = sec.rateLimit({ windowMs: 60 * 1000, max: 60, message: 'Muitas requisições.' });
  app.post('/webhooks/infinitepay', webhookLimiter, express.json({ limit: '64kb' }), async (req, res) => {
    const b = req.body || {};
    try {
      const r = await billing.confirmOrder(String(b.order_nsu || '').slice(0, 80), {
        transactionNsu: String(b.transaction_nsu || '').slice(0, 80),
        slug: String(b.invoice_slug || b.slug || '').slice(0, 80),
      });
      res.status(200).json({ ok: true, paid: r.paid });
    } catch (e) {
      if (!e.expose) console.error(e);
      // Fora de 2xx a InfinitePay tenta de novo; 400 é o recomendado para erro.
      res.status(400).json({ ok: false });
    }
  });

  app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: config.isProd ? '7d' : 0 }));
  // Na raiz para valer em todas as páginas do cartão; sem cache longo para o navegador pegar versões novas.
  app.get('/sw.js', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'sw.js'), { cacheControl: false, headers: { 'Cache-Control': 'no-cache' } }));
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  const door = require('./services/admindoor');
  if (door.status() === 'invalid') console.warn('[ClubPay] ADMIN_PATH ignorado: use de 10 a 60 letras minúsculas, números e hífen, com pelo menos um número.');
  app.use(door.entrance);

  app.use(express.urlencoded({ extended: false, limit: '1mb', parameterLimit: 200 }));
  app.use(sec.loadSession);
  app.use(sec.ensureCsrf);
  app.use(flash);
  app.use(i18n.middleware);
  app.use(require('./services/analytics').middleware);

  app.use(require('./routes/public'));
  app.use(require('./routes/customer').router);
  app.use('/app', require('./routes/admin'));
  app.use('/adm', door.guard(require('./routes/adm')));

  app.use((req, res) => res.status(404).send(i18n.page(req, res, views.errorPage(404, 'O endereço acessado não existe.'))));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    const msg = err.expose || status === 403 ? err.message : status === 413 ? 'Arquivo ou formulário grande demais.' : 'Erro inesperado. Tente novamente.';
    res.status(status).send(i18n.page(req, res, views.errorPage(status, msg)));
  });
  return app;
}

/** Mensagens de confirmação/erro após redirecionamentos (cookie de curta duração). */
function flash(req, res, next) {
  const raw = sec.parseCookies(req.headers.cookie).clubpay_flash;
  if (raw) {
    try { res.locals.flash = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')); } catch { /* ignora */ }
    res.append('Set-Cookie', `clubpay_flash=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${config.isProd ? '; Secure' : ''}`);
  }
  res.flash = (type, message) => {
    const v = Buffer.from(JSON.stringify({ type, message: String(message).slice(0, 300) })).toString('base64url');
    res.append('Set-Cookie', `clubpay_flash=${v}; Path=/; Max-Age=60; HttpOnly; SameSite=Lax${config.isProd ? '; Secure' : ''}`);
  };
  next();
}

module.exports = { createApp };

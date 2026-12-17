'use strict';
const path = require('node:path');
const express = require('express');
const config = require('./config');
const sec = require('./security');
const loyalty = require('./services/loyalty');
const wallet = require('./wallet');
const views = require('./views/public');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(sec.securityHeaders);

  // Web service da Apple Wallet (JSON, autenticação própria "ApplePass", sem cookies/CSRF)
  app.use('/wallet/apple', wallet.apple.router(loyalty));

  app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: config.isProd ? '7d' : 0 }));
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.use(express.urlencoded({ extended: false, limit: '1mb', parameterLimit: 200 }));
  app.use(sec.loadSession);
  app.use(sec.ensureCsrf);
  app.use(flash);

  app.use(require('./routes/public'));
  app.use(require('./routes/customer').router);
  app.use('/app', require('./routes/admin'));

  app.use((req, res) => res.status(404).send(String(views.errorPage(404, 'O endereço acessado não existe.'))));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    const msg = err.expose || status === 403 ? err.message : status === 413 ? 'Arquivo ou formulário grande demais.' : 'Erro inesperado. Tente novamente.';
    res.status(status).send(String(views.errorPage(status, msg)));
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

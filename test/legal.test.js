'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');
const config = require('../src/config');
const legal = require('../src/views/legal');
const { loginStaff, csrfOf, cookiesOf } = require('./helpers');

let server, base, equipe;
before(async () => {
  dbm.setInstance(dbm.open(':memory:'));
  config.adminEmails = ['equipe@clubpay.test'];
  server = require('../src/app').createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  equipe = await loginStaff(base);
});
after(() => server.close());
const text = async (p) => { const r = await fetch(base + p); assert.equal(r.status, 200, p); return r.text(); };

test('termos e privacidade: abrem sem login e têm link no cadastro e no rodapé', async () => {
  assert.match(await text('/termos'), /A renovação não é automática/);
  assert.match(await text('/privacidade'), /Lei Geral de Proteção de Dados/);
  const signup = await text('/cadastro');
  for (const p of ['/termos', '/privacidade']) {
    assert.match(signup, new RegExp(`Li e aceito[^]*href="${p}"`));
    assert.ok((await text('/')).includes(`href="${p}"`));
  }
  const en = await text('/termos?lang=en');
  assert.match(en, /Terms of use/);
  assert.match(en, /This document is available in Portuguese/);
});

test('termos e privacidade: o e-mail de contato vem do adm, é validado e aparece nas duas páginas', async () => {
  assert.ok(!(await text('/privacidade')).includes('mailto:'));
  assert.match(await (await equipe.get('/adm')).text(), /Falta o e-mail de contato/);
  await equipe.post('/adm/documentos', { email: 'x"><script>@a.com' }, '/adm/documentos');
  assert.ok(!(await text('/privacidade')).includes('mailto:'));
  await equipe.post('/adm/documentos', { email: 'Contato@Exemplo.com' }, '/adm/documentos');
  for (const p of ['/termos', '/privacidade']) assert.match(await text(p), /href="mailto:contato@exemplo\.com"/);
  assert.doesNotMatch(await (await equipe.get('/adm')).text(), /Falta o e-mail de contato/);
});

test('cadastro: guarda qual versão dos termos foi aceita', async () => {
  const page = await fetch(`${base}/cadastro`);
  const r = await fetch(`${base}/cadastro`, { method: 'POST', redirect: 'manual', headers: { cookie: cookiesOf(page).join('; '), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrfOf(await page.text()), company_name: 'Loja', owner_name: 'Ana Dias', email: 'ana@exemplo.com', password: 'SenhaForte123', accept: '1' }) });
  assert.equal(r.status, 302);
  const row = dbm.get().prepare("SELECT * FROM audit_logs WHERE action = 'company.created'").get();
  assert.ok(JSON.stringify(row).includes(legal.VERSION));
});

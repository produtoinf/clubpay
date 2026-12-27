'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');
const config = require('../src/config');
const { loginStaff, cookiesOf } = require('./helpers');

let server, base;
before(async () => {
  dbm.setInstance(dbm.open(':memory:'));
  config.adminEmails = ['equipe@clubpay.test'];
  server = require('../src/app').createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { config.adminPath = ''; server.close(); });
const get = (path, cookie = '') => fetch(base + path, { redirect: 'manual', headers: { cookie } });

test('porta do adm: sem ADMIN_PATH (ou com valor fraco) tudo continua como antes', async () => {
  for (const v of ['', 'equipe', 'cadastro-novo', 'com espaço 123', 'cartao/abc123']) {
    config.adminPath = v;
    assert.equal((await get('/adm/entrar')).status, 200, v);
  }
});

test('porta do adm: /adm some para quem não veio pelo endereço secreto', async () => {
  config.adminPath = '';
  const equipe = await loginStaff(base);
  config.adminPath = 'equipe-7k2m9x';
  const falso = await get('/pagina-que-nao-existe');
  for (const p of ['/adm', '/adm/entrar', '/adm/acesso', '/adm/chamados/1', '/adm/app.webmanifest', '/ADM/entrar']) {
    const r = await get(p);
    assert.equal(r.status, 404, p);
    assert.equal(r.headers.get('x-robots-tag'), falso.headers.get('x-robots-tag'), 'nada denuncia que existe');
  }
  assert.equal((await fetch(`${base}/adm/entrar`, { method: 'POST' })).status, 404);
  assert.equal((await get('/equipe-7k2m9y')).status, 404);

  const r = await get('/equipe-7k2m9x');
  assert.equal(r.headers.get('location'), '/adm');
  const cookie = cookiesOf(r).find((c) => c.includes('porta'));
  assert.ok(!cookie.includes('7k2m9x'), 'o cookie não revela o endereço');
  assert.equal((await get('/adm/entrar', cookie)).status, 200);

  // só leva para dentro do adm
  assert.equal((await get('/equipe-7k2m9x?ir=/adm/chamados/3')).headers.get('location'), '/adm/chamados/3');
  for (const ir of ['https://mau.example', '//mau.example', '/adm//mau.example', '/adm/../app']) assert.equal((await get(`/equipe-7k2m9x?ir=${encodeURIComponent(ir)}`)).headers.get('location'), '/adm');

  // quem já estava dentro continua, e o atalho do celular abre pela porta
  const m = await (await equipe.get('/adm/app.webmanifest')).json();
  assert.equal(m.start_url, '/equipe-7k2m9x?ir=/adm');
  assert.ok(!(await (await get('/adm/app.webmanifest', cookie)).text()).includes('7k2m9x'), 'sem login não mostra o endereço');

  // trocar o endereço derruba os cookies antigos
  config.adminPath = 'equipe-outro-99';
  assert.equal((await get('/adm/entrar', cookie)).status, 404);
});

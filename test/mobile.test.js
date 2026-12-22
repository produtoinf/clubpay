'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');
dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const { createApp } = require('../src/app');
const { loginOwner } = require('./helpers');

const c = loyalty.createCompany({ companyName: 'Loja Celular', ownerName: 'Dona Loja', email: 'dona@loja.test', password: 'SenhaForte123' });
const server = createApp().listen(0);
const ready = new Promise((r) => { if (server.listening) r(); else server.once('listening', r); });
after(() => server.close());
const base = () => `http://127.0.0.1:${server.address().port}`;
const tabbar = (h) => (h.match(/<nav class="tabbar"[\s\S]*?<\/nav>/) || [''])[0];
const sidebar = (h) => (h.match(/<aside class="sidebar"[\s\S]*?<\/aside>/) || [''])[0];

test('celular: atalhos embaixo e todas as opções no menu', async () => {
  await ready;
  const o = await loginOwner(base(), 'dona@loja.test');
  const h = await (await o.get('/app/caixa')).text();
  for (const href of ['/app', '/app/clientes', '/app/caixa', '/app/recompensas']) assert.ok(tabbar(h).includes(`href="${href}"`), href);
  assert.match(tabbar(h), /data-menu-toggle/);
  assert.match(tabbar(h), /href="\/app\/caixa" class="is-main" aria-current="page"/);
  for (const p of ['', '/caixa', '/clientes', '/programa', '/recompensas', '/campanhas', '/relatorios', '/equipe', '/auditoria', '/conta', '/assinatura', '/integracoes', '/suporte']) {
    assert.ok(sidebar(h).includes(`href="/app${p}"`), `menu sem /app${p}`);
  }
  assert.match(sidebar(h), /class="menu-public" href="\/c\//);
});

test('celular: funcionário só vê os atalhos que pode usar', async () => {
  await ready;
  const o = await loginOwner(base(), 'dona@loja.test');
  const r = await o.post('/app/equipe', { name: 'Func Teste', email: 'func@loja.test', password: 'SenhaForte123', role: 'staff', permissions: 'transactions.earn' }, '/app/equipe');
  assert.equal(r.status, 302);
  const f = await loginOwner(base(), 'func@loja.test');
  const bar = tabbar(await (await f.get('/app')).text());
  assert.match(bar, /href="\/app\/caixa"/);
  assert.doesNotMatch(bar, /\/app\/clientes|\/app\/recompensas/);
});

test('celular: lista de clientes traz os rótulos usados nos cartões', async () => {
  await ready;
  loyalty.createCustomerWithCard(c.companyId, { name: 'Ana Cliente', email: 'ana@cliente.test' });
  const o = await loginOwner(base(), 'dona@loja.test');
  const h = await (await o.get('/app/clientes')).text();
  assert.match(h, /class="table table-cards is-links"/);
  for (const l of ['Contato', 'Cartão', 'Status', 'Saldo', 'Cadastro']) assert.ok(h.includes(`data-label="${l}"`), l);
});

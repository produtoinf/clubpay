'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const sec = require('../src/security');
const loyalty = require('../src/services/loyalty');
const billing = require('../src/services/billing');

let server, baseUrl, A;
const realFetch = global.fetch;
before(async () => {
  A = loyalty.createCompany({ companyName: 'Loja Segura', ownerName: 'Dona Segura', email: 'dona@segura.com', password: 'SenhaForte123' });
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => { global.fetch = realFetch; server.close(); });

const { loginOwner } = require('./helpers');

test('volta para a página anterior só se ela for deste site (sem redirecionamento aberto)', () => {
  const req = (referer) => ({ get: (h) => (h === 'referer' ? referer : h === 'host' ? 'outro-host:1' : undefined) });
  const site = new URL(config.baseUrl).origin;
  assert.equal(sec.safeBack(req(`${site}/app/clientes?q=1`), '/app', '/app'), '/app/clientes?q=1');
  assert.equal(sec.safeBack(req(`${site}.golpe.com/app/x`), '/app', '/app'), '/app');
  assert.equal(sec.safeBack(req('https://golpe.com/app/x'), '/app', '/app'), '/app');
  assert.equal(sec.safeBack(req(`${site}/adm`), '/app', '/app'), '/app', 'fora do caminho pedido');
  assert.equal(sec.safeBack(req('nada disso'), '/app', '/app'), '/app');
  assert.equal(sec.safeBack(req(undefined), '/app', '/app'), '/app');
});

test('administrador não aumenta as próprias permissões nem repassa equipe e pagamento', async () => {
  const db = dbm.get();
  const owner = await loginOwner(baseUrl, 'dona@segura.com');
  let r = await owner.post('/app/equipe', { name: 'Gerente', email: 'gerente@segura.com', password: 'SenhaForte456', role: 'admin', permissions: 'users.manage' }, '/app/equipe');
  assert.equal(r.status, 302);
  const gerente = db.prepare('SELECT * FROM users WHERE email = ?').get('gerente@segura.com');
  assert.deepEqual(JSON.parse(gerente.permissions), ['users.manage']);

  const g = await loginOwner(baseUrl, 'gerente@segura.com', 'SenhaForte456');
  // tenta dar a si mesmo todas as permissões
  r = await g.post(`/app/equipe/${gerente.id}`, { role: 'admin', active: '1', permissions: 'billing.manage' }, '/app/equipe');
  assert.equal(r.status, 302);
  assert.deepEqual(JSON.parse(db.prepare('SELECT permissions FROM users WHERE id = ?').get(gerente.id).permissions), ['users.manage']);

  // cria um funcionário pedindo permissões que ele mesmo não tem
  const body = new URLSearchParams({ name: 'Caixa', email: 'caixa@segura.com', password: 'SenhaForte789', role: 'staff' });
  for (const p of ['users.manage', 'billing.manage', 'reports.export']) body.append('permissions', p);
  const csrf = (await (await g.get('/app/equipe')).text()).match(/name="_csrf" value="([^"]+)"/)[1];
  body.append('_csrf', csrf);
  r = await fetch(`${baseUrl}/app/equipe`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: g.session }, body });
  assert.equal(r.status, 302);
  assert.deepEqual(JSON.parse(db.prepare('SELECT permissions FROM users WHERE email = ?').get('caixa@segura.com').permissions), []);
});

test('sessão termina depois de 7 dias mesmo em uso', async () => {
  const s = await loginOwner(baseUrl, 'dona@segura.com');
  assert.equal((await s.get('/app')).status, 200);
  dbm.get().prepare(`UPDATE sessions SET created_at = datetime('now','-8 days')`).run();
  const r = await s.get('/app');
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /^\/entrar/);
});

test('páginas do painel não ficam guardadas no navegador e cabeçalhos de proteção vão em toda resposta', async () => {
  const s = await loginOwner(baseUrl, 'dona@segura.com');
  const r = await s.get('/app');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const home = await fetch(`${baseUrl}/`);
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-permitted-cross-domain-policies'), 'none');
});

test('um mesmo pagamento da InfinitePay não libera dois pedidos', async () => {
  config.infinitepay.handle = 'lojateste';
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.checkout.infinitepay.io')) {
      const body = JSON.parse(opts.body);
      const reply = String(url).endsWith('/links') ? { url: `https://checkout.infinitepay.io/lojateste/${body.order_nsu}` } : { success: true, paid: true, amount: 10990, paid_amount: 10990 };
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  try {
    const owner = dbm.get().prepare('SELECT * FROM users WHERE id = ?').get(A.userId);
    const B = loyalty.createCompany({ companyName: 'Loja Esperta', ownerName: 'Seu Esperto', email: 'esperto@segura.com', password: 'SenhaForte123' });
    const other = dbm.get().prepare('SELECT * FROM users WHERE id = ?').get(B.userId);
    const first = await billing.createCheckout(A.companyId, owner, 'profissional', 'mensal');
    assert.equal((await billing.confirmOrder(first.orderNsu, { transactionNsu: 'tx-1', slug: 'inv-1' })).paid, true);
    const second = await billing.createCheckout(B.companyId, other, 'profissional', 'mensal');
    assert.equal((await billing.confirmOrder(second.orderNsu, { transactionNsu: 'tx-1', slug: 'inv-1' })).paid, false);
    assert.equal(billing.status(B.companyId).state, 'trial');
  } finally { global.fetch = realFetch; config.infinitepay.handle = ''; }
});

test('o serviço da Apple Wallet limita o envio de logs por endereço', async () => {
  let last;
  for (let i = 0; i < 32; i++) {
    last = await fetch(`${baseUrl}/wallet/apple/v1/log`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ logs: [] }) });
  }
  assert.equal(last.status, 429);
});

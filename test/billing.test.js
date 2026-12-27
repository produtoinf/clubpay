'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const loyalty = require('../src/services/loyalty');
const billing = require('../src/services/billing');

let A, owner, server, baseUrl;
const realFetch = global.fetch;
const calls = [];
let checkReply = { success: true, paid: true, amount: 10990, paid_amount: 10990, installments: 1, capture_method: 'pix' };

before(async () => {
  config.infinitepay.handle = 'lojateste';
  A = loyalty.createCompany({ companyName: 'Loja Pagante', ownerName: 'Dona', email: 'dona@exemplo.com', password: 'SenhaForte123' });
  owner = dbm.get().prepare('SELECT * FROM users WHERE id = ?').get(A.userId);
  // Simula a API da InfinitePay; as demais chamadas (servidor de teste) seguem para o fetch real.
  global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.checkout.infinitepay.io')) {
      const body = JSON.parse(opts.body);
      calls.push({ url: String(url), body });
      const reply = String(url).endsWith('/links') ? { url: `https://checkout.infinitepay.io/lojateste/${body.order_nsu}` } : checkReply;
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => { global.fetch = realFetch; server.close(); });

test('empresa nova começa em teste grátis de 3 dias com limites do Premium', () => {
  const st = billing.status(A.companyId);
  assert.equal(st.state, 'trial');
  assert.equal(st.daysLeft, 3);
  assert.equal(st.limits.customers, null);
  const later = new Date(Date.now() + 4 * 86400000);
  assert.equal(billing.status(A.companyId, later).state, 'expired');
});

test('preços: mensal e anual com o desconto de cada plano', () => {
  assert.equal(billing.PLANS.premium.monthly, 16990);
  assert.equal(billing.PLANS.essencial.yearly, 59900);     // R$ 699 - 100
  assert.equal(billing.PLANS.profissional.yearly, 94900);  // R$ 1.099 - 150
  assert.equal(billing.PLANS.premium.yearly, 150900);      // R$ 1.699 - 190
  for (const p of Object.values(billing.PLANS)) assert.ok(p.yearly < p.monthly * 12, `${p.id}: o anual sai mais barato que 12 mensalidades`);
});

test('cria o link de pagamento com a InfiniteTag, preço em centavos e order_nsu', async () => {
  const { url, orderNsu } = await billing.createCheckout(A.companyId, owner, 'profissional', 'mensal');
  assert.match(url, /^https:\/\/checkout\.infinitepay\.io\//);
  const c = calls.find((x) => x.url.endsWith('/links'));
  assert.equal(c.body.handle, 'lojateste');
  assert.equal(c.body.order_nsu, orderNsu);
  assert.deepEqual(c.body.items, [{ quantity: 1, price: 10990, description: 'ClubPay Profissional · mensal' }]);
  assert.match(c.body.redirect_url, /\/app\/assinatura\/retorno$/);
  const order = dbm.get().prepare('SELECT * FROM billing_orders WHERE order_nsu = ?').get(orderNsu);
  assert.equal(order.status, 'pending');
  assert.equal(order.amount_cents, 10990);
});

test('recusa plano inválido e link de checkout fora da InfinitePay', async () => {
  await assert.rejects(billing.createCheckout(A.companyId, owner, 'ouro', 'mensal'), /plano válido/);
  assert.equal(billing.isCheckoutUrl('https://checkout.infinitepay.com.br/x'), true);
  assert.equal(billing.isCheckoutUrl('https://infinitepay.io.golpe.com/x'), false);
  assert.equal(billing.isCheckoutUrl('http://checkout.infinitepay.io/x'), false);
});

test('webhook só libera o plano depois de conferir no payment_check, e uma vez só', async () => {
  const { orderNsu } = await billing.createCheckout(A.companyId, owner, 'profissional', 'mensal');
  checkReply = { success: true, paid: false };
  let r = await fetch(`${baseUrl}/webhooks/infinitepay`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_nsu: orderNsu, invoice_slug: 'abc', transaction_nsu: 't1', amount: 10990, paid_amount: 10990 }) });
  assert.equal(r.status, 200);
  assert.equal(billing.status(A.companyId).state, 'trial', 'aviso sem pagamento confirmado não libera nada');

  checkReply = { success: true, paid: true, amount: 10990, paid_amount: 11300, installments: 3, capture_method: 'credit_card' };
  r = await fetch(`${baseUrl}/webhooks/infinitepay`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_nsu: orderNsu, invoice_slug: 'abc', transaction_nsu: 't1' }) });
  assert.equal(r.status, 200);
  const check = calls.filter((x) => x.url.endsWith('/payment_check')).pop();
  assert.deepEqual(check.body, { handle: 'lojateste', order_nsu: orderNsu, transaction_nsu: 't1', slug: 'abc' });
  const st = billing.status(A.companyId);
  assert.equal(st.state, 'active');
  assert.equal(st.plan.id, 'profissional');
  const until = st.until.getTime();

  // aviso repetido não estende de novo
  await fetch(`${baseUrl}/webhooks/infinitepay`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_nsu: orderNsu, invoice_slug: 'abc', transaction_nsu: 't1' }) });
  assert.equal(billing.status(A.companyId).until.getTime(), until);
});

test('webhook de pedido desconhecido responde 400', async () => {
  const r = await fetch(`${baseUrl}/webhooks/infinitepay`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_nsu: 'nao-existe' }) });
  assert.equal(r.status, 400);
});

test('valor pago menor que o do pedido não libera o plano', async () => {
  const { orderNsu } = await billing.createCheckout(A.companyId, owner, 'premium', 'anual');
  checkReply = { success: true, paid: true, amount: 100, paid_amount: 100, capture_method: 'pix' };
  const r = await billing.confirmOrder(orderNsu, { transactionNsu: 't2', slug: 's2' });
  assert.equal(r.paid, false);
  assert.equal(billing.status(A.companyId).plan.id, 'profissional');
});

test('renovação antecipada soma ao período que resta', () => {
  const before = billing.status(A.companyId).until;
  const order = { id: 0, company_id: A.companyId, user_id: owner.id, order_nsu: 'manual', plan: 'premium', cycle: 'anual', amount_cents: 150900 };
  order.id = Number(dbm.get().prepare(`INSERT INTO billing_orders (company_id, user_id, order_nsu, plan, cycle, amount_cents) VALUES (?,?,?,?,?,?)`)
    .run(A.companyId, owner.id, 'manual', 'premium', 'anual', 150900).lastInsertRowid);
  billing.activate(order, { captureMethod: 'pix' });
  const st = billing.status(A.companyId);
  assert.equal(st.plan.id, 'premium');
  assert.equal(st.until.toISOString(), billing.addMonths(before, 12).toISOString());
});

test('limites do plano: clientes ilimitados em todos; exportação só a partir do Profissional', () => {
  for (const p of Object.values(billing.PLANS)) assert.equal(p.limits.customers, null, p.id);
  const B = loyalty.createCompany({ companyName: 'Loja Pequena', ownerName: 'Dono', email: 'pequena@exemplo.com', password: 'SenhaForte123' });
  dbm.get().prepare(`UPDATE companies SET plan = 'essencial', plan_cycle = 'mensal', paid_until = ? WHERE id = ?`)
    .run(new Date(Date.now() + 86400000).toISOString(), B.companyId);
  const ins = dbm.get().prepare(`INSERT INTO customers (company_id, name, email) VALUES (?, 'C', ?)`);
  for (let i = 0; i < 300; i++) ins.run(B.companyId, `c${i}@x.com`);
  assert.doesNotThrow(() => loyalty.createCustomerWithCard(B.companyId, { name: 'Mais Um', email: 'mais@x.com' }));
  assert.throws(() => billing.assertCanExport(B.companyId), /Profissional/);
});

test('painel vencido redireciona para a Assinatura', async () => {
  const C = loyalty.createCompany({ companyName: 'Loja Vencida', ownerName: 'Dono', email: 'vencida@exemplo.com', password: 'SenhaForte123' });
  dbm.get().prepare(`UPDATE companies SET created_at = datetime('now','-30 days') WHERE id = ?`).run(C.companyId);
  // login
  const page = await fetch(`${baseUrl}/entrar`);
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const login = await fetch(`${baseUrl}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ _csrf: csrf, email: 'vencida@exemplo.com', password: 'SenhaForte123' }) });
  const session = [cookie, ...login.headers.getSetCookie().map((c) => c.split(';')[0])].join('; ');
  const dash = await fetch(`${baseUrl}/app`, { redirect: 'manual', headers: { cookie: session } });
  assert.equal(dash.status, 302);
  assert.equal(dash.headers.get('location'), '/app/assinatura');
  const bill = await fetch(`${baseUrl}/app/assinatura`, { headers: { cookie: session } });
  const htmlText = await bill.text();
  assert.equal(bill.status, 200);
  assert.match(htmlText, /período de teste terminou/);
  assert.match(htmlText, /R\$\s169,90/);
  assert.match(bill.headers.get('content-security-policy'), /form-action 'self' https:\/\/pay\.google\.com https:\/\/checkout\.infinitepay\.io/);
});

test('planos: valor por mês em destaque, total cobrado por ano e economia', () => {
  const h = String(require('../src/views/pricing').pricingTable({ cta: () => '' })).replace(/\u00a0/g, ' ');
  assert.match(h, /equivale a[\s\S]*?R\$ 79,08 por mês[\s\S]*?R\$ 949,00 cobrados por ano[\s\S]*?Economize R\$ 369,80</);
  assert.match(h, /no plano mensal[\s\S]*?R\$ 109,90 por mês/);
});

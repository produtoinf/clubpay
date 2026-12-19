'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const loyalty = require('../src/services/loyalty');

let A, server, baseUrl;
const realFetch = global.fetch;
const mails = [];

before(async () => {
  config.mail.resendKey = 're_teste';
  config.mail.from = 'ClubPay <cartao@exemplo.com>';
  A = loyalty.createCompany({ companyName: 'Café Aurora', ownerName: 'Dona', email: 'dona@aurora.com', password: 'SenhaForte123' });
  const p = loyalty.getProgram(A.companyId);
  loyalty.updateProgram(A.companyId, { ...p, loyalty_mode: 'stamps', stamps_per_purchase: '1', min_purchase: '', max_points_per_purchase: '1000', max_purchases_per_day: '3' });
  loyalty.saveReward(A.companyId, { name: 'Café grátis', points_cost: '10', active: '1' });
  global.fetch = async (url, opts) => {
    if (String(url) === 'https://api.resend.com/emails') {
      mails.push({ headers: opts.headers, body: JSON.parse(opts.body) });
      return new Response(JSON.stringify({ id: 'x' }), { status: 200 });
    }
    return realFetch(url, opts);
  };
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => { global.fetch = realFetch; server.close(); });

async function openForm(path) {
  const page = await fetch(baseUrl + path);
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const body = await page.text();
  return { cookie, body, csrf: body.match(/name="_csrf" value="([^"]+)"/)[1] };
}
const post = (path, cookie, data) => fetch(baseUrl + path, { method: 'POST', redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie }, body: new URLSearchParams(data) });

test('página de inscrição mostra o prêmio e a regra do programa', async () => {
  const { body } = await openForm('/c/cafe-aurora');
  assert.match(body, /Cadastre-se<\/span> e ganhe <span class="jn-accent" data-j-reward>café grátis<\/span>/);
  assert.match(body, /Com 10 selos, café grátis é seu\./);
  assert.match(body, /O link do cartão também vai para o seu e-mail/);
});

test('cadastro cria o cartão, guarda o aniversário e manda o link por e-mail', async () => {
  const { cookie, csrf } = await openForm('/c/cafe-aurora');
  const r = await post('/c/cafe-aurora', cookie, { _csrf: csrf, name: 'Flávia Souza', email: 'Flavia@Exemplo.com', birth_day: '29', birth_month: '2', privacy: '1' });
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location'), /^\/cartao\/[\w-]+\/pronto\?email=1$/);
  const c = dbm.get().prepare('SELECT * FROM customers WHERE email = ?').get('flavia@exemplo.com');
  assert.equal(c.birth_day, 29); assert.equal(c.birth_month, 2); assert.equal(c.marketing_consent, 0);
  const mail = mails.pop();
  assert.equal(mail.headers.Authorization, 'Bearer re_teste');
  assert.deepEqual(mail.body.to, ['flavia@exemplo.com']);
  assert.match(mail.body.html, /\/cartao\/[\w-]+/);
  assert.match(mail.body.subject, /Seu cartão/);

  // tela de cartão pronto
  const done = await (await fetch(baseUrl + r.headers.get('location'), { headers: { cookie } })).text();
  assert.match(done, /Pronto, o cartão é seu!/);
  assert.match(done, /Também enviamos o link para <b>fl/);
  assert.match(done, /Quer que avisemos dos presentes\?/);
  assert.match(done, /data-j-client>Flávia</);
});

test('o cliente liga e desliga os avisos de presentes', async () => {
  const token = dbm.get().prepare(`SELECT k.public_token FROM cards k JOIN customers c ON c.id = k.customer_id WHERE c.email = 'flavia@exemplo.com'`).get().public_token;
  const { cookie, csrf } = await openForm(`/cartao/${token}/pronto`);
  let r = await post(`/cartao/${token}/avisos`, cookie, { _csrf: csrf, on: '1', volta: 'pronto' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/cartao/${token}/pronto?avisos=1`);
  assert.equal(dbm.get().prepare(`SELECT marketing_consent FROM customers WHERE email = 'flavia@exemplo.com'`).get().marketing_consent, 1);
  r = await post(`/cartao/${token}/avisos`, cookie, { _csrf: csrf, on: '0' });
  assert.equal(dbm.get().prepare(`SELECT marketing_consent FROM customers WHERE email = 'flavia@exemplo.com'`).get().marketing_consent, 0);
  const cardPage = await (await fetch(`${baseUrl}/cartao/${token}?avisos=off`)).text();
  assert.match(cardPage, /Avisos desligados/);
  assert.match(cardPage, /Ligar avisos/);
});

test('e-mail já cadastrado: reenvia o link só para o dono do e-mail, sem mostrar na tela', async () => {
  const { cookie, csrf } = await openForm('/c/cafe-aurora');
  const r = await post('/c/cafe-aurora', cookie, { _csrf: csrf, name: 'Outra Pessoa', email: 'flavia@exemplo.com', privacy: '1' });
  const body = await r.text();
  assert.equal(r.status, 200);
  assert.match(body, /Você já participa!/);
  assert.doesNotMatch(body, /\/cartao\/[\w-]{20,}/);
  assert.deepEqual(mails.pop().body.to, ['flavia@exemplo.com']);
});

test('exige a política de privacidade e valida o aniversário', async () => {
  const { cookie, csrf } = await openForm('/c/cafe-aurora');
  let r = await post('/c/cafe-aurora', cookie, { _csrf: csrf, name: 'Bia', email: 'bia@exemplo.com' });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /aceite a política de privacidade/);
  r = await post('/c/cafe-aurora', cookie, { _csrf: csrf, name: 'Bia', email: 'bia@exemplo.com', privacy: '1', birth_day: '31', birth_month: '4' });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /Aniversário inválido/);
});

test('sem e-mail configurado, nada é enviado e a tela não diz que foi', async () => {
  config.mail.resendKey = '';
  const { cookie, csrf } = await openForm('/c/cafe-aurora');
  const r = await post('/c/cafe-aurora', cookie, { _csrf: csrf, name: 'Caio', email: 'caio@exemplo.com', privacy: '1' });
  assert.match(r.headers.get('location'), /\/pronto$/);
  const done = await (await fetch(baseUrl + r.headers.get('location'))).text();
  assert.doesNotMatch(done, /Também enviamos/);
  config.mail.resendKey = 're_teste';
});

test('conta nova do comerciante recebe e-mail de boas-vindas com os dias grátis', async () => {
  mails.length = 0;
  const { cookie, csrf } = await openForm('/cadastro');
  const r = await post('/cadastro', cookie, { _csrf: csrf, company_name: 'Padaria <Sol>', owner_name: 'Carla Dias', email: 'carla@padaria.com', password: 'SenhaForte123', accept: '1' });
  assert.equal(r.status, 302);
  await new Promise((res) => setTimeout(res, 100));
  const mail = mails.find((m) => m.body.to[0] === 'carla@padaria.com');
  assert.ok(mail, 'e-mail de boas-vindas enviado');
  assert.equal(mail.body.subject, 'Bem-vindo ao ClubPay, Padaria <Sol>');
  assert.match(mail.body.text, /Carla, a conta de Padaria <Sol> foi criada/);
  assert.match(mail.body.text, /3 dias grátis/);
  assert.match(mail.body.html, /Padaria &lt;Sol&gt;/);
  assert.doesNotMatch(mail.body.html, /<Sol>/);
  assert.match(mail.body.text, /\/app\/programa/);
});

test('plano escolhido na página inicial vai do cadastro direto ao pagamento com o valor do plano', async () => {
  config.infinitepay.handle = 'loja-teste';
  const prev = global.fetch;
  let linkBody = null;
  global.fetch = async (url, opts) => {
    if (String(url) === 'https://api.checkout.infinitepay.io/links') {
      linkBody = JSON.parse(opts.body);
      return new Response(JSON.stringify({ url: 'https://checkout.infinitepay.io/loja-teste?lenc=abc' }), { status: 200 });
    }
    return prev(url, opts);
  };
  try {
    // A página inicial não mostra mais os planos: eles aparecem depois de criar a conta.
    const home = await (await fetch(baseUrl + '/')).text();
    assert.doesNotMatch(home, /id="planos"|Assinar Profissional|>Planos</);

    const { cookie, csrf, body } = await openForm('/cadastro?plano=profissional');
    assert.match(body, /name="plan" value="profissional"/);
    const r = await post('/cadastro', cookie, { _csrf: csrf, plan: 'profissional', company_name: 'Loja Plano', owner_name: 'Rita Lima', email: 'rita@plano.com', password: 'SenhaForte123', accept: '1' });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get('location'), 'https://checkout.infinitepay.io/loja-teste?lenc=abc');
    assert.equal(linkBody.items[0].price, 10990);
    assert.match(linkBody.items[0].description, /Profissional/);
    assert.equal(linkBody.customer.email, 'rita@plano.com');
    const order = dbm.get().prepare(`SELECT plan, cycle, amount_cents, status FROM billing_orders WHERE order_nsu = ?`).get(linkBody.order_nsu);
    assert.deepEqual({ ...order }, { plan: 'profissional', cycle: 'mensal', amount_cents: 10990, status: 'pending' });

    // anual: o ciclo vai junto e o checkout cobra a anuidade
    const fa = await openForm('/cadastro?plano=profissional&ciclo=anual');
    assert.match(fa.body, /name="cycle" value="anual"/);
    assert.match(fa.body, /Profissional anual/);
    const ra = await post('/cadastro', fa.cookie, { _csrf: fa.csrf, plan: 'profissional', cycle: 'anual', company_name: 'Loja Anual', owner_name: 'Ana Reis', email: 'ana@anual.com', password: 'SenhaForte123', accept: '1' });
    assert.equal(ra.status, 303);
    assert.equal(linkBody.items[0].price, 109900);
    assert.match(linkBody.items[0].description, /anual/);

    // plano inventado é ignorado: cadastro normal
    const f2 = await openForm('/cadastro?plano=gratis');
    assert.doesNotMatch(f2.body, /name="plan"/);
  } finally { global.fetch = prev; config.infinitepay.handle = ''; }
});

test('conta nova sem plano escolhido vai para a escolha do plano, com os dias grátis', async () => {
  const { cookie, csrf } = await openForm('/cadastro');
  const r = await post('/cadastro', cookie, { _csrf: csrf, company_name: 'Loja Sem Plano', owner_name: 'Davi Melo', email: 'davi@semplano.com', password: 'SenhaForte123', accept: '1' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/app/assinatura');
});

test('endereços antigos da vitrine (.html) levam às páginas do servidor', async () => {
  for (const [from, to] of [['/crie-seu-cartao.html', '/crie-seu-cartao'], ['/pagina-do-cliente.html', '/pagina-do-cliente'], ['/index.html', '/']]) {
    const r = await fetch(baseUrl + from, { redirect: 'manual' });
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), to);
  }
});

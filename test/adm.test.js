'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const loyalty = require('../src/services/loyalty');
const billing = require('../src/services/billing');
const { csrfOf, cookiesOf, loginOwner, loginStaff } = require('./helpers');

let server, baseUrl, shop, equipe;
const db = () => dbm.get();
before(async () => {
  config.adminEmails = ['equipe@clubpay.test', 'outra@clubpay.test'];
  shop = loyalty.createCompany({ companyName: 'Mercadinho Teste', ownerName: 'Ana', email: 'ana@exemplo.com', password: 'SenhaForte123' });
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  equipe = await loginStaff(baseUrl);
});
after(() => server.close());

test('área adm tem login próprio: sem sessão da equipe vai para a entrada', async () => {
  assert.equal((await fetch(`${baseUrl}/adm`, { redirect: 'manual' })).headers.get('location'), '/adm/entrar');
  const ana = await loginOwner(baseUrl, 'ana@exemplo.com');
  assert.equal((await ana.get('/adm/empresas')).headers.get('location'), '/adm/entrar', 'login de comércio não abre o adm');
  const home = await (await equipe.get('/adm')).text();
  assert.match(home, /Empresas cadastradas/);
});

test('primeiro acesso: só e-mails da lista recebem link, e o link vale uma vez só', async () => {
  const mailer = require('../src/services/mailer');
  const sent = [];
  const original = mailer.send;
  mailer.send = async (m) => { sent.push(m); return true; };
  try {
    const page = await fetch(`${baseUrl}/adm/acesso`);
    const cookie = cookiesOf(page).join('; ');
    const r = await fetch(`${baseUrl}/adm/acesso`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie },
      body: new URLSearchParams({ _csrf: csrfOf(await page.text()), email: 'ana@exemplo.com' }) });
    assert.equal(r.status, 200);
    assert.match(await r.text(), /Se este e-mail faz parte da equipe/, 'resposta igual para quem não é da equipe');
    assert.equal(sent.length, 0, 'nenhum e-mail para quem não está em ADMIN_EMAILS');
  } finally { mailer.send = original; }
  // o link usado no primeiro acesso não funciona de novo
  assert.equal((await fetch(`${baseUrl}/adm/senha/${equipe.token}`)).status, 400);
});

test('senha errada é recusada; tirar o e-mail de ADMIN_EMAILS corta o acesso na hora', async () => {
  const page = await fetch(`${baseUrl}/adm/entrar`);
  const cookie = cookiesOf(page).join('; ');
  const r = await fetch(`${baseUrl}/adm/entrar`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ _csrf: csrfOf(await page.text()), email: 'equipe@clubpay.test', password: 'errada1234567' }) });
  assert.equal(r.status, 401);

  const outra = await loginStaff(baseUrl, 'outra@clubpay.test');
  assert.equal((await outra.get('/adm')).status, 200);
  config.adminEmails = ['equipe@clubpay.test'];
  try {
    assert.equal((await outra.get('/adm')).headers.get('location'), '/adm/entrar');
  } finally { config.adminEmails = ['equipe@clubpay.test', 'outra@clubpay.test']; }
});

test('dar plano, tirar plano e estender o teste grátis', async () => {
  const id = shop.companyId;
  const until = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
  let r = await equipe.post(`/adm/empresas/${id}/plano`, { plan: 'premium', until }, `/adm/empresas/${id}`);
  assert.equal(r.status, 302);
  let st = billing.status(id);
  assert.equal(st.state, 'active');
  assert.equal(st.plan.id, 'premium');
  assert.equal(st.cycle, 'cortesia');

  r = await equipe.post(`/adm/empresas/${id}/tirar-plano`, {}, `/adm/empresas/${id}`);
  assert.equal(billing.status(id).plan, null);

  // empresa com teste vencido ganha mais 15 dias
  db().prepare(`UPDATE companies SET created_at = datetime('now', '-30 days') WHERE id = ?`).run(id);
  assert.equal(billing.status(id).state, 'expired');
  await equipe.post(`/adm/empresas/${id}/teste`, { days: '15' }, `/adm/empresas/${id}`);
  st = billing.status(id);
  assert.equal(st.state, 'trial');
  assert.ok(st.daysLeft >= 14 && st.daysLeft <= 15);

  // data no passado é recusada
  await equipe.post(`/adm/empresas/${id}/plano`, { plan: 'premium', until: '2020-01-01' }, `/adm/empresas/${id}`);
  assert.equal(billing.status(id).plan, null);

  const log = await (await equipe.get('/adm/atividade')).text();
  assert.match(log, /Deu plano/);
  assert.match(log, /Tirou plano/);
  assert.match(log, /Estendeu teste/);
});

test('bloquear fecha o painel e desconecta, mas o cartão do cliente continua no ar', async () => {
  const id = shop.companyId;
  const ana = await loginOwner(baseUrl, 'ana@exemplo.com');
  assert.equal((await ana.get('/app')).status, 200);
  await equipe.post(`/adm/empresas/${id}/bloquear`, {}, `/adm/empresas/${id}`);
  assert.match((await ana.get('/app')).headers.get('location'), /^\/entrar/, 'sessão derrubada');
  const again = await loginOwner(baseUrl, 'ana@exemplo.com');
  assert.equal(again.status, 401, 'não consegue entrar de novo');
  const slug = db().prepare('SELECT slug FROM companies WHERE id = ?').get(id).slug;
  assert.equal((await fetch(`${baseUrl}/c/${slug}`)).status, 200, 'página do cliente segue funcionando');

  await equipe.post(`/adm/empresas/${id}/desbloquear`, {}, `/adm/empresas/${id}`);
  const back = await loginOwner(baseUrl, 'ana@exemplo.com');
  assert.equal(back.status, 302);
});

test('ver como o comércio vê: abre o painel somente leitura e volta para o adm', async () => {
  const id = shop.companyId;
  const r = await equipe.post(`/adm/empresas/${id}/visualizar`, {}, `/adm/empresas/${id}`);
  assert.equal(r.headers.get('location'), '/app');
  const view = { cookie: [equipe.session, ...cookiesOf(r)].join('; ') };
  const get = (p) => fetch(baseUrl + p, { redirect: 'manual', headers: { cookie: view.cookie } });
  const page = await (await get('/app/programa')).text();
  assert.match(page, /Modo visualização da equipe ClubPay/);

  // tentar alterar algo é recusado e nada muda
  const before = db().prepare('SELECT name FROM companies WHERE id = ?').get(id).name;
  const post = await fetch(`${baseUrl}/app/conta/perfil`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: view.cookie },
    body: new URLSearchParams({ _csrf: csrfOf(page), name: 'Invasor', company_name: 'Mudou' }) });
  assert.equal(post.status, 302);
  assert.equal(db().prepare('SELECT name FROM companies WHERE id = ?').get(id).name, before);
  assert.equal((await get('/app/relatorios/exportar')).status, 302, 'exportar também é bloqueado');

  // encerrar a visualização volta para a ficha da empresa
  const out = await fetch(`${baseUrl}/sair`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: view.cookie },
    body: new URLSearchParams({ _csrf: csrfOf(page) }) });
  assert.equal(out.headers.get('location'), `/adm/empresas/${id}`);
  assert.match(await (await equipe.get('/adm/atividade')).text(), /Abriu o painel/);
});

test('listas de empresas e usuários com busca', async () => {
  const list = await (await equipe.get('/adm/empresas?q=mercadinho')).text();
  assert.match(list, /Mercadinho Teste/);
  assert.match(list, /ana@exemplo\.com/);
  assert.doesNotMatch(await (await equipe.get('/adm/empresas?q=naoexiste')).text(), /Mercadinho Teste/);
  const users = await (await equipe.get('/adm/usuarios?q=ana')).text();
  assert.match(users, /ana@exemplo\.com/);
  assert.match(users, /Proprietário/);
});

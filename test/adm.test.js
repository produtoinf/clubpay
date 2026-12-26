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
  assert.match(home, /Visitantes no site/);
  assert.match(home, /Receita mensal recorrente/);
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

test('equipe troca a senha de um usuário: senha antiga para de funcionar e a pessoa é desconectada', async () => {
  const c = loyalty.createCompany({ companyName: 'Loja Esquecida', ownerName: 'Bia', email: 'bia@exemplo.com', password: 'SenhaForte123' });
  const bia = await loginOwner(baseUrl, 'bia@exemplo.com');
  assert.equal((await bia.get('/app')).status, 200);
  const mailer = require('../src/services/mailer');
  const sent = [];
  const original = mailer.send;
  mailer.send = async (m) => { sent.push(m); return true; };
  try {
    const page = await (await equipe.get(`/adm/empresas/${c.companyId}`)).text();
    assert.match(page, new RegExp(`/adm/empresas/${c.companyId}/usuarios/${c.userId}/senha`));
    // confirmação diferente e senha fraca são recusadas
    await equipe.post(`/adm/empresas/${c.companyId}/usuarios/${c.userId}/senha`, { password: 'NovaSenha2026', confirm: 'Outra2026xx' }, `/adm/empresas/${c.companyId}`);
    await equipe.post(`/adm/empresas/${c.companyId}/usuarios/${c.userId}/senha`, { password: 'curta', confirm: 'curta' }, `/adm/empresas/${c.companyId}`);
    assert.equal((await loginOwner(baseUrl, 'bia@exemplo.com')).status, 302, 'senha antiga ainda vale depois das tentativas recusadas');
    // usuário de outra empresa não pode ser alterado por esta URL
    await equipe.post(`/adm/empresas/${c.companyId}/usuarios/${shop.userId}/senha`, { password: 'NovaSenha2026', confirm: 'NovaSenha2026' }, `/adm/empresas/${c.companyId}`);
    assert.equal((await loginOwner(baseUrl, 'ana@exemplo.com')).status, 302, 'senha da outra empresa intacta');

    const r = await equipe.post(`/adm/empresas/${c.companyId}/usuarios/${c.userId}/senha`, { password: 'NovaSenha2026', confirm: 'NovaSenha2026' }, `/adm/empresas/${c.companyId}`);
    assert.equal(r.status, 302);
  } finally { mailer.send = original; }
  assert.match((await bia.get('/app')).headers.get('location'), /^\/entrar/, 'sessão antiga derrubada');
  assert.equal((await loginOwner(baseUrl, 'bia@exemplo.com')).status, 401, 'senha antiga não entra');
  assert.equal((await loginOwner(baseUrl, 'bia@exemplo.com', 'NovaSenha2026')).status, 302, 'senha nova entra');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'bia@exemplo.com');
  assert.doesNotMatch(sent[0].text + sent[0].htmlBody, /NovaSenha2026/, 'o e-mail nunca leva a senha');
  const log = db().prepare(`SELECT details FROM staff_audit WHERE action = 'user.password_reset'`).all();
  assert.equal(log.length, 1);
  assert.doesNotMatch(log[0].details, /NovaSenha2026/, 'a senha não vai para o registro');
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

test('visitas ao site: conta páginas públicas, ignora robôs e áreas internas, sem guardar IP', async () => {
  const analytics = require('../src/services/analytics');
  const day = analytics.dayOf();
  const before = analytics.report(7);
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148';
  const hit = (path, headers = {}) => fetch(baseUrl + path, { redirect: 'manual', headers: { 'user-agent': ua, ...headers } });
  await hit('/', { referer: 'https://www.instagram.com/' });
  await hit('/cadastro');
  await hit('/?utm_source=whatsapp');
  await hit('/', { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
  await hit('/entrar');
  await hit('/app'); // painel: não conta
  await hit('/nao-existe'); // 404: não conta
  await new Promise((r) => setTimeout(r, 50));

  const after = analytics.report(7);
  assert.equal(after.cur.views - before.cur.views, 4, 'quatro páginas públicas (o robô, o painel e o 404 não contam)');
  assert.equal(after.cur.visitors - before.cur.visitors, 1, 'mesmo aparelho no mesmo dia = um visitante');
  const v = db().prepare('SELECT * FROM site_visitors WHERE day = ?').all(day);
  assert.ok(v.some((r) => r.source === 'Instagram' && r.device === 'celular' && r.landing === '/'));
  assert.ok(v.every((r) => !/127\.0\.0\.1|iPhone/.test(r.visitor)), 'nenhum IP ou navegador guardado');
  assert.deepEqual(after.pages.map((p) => p.path).slice(0, 1), ['/']);

  // quem pede "não rastrear" entra só na contagem de páginas
  const n = db().prepare('SELECT COUNT(*) AS n FROM site_visitors').get().n;
  await fetch(`${baseUrl}/`, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Firefox/130', 'sec-gpc': '1' } });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(db().prepare('SELECT COUNT(*) AS n FROM site_visitors').get().n, n);

  const dash = await (await equipe.get('/adm?periodo=7')).text();
  assert.match(dash, /Visitantes por dia/);
  assert.match(dash, /Instagram/);
});

test('receita mensal recorrente conta só assinaturas pagas em vigor (anual = 1/12)', () => {
  const staffSvc = require('../src/services/staff');
  const a = loyalty.createCompany({ companyName: 'Paga Mensal', ownerName: 'Dono A', email: 'pm@exemplo.com', password: 'SenhaForte123' });
  const b = loyalty.createCompany({ companyName: 'Paga Anual', ownerName: 'Dono B', email: 'pa@exemplo.com', password: 'SenhaForte123' });
  const c = loyalty.createCompany({ companyName: 'Cortesia', ownerName: 'Dono C', email: 'co@exemplo.com', password: 'SenhaForte123' });
  const set = (id, plan, cycle) => db().prepare(`UPDATE companies SET plan = ?, plan_cycle = ?, paid_until = datetime('now', '+20 days') WHERE id = ?`).run(plan, cycle, id);
  const base = staffSvc.subscriptions();
  set(a.companyId, 'essencial', 'mensal'); set(b.companyId, 'premium', 'anual'); set(c.companyId, 'premium', 'cortesia');
  const s = staffSvc.subscriptions();
  assert.equal(s.mrrCents - base.mrrCents, billing.PLANS.essencial.monthly + Math.round(billing.PLANS.premium.yearly / 12));
  assert.equal(s.paying - base.paying, 2);
  assert.equal(s.courtesy - base.courtesy, 1);
});

test('aviso da Apple Wallet: a equipe liga, muda os dias e desliga; a loja vê na hora', async () => {
  loyalty.createCompany({ companyName: 'Loja do Aviso', ownerName: 'Bia', email: 'loja.aviso@exemplo.com', password: 'SenhaForte123' });
  const bia = await loginOwner(baseUrl, 'loja.aviso@exemplo.com');
  const tela = async () => (await bia.get('/app/integracoes')).text();
  assert.doesNotMatch(await tela(), /após o pagamento/, 'começa desligado');

  assert.equal((await equipe.post('/adm/carteiras/aviso-apple', { on: '1', days: '3' }, '/adm/carteiras')).status, 302);
  const on = await tela();
  assert.match(on, /Apple Wallet disponível 3 dias após o pagamento/);
  assert.doesNotMatch(on, /APPLE_PASS_TYPE_ID/, 'sem os passos técnicos');

  await equipe.post('/adm/carteiras/aviso-apple', { on: '1', days: '1' }, '/adm/carteiras');
  assert.match(await tela(), /disponível 1 dia após/);
  await equipe.post('/adm/carteiras/aviso-apple', { on: '1', days: '0' }, '/adm/carteiras');
  assert.match(await tela(), /disponível 1 dia após/, 'valor inválido não muda nada');

  await equipe.post('/adm/carteiras/aviso-apple', { on: '0', days: '3' }, '/adm/carteiras');
  assert.doesNotMatch(await tela(), /após o pagamento/);
  assert.match(await (await equipe.get('/adm/atividade')).text(), /Desativou o aviso da Apple Wallet/);

  // a loja não consegue mexer nisso
  assert.equal((await bia.get('/adm/carteiras')).headers.get('location'), '/adm/entrar');
});

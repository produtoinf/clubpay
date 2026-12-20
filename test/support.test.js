'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const loyalty = require('../src/services/loyalty');

let server, baseUrl;
before(async () => {
  config.adminEmails = ['equipe@clubpay.test'];
  loyalty.createCompany({ companyName: 'Padaria Chamado', ownerName: 'Dona Rosa', email: 'rosa@exemplo.com', password: 'SenhaForte123' });
  loyalty.createCompany({ companyName: 'Outra Loja', ownerName: 'Seu Zé', email: 'ze@exemplo.com', password: 'SenhaForte123' });
  loyalty.createCompany({ companyName: 'ClubPay Equipe', ownerName: 'Equipe', email: 'equipe@clubpay.test', password: 'SenhaForte123' });
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const csrfOf = (body) => body.match(/name="_csrf" value="([^"]+)"/)[1];
async function login(email) {
  const page = await fetch(`${baseUrl}/entrar`);
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const r = await fetch(`${baseUrl}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ _csrf: csrfOf(await page.text()), email, password: 'SenhaForte123' }) });
  const session = [cookie, ...r.headers.getSetCookie().map((c) => c.split(';')[0])].join('; ');
  const get = (path) => fetch(baseUrl + path, { redirect: 'manual', headers: { cookie: session } });
  const post = async (path, data, from = path) => {
    const csrf = csrfOf(await (await get(from)).text());
    return fetch(baseUrl + path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: session },
      body: new URLSearchParams({ _csrf: csrf, ...data }) });
  };
  return { get, post };
}

test('comércio abre chamado, equipe responde na área adm e o comércio vê a resposta', async () => {
  const rosa = await login('rosa@exemplo.com');
  const list = await (await rosa.get('/app/suporte')).text();
  assert.match(list, /Abrir um chamado/);
  assert.doesNotMatch(list, /href="\/adm"/, 'quem não é da equipe não vê o atalho da área adm');

  const r = await rosa.post('/app/suporte', { subject: 'Cartão não abre no iPhone', body: 'Uma cliente tentou adicionar e deu erro.' });
  assert.equal(r.status, 302);
  const ticketPath = r.headers.get('location');
  assert.match(ticketPath, /^\/app\/suporte\/\d+$/);
  const id = ticketPath.split('/').pop();
  const page = await (await rosa.get(ticketPath)).text();
  assert.match(page, /Cartão não abre no iPhone/);
  assert.match(page, /Aguardando resposta/);

  // Outra empresa não enxerga o chamado
  const ze = await login('ze@exemplo.com');
  assert.equal((await ze.get(ticketPath)).status, 404);
  // nem a área adm
  assert.equal((await ze.get('/adm')).status, 404);

  // Equipe ClubPay
  const equipe = await login('equipe@clubpay.test');
  const panel = await (await equipe.get('/app')).text();
  assert.match(panel, /href="\/adm"/, 'a equipe vê o atalho da área adm no painel');
  const queue = await (await equipe.get('/adm')).text();
  assert.match(queue, /Cartão não abre no iPhone/);
  assert.match(queue, /Padaria Chamado/);
  const reply = await equipe.post(`/adm/chamados/${id}/responder`, { body: 'Já corrigimos, pode pedir para tentar de novo.' }, `/adm/chamados/${id}`);
  assert.equal(reply.status, 302);

  const after = await (await rosa.get(ticketPath)).text();
  assert.match(after, /Já corrigimos, pode pedir para tentar de novo\./);
  assert.match(after, /Equipe ClubPay/);
  assert.match(after, /Respondido/);

  // Resposta do comércio volta o chamado para a fila
  await rosa.post(`${ticketPath}/responder`, { body: 'Funcionou, obrigada!' }, ticketPath);
  assert.match(await (await equipe.get('/adm?status=open')).text(), /Cartão não abre no iPhone/);
  await rosa.post(`${ticketPath}/encerrar`, {}, ticketPath);
  assert.match(await (await rosa.get(ticketPath)).text(), /Encerrado/);

  const companies = await (await equipe.get('/adm/empresas')).text();
  assert.match(companies, /Padaria Chamado/);
  assert.match(companies, /Outra Loja/);
  assert.match(companies, /rosa@exemplo\.com/);
});

test('mensagem curta demais vira aviso, sem criar chamado', async () => {
  const ze = await login('ze@exemplo.com');
  const r = await ze.post('/app/suporte', { subject: 'Oi', body: 'x' });
  assert.equal(r.status, 302);
  assert.equal(dbm.get().prepare(`SELECT COUNT(*) AS n FROM support_tickets t JOIN companies c ON c.id = t.company_id WHERE c.name = 'Outra Loja'`).get().n, 0);
});

test('com o plano vencido, o suporte continua acessível', async () => {
  dbm.get().prepare(`UPDATE companies SET created_at = datetime('now', '-30 days') WHERE name = 'Outra Loja'`).run();
  const ze = await login('ze@exemplo.com');
  assert.equal((await ze.get('/app')).status, 302);
  assert.equal((await ze.get('/app/suporte')).status, 200);
});

test('Minha conta: troca o nome da pessoa, o nome da empresa e a senha', async () => {
  const rosa = await login('rosa@exemplo.com');
  assert.match(await (await rosa.get('/app/conta')).text(), /Nome da empresa/);
  const r = await rosa.post('/app/conta/perfil', { name: 'Rosa Maria', company_name: 'Padaria Nova' }, '/app/conta');
  assert.equal(r.status, 302);
  const page = await (await rosa.get('/app/conta')).text();
  assert.match(page, /value="Rosa Maria"/);
  assert.match(page, /Padaria Nova/);

  const wrong = await rosa.post('/app/conta/senha', { current: 'errada123456', password: 'NovaSenha2026', confirm: 'NovaSenha2026' }, '/app/conta');
  assert.equal(wrong.status, 302);
  const ok = await rosa.post('/app/conta/senha', { current: 'SenhaForte123', password: 'NovaSenha2026', confirm: 'NovaSenha2026' }, '/app/conta');
  assert.equal(ok.status, 302);
  assert.equal((await rosa.get('/app/conta')).status, 200, 'continua logado depois de trocar a senha');
  const { hash } = dbm.get().prepare("SELECT password_hash AS hash FROM users WHERE email = 'rosa@exemplo.com'").get();
  assert.ok(require('../src/security').verifyPassword('NovaSenha2026', hash));
});

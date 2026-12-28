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
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const { csrfOf, loginOwner, loginStaff } = require('./helpers');
const login = (email) => loginOwner(baseUrl, email);
const staffLogin = (email) => loginStaff(baseUrl, email);

test('comércio abre chamado, equipe responde na área adm e o comércio vê a resposta', async () => {
  const rosa = await login('rosa@exemplo.com');
  const list = await (await rosa.get('/app/suporte')).text();
  assert.match(list, /Abrir um chamado/);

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
  // nem a área adm: o login do comércio não abre o adm
  const blocked = await ze.get('/adm');
  assert.equal(blocked.status, 302);
  assert.equal(blocked.headers.get('location'), '/adm/entrar');

  // Equipe ClubPay
  const equipe = await staffLogin();
  const queue = await (await equipe.get('/adm/chamados')).text();
  assert.match(queue, /Cartão não abre no iPhone/);
  assert.match(queue, /Padaria Chamado/);
  const reply = await equipe.post(`/adm/chamados/${id}/responder`, { body: 'Já corrigimos, pode pedir para tentar de novo.' }, `/adm/chamados/${id}`);
  assert.equal(reply.status, 302);
  const admView = await equipe.get(`/adm/chamados/${id}`);
  assert.equal(admView.status, 200);
  const admHtml = await admView.text();
  assert.match(admHtml, /data-chat/);
  assert.match(admHtml, /class="bub is-me is-first"/); // resposta da equipe à direita para a equipe

  const after = await (await rosa.get(ticketPath)).text();
  assert.match(after, /Já corrigimos, pode pedir para tentar de novo\./);
  assert.match(after, /Equipe ClubPay/);
  assert.match(after, /Respondido/);

  // Resposta do comércio volta o chamado para a fila
  await rosa.post(`${ticketPath}/responder`, { body: 'ok' }, ticketPath);
  assert.match(await (await rosa.get(ticketPath)).text(), />ok</); // resposta curta, estilo conversa
  await rosa.post(`${ticketPath}/responder`, { body: 'Funcionou, obrigada!' }, ticketPath);
  assert.match(await (await equipe.get('/adm/chamados?status=open')).text(), /Cartão não abre no iPhone/);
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

test('avisos: o sino conta os chamados, a resposta fica não lida até abrir, e o aparelho recebe a notificação', async (t) => {
  const crypto = require('node:crypto');
  loyalty.createCompany({ companyName: 'Loja Sino', ownerName: 'Bia', email: 'bia@exemplo.com', password: 'SenhaForte123' });
  const bia = await login('bia@exemplo.com'), equipe = await staffLogin(), rosa = await loginOwner(baseUrl, 'rosa@exemplo.com', 'NovaSenha2026');
  const avisos = async (c, area) => (await c.get(`/${area}/avisos`)).json();
  const antes = await avisos(equipe, 'adm');

  // Aparelhos: um da equipe e um da loja
  const real = global.fetch, got = []; let status = 201;
  t.after(() => { global.fetch = real; });
  global.fetch = async (url, o) => { if (!String(url).startsWith('https://fcm.')) return real(url, o); got.push(String(url).split('/').pop()); return new Response(null, { status }); };
  const device = (name) => { const k = crypto.createECDH('prime256v1'); k.generateKeys(); return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: k.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') }; };
  assert.equal((await equipe.post('/adm/avisos/aparelho', device('equipe'), '/adm/chamados')).status, 200);
  assert.equal((await bia.post('/app/avisos/aparelho', device('bia'), '/app/suporte')).status, 200);
  assert.equal((await bia.post('/app/avisos/aparelho', { ...device('x'), endpoint: 'https://localhost/x' }, '/app/suporte')).status, 400);
  assert.equal((await fetch(`${baseUrl}/adm/avisos`, { redirect: 'manual' })).status, 302, 'sem login não mostra nada');
  const seguinte = () => new Promise((r) => setTimeout(r, 50));

  // Abrir chamado: número sobe no adm e o aparelho da equipe é avisado
  const path = (await bia.post('/app/suporte', { subject: 'Preciso de ajuda', body: 'O leitor não abre.' })).headers.get('location');
  await seguinte();
  const novo = await avisos(equipe, 'adm');
  assert.equal(novo.n, antes.n + 1);
  assert.ok(novo.last > antes.last);
  assert.equal(novo.title, 'Chamado de Loja Sino');
  assert.equal(novo.url, path.replace('/app/suporte', '/adm/chamados'));
  assert.deepEqual(got, ['equipe']);
  assert.match(await (await equipe.get('/adm')).text(), new RegExp(`class="nav-n" data-aviso-n >${novo.n}<`));

  // Resposta da equipe: não lida só para a loja dona do chamado, até ela abrir
  await equipe.post(`${novo.url}/responder`, { body: 'Atualize a página.' }, novo.url);
  await seguinte();
  assert.deepEqual(got, ['equipe', 'bia']);
  assert.equal((await avisos(equipe, 'adm')).n, antes.n);
  assert.equal((await avisos(bia, 'app')).n, 1);
  assert.equal((await avisos(rosa, 'app')).n, 0);
  assert.match(await (await bia.get('/app/suporte')).text(), /Nova resposta/);
  // A equipe olhando o painel da loja não marca como lida
  const d = dbm.get(), cid = d.prepare(`SELECT id FROM companies WHERE name = 'Loja Sino'`).get().id;
  d.prepare('UPDATE sessions SET read_only = 1 WHERE user_id IN (SELECT id FROM users WHERE company_id = ?)').run(cid);
  await bia.get(path);
  assert.equal((await avisos(bia, 'app')).n, 1);
  d.prepare('UPDATE sessions SET read_only = 0').run();
  await bia.get(path);
  assert.equal((await avisos(bia, 'app')).n, 0);

  // Desligar o aparelho; aparelho que sumiu é esquecido; quem saiu de ADMIN_EMAILS não recebe
  await bia.post('/app/avisos/aparelho', { off: '1', endpoint: 'https://fcm.googleapis.com/fcm/send/bia' }, '/app/suporte');
  config.adminEmails = [];
  await bia.post(`${path}/responder`, { body: 'Oi' }, path); await seguinte();
  assert.equal(got.length, 2);
  config.adminEmails = ['equipe@clubpay.test']; status = 410;
  await bia.post(`${path}/responder`, { body: 'Oi de novo' }, path); await seguinte();
  assert.equal(got.length, 3);
  assert.equal(d.prepare('SELECT COUNT(*) AS n FROM support_devices').get().n, 0);

  // Plano vencido: o sino continua; e perguntar sozinho não prolonga o login
  d.prepare(`UPDATE companies SET created_at = datetime('now', '-30 days') WHERE id = ?`).run(cid);
  assert.equal((await bia.get('/app/avisos')).status, 200);
  const exp = () => d.prepare('SELECT MIN(expires_at) AS e FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id = ?)').get(cid).e;
  d.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() + 600000);
  const e = exp(); await bia.get('/app/avisos'); assert.equal(exp(), e);
  await bia.get('/app/suporte'); assert.ok(exp() > e);
});

test('banco antigo: conversas de antes da novidade entram como lidas', () => {
  const file = require('node:path').join(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'clubpay-')), 'a.db');
  const old = dbm.open(file);
  old.exec(`INSERT INTO companies (id, name, slug) VALUES (1, 'A', 'a'); INSERT INTO support_tickets (id, company_id, subject) VALUES (1, 1, 'x');
    INSERT INTO support_messages (id, ticket_id, author_type, author_name, body) VALUES (7, 1, 'staff', 'E', 'oi'); ALTER TABLE support_tickets DROP COLUMN owner_seen;`);
  old.close();
  const d = dbm.open(file);
  assert.equal(d.prepare('SELECT owner_seen FROM support_tickets').get().owner_seen, 7);
  d.close();
});

test('WhatsApp do assinante: opcional no cadastro, cobrado no painel e visível para a equipe', async () => {
  const wa = require('../src/services/whatsapp');
  for (const [v, d] of [['(11) 91234-5678', '5511912345678'], ['011 91234 5678', '5511912345678'], ['+55 11 91234-5678', '5511912345678'], ['5511912345678', '5511912345678'], ['(55) 99123-4567', '5555991234567'], ['+351 912 345 678', '351912345678'], ['', '']]) assert.equal(wa.clean(v), d, v);
  for (const v of ['123', '91234-5678', 'abc', '11 11111111111', '<b>']) assert.throws(() => wa.clean(v), /WhatsApp válido/, v);

  const page = await fetch(`${baseUrl}/cadastro`), cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = csrfOf(await page.text());
  const signup = (data) => fetch(`${baseUrl}/cadastro`, { method: 'POST', redirect: 'manual', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, owner_name: 'Lia', password: 'SenhaForte123', accept: '1', ...data }) });
  const bad = await signup({ company_name: 'Com Zap', email: 'zap@exemplo.com', whatsapp: '123' });
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /WhatsApp válido[\s\S]*value="123"/);
  assert.equal((await signup({ company_name: 'Com Zap', email: 'zap@exemplo.com', whatsapp: '(11) 91234-5678' })).status, 302);
  assert.equal((await signup({ company_name: 'Sem Zap', email: 'semzap@exemplo.com' })).status, 302);

  assert.doesNotMatch(await (await (await login('zap@exemplo.com')).get('/app')).text(), /Falta o seu WhatsApp/);
  const sem = await login('semzap@exemplo.com');
  assert.match(await (await sem.get('/app')).text(), /Falta o seu WhatsApp/);
  const equipe = await staffLogin();
  const semLista = await (await equipe.get('/adm/empresas?whatsapp=sem')).text();
  assert.ok(semLista.includes('Sem Zap') && !semLista.includes('Com Zap'));
  assert.match(await (await equipe.get('/adm/empresas?q=91234-5678')).text(), /Com Zap[\s\S]*wa\.me\/5511912345678/);

  // Funcionário não é cobrado nem muda o número
  const role = (r) => dbm.get().prepare("UPDATE users SET role = ? WHERE email = 'semzap@exemplo.com'").run(r);
  role('staff');
  assert.doesNotMatch(await (await sem.get('/app')).text(), /Falta o seu WhatsApp/);
  await sem.post('/app/conta/whatsapp', { whatsapp: '(21) 98888-7777' }, '/app/conta');
  const number = () => dbm.get().prepare("SELECT whatsapp FROM companies WHERE name = 'Sem Zap'").get().whatsapp;
  assert.equal(number(), null);
  role('owner');
  // Número de outra conta: recusado no painel e no cadastro, em qualquer formato
  const flashOf = async (r) => (await fetch(`${baseUrl}/app`, { headers: { cookie: `${sem.session}; ${r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')}` } })).text();
  const no = await sem.post('/app/conta/whatsapp', { whatsapp: '+55 11 91234 5678' }, '/app');
  assert.equal(number(), null);
  assert.match(await flashOf(no), /já está em uso em outra conta/);
  const dup = await signup({ company_name: 'Repetida', email: 'rep@exemplo.com', whatsapp: '11912345678' });
  assert.equal(dup.status, 400);
  assert.match(await dup.text(), /já está em uso em outra conta/);
  assert.equal(dbm.get().prepare("SELECT COUNT(*) AS n FROM companies WHERE name = 'Repetida'").get().n, 0);
  // Quem já tinha o número repetido continua conseguindo salvar o próprio
  dbm.get().prepare("UPDATE companies SET whatsapp = '5511912345678' WHERE name = 'Sem Zap'").run();
  const again = await sem.post('/app/conta/whatsapp', { whatsapp: '11912345678' }, '/app/conta');
  assert.match(await flashOf(again), /WhatsApp salvo/);
  dbm.get().prepare("UPDATE companies SET whatsapp = NULL WHERE name = 'Sem Zap'").run();
  await sem.post('/app/conta/whatsapp', { whatsapp: '(21) 98888-7777' }, '/app');
  assert.equal(number(), '5521988887777');
  assert.doesNotMatch(await (await sem.get('/app')).text(), /Falta o seu WhatsApp/);
});

test('avisos na hora: a tela aberta da equipe e da loja certa é avisada; sem login não conecta', async () => {
  const live = require('../src/services/live');
  loyalty.createCompany({ companyName: 'Loja Viva', ownerName: 'Ivo', email: 'ivo@exemplo.com', password: 'SenhaForte123' });
  loyalty.createCompany({ companyName: 'Loja Vizinha', ownerName: 'Lu', email: 'lu@exemplo.com', password: 'SenhaForte123' });
  const ivo = await login('ivo@exemplo.com'), lu = await login('lu@exemplo.com'), equipe = await staffLogin();
  const listen = async (c, area) => {
    const ctl = new AbortController(), r = await fetch(`${baseUrl}/${area}/avisos/vivo`, { headers: { cookie: c.session }, signal: ctl.signal });
    assert.match(r.headers.get('content-type'), /text\/event-stream/);
    const o = { n: 0, stop: () => ctl.abort() };
    (async () => { try { for await (const b of r.body) o.n += Buffer.from(b).toString().split('data: mudou').length - 1; } catch { /* fechado */ } })();
    return o;
  };
  const [adm, loja, vizinha] = [await listen(equipe, 'adm'), await listen(ivo, 'app'), await listen(lu, 'app')];
  const wait = () => new Promise((r) => setTimeout(r, 60));
  const path = (await ivo.post('/app/suporte', { subject: 'Ao vivo', body: 'Chegou na hora?' })).headers.get('location');
  await wait();
  assert.deepEqual([adm.n, loja.n, vizinha.n], [1, 1, 0]);
  const adm1 = path.replace('/app/suporte', '/adm/chamados');
  await equipe.post(`${adm1}/responder`, { body: 'Chegou!' }, adm1); await wait();
  assert.deepEqual([adm.n, loja.n, vizinha.n], [2, 2, 0]);
  assert.equal((await fetch(`${baseUrl}/adm/avisos/vivo`, { redirect: 'manual' })).status, 302);
  assert.equal((await fetch(`${baseUrl}/app/avisos/vivo`, { redirect: 'manual' })).status, 302);
  const extra = []; for (let i = 1; i < live.MAX_PER_PERSON; i++) extra.push(await listen(lu, 'app'));
  assert.equal((await lu.get('/app/avisos/vivo')).status, 204, 'limite de conexões por pessoa');
  for (const o of [adm, loja, vizinha, ...extra]) o.stop();
});

test('WhatsApp de suporte: a equipe define no adm e só as lojas veem, no Suporte', async () => {
  const equipe = await staffLogin('equipe@clubpay.test'), rosa = await loginOwner(baseUrl, 'rosa@exemplo.com', 'NovaSenha2026');
  const suporte = async () => (await rosa.get('/app/suporte')).text();
  assert.match(await suporte(), /Abrir um chamado/);
  assert.doesNotMatch(await suporte(), /Chamar no WhatsApp/);
  const save = (number, hours = '') => equipe.post('/adm/documentos/whatsapp', { number, hours }, '/adm/documentos');
  await save('123');
  assert.doesNotMatch(await suporte(), /Chamar no WhatsApp/);
  await save('(11) 91234-5678', 'Seg a sex <b>');
  const h = await suporte();
  assert.match(h, /https:\/\/wa\.me\/5511912345678\?text=Ol%C3%A1!%20Sou%20da%20empresa%20Padaria%20Nova/);
  assert.match(h, /\(11\) 91234-5678 · Seg a sex &lt;b&gt;/);
  for (const p of ['/', '/entrar', '/termos']) assert.ok(!(await (await fetch(baseUrl + p)).text()).includes('5511912345678'), 'não fica público');
  await save('');
  assert.doesNotMatch(await suporte(), /Chamar no WhatsApp/);
});

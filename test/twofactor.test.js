'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');
const config = require('../src/config');
const { createApp } = require('../src/app');
const { loginStaff, csrfOf, cookiesOf } = require('./helpers');
const tf = require('../src/services/twofactor');
const mailer = require('../src/services/mailer');

const EMAIL = 'equipe@clubpay.test', SENHA = 'SenhaDaEquipe2026';
let server, baseUrl, equipe, mails = [];
before(async () => {
  dbm.setInstance(dbm.open(':memory:'));
  config.adminEmails = [EMAIL];
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  equipe = await loginStaff(baseUrl);
  mailer.send = async (m) => { mails.push(m); return true; };
});
after(() => server.close());

const user = () => dbm.get().prepare('SELECT * FROM staff_users WHERE email = ?').get(EMAIL);
// Cada passo de 30 s só vale uma vez: o teste "esquece" o último para não esperar.
const fresh = () => { dbm.get().prepare('UPDATE staff_users SET totp_last_step = 0').run(); return tf.codeAt(user().totp_secret, Math.floor(Date.now() / tf.STEP_MS)); };
/** Digita a senha e devolve um navegador parado na etapa do código. */
async function senha() {
  const page = await fetch(`${baseUrl}/adm/entrar`);
  let jar = cookiesOf(page);
  const send = async (path, data, html) => {
    const r = await fetch(baseUrl + path, { method: 'POST', redirect: 'manual', headers: { cookie: jar.join('; '), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrfOf(html), ...data }) });
    jar = [...jar, ...cookiesOf(r)];
    return r;
  };
  const r = await send('/adm/entrar', { email: EMAIL, password: SENHA }, await page.text());
  const get = (path) => fetch(baseUrl + path, { redirect: 'manual', headers: { cookie: jar.join('; ') } });
  return { r, get, codigo: async (code) => send('/adm/codigo', { code }, await (await get('/adm/codigo')).text()) };
}

test('código segue o padrão (RFC 6238) e não vale duas vezes', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(tf.codeAt(secret, 1), '287082');
  assert.equal(tf.codeAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(tf.matchStep(secret, '287082', 0, 59000), 1);
  assert.equal(tf.matchStep(secret, '287082', 1, 59000), null);
  assert.equal(tf.matchStep(secret, '287082', 0, 200000), null);
});

let codigos;
test('ligar pede a senha e um código certo, e mostra os códigos de reserva uma vez', async () => {
  assert.match(await (await equipe.get('/adm')).text(), /Ligar agora/);
  assert.equal((await equipe.post('/adm/seguranca/iniciar', { password: 'errada' }, '/adm/seguranca')).status, 401);
  assert.equal(user().totp_pending, null);
  assert.match(await (await equipe.post('/adm/seguranca/iniciar', { password: SENHA }, '/adm/seguranca')).text(), /otpauth:\/\/totp/);
  await equipe.post('/adm/seguranca/confirmar', { code: 'abc' }, '/adm/seguranca');
  assert.equal(user().totp_secret, null, 'código errado não liga');
  const h = await (await equipe.post('/adm/seguranca/confirmar', { code: tf.codeAt(user().totp_pending, Math.floor(Date.now() / tf.STEP_MS)) }, '/adm/seguranca')).text();
  codigos = [...h.matchAll(/<li>([A-Z2-9]{5}-[A-Z2-9]{5})<\/li>/g)].map((m) => m[1]);
  assert.equal(codigos.length, 8);
  const depois = await (await equipe.get('/adm/seguranca')).text();
  assert.ok(!depois.includes(codigos[0]) && !depois.includes(user().totp_secret));
  assert.doesNotMatch(await (await equipe.get('/adm')).text(), /Ligar agora/);
});

test('só a senha não entra; com o código entra; o mesmo código não serve de novo', async () => {
  const a = await senha();
  assert.equal(a.r.headers.get('location'), '/adm/codigo');
  assert.equal((await a.get('/adm')).headers.get('location'), '/adm/entrar');
  assert.equal((await a.codigo('000')).status, 401);
  const code = fresh();
  assert.equal((await a.codigo(code)).headers.get('location'), '/adm');
  assert.equal((await a.get('/adm')).status, 200);
  assert.equal((await (await senha()).codigo(code)).status, 401);
});

test('código de reserva entra uma vez e avisa por e-mail', async () => {
  mails = [];
  assert.equal((await (await senha()).codigo(codigos[0].toLowerCase())).headers.get('location'), '/adm');
  assert.ok(mails.some((m) => /reserva/.test(m.subject)));
  assert.equal((await (await senha()).codigo(codigos[0])).status, 401);
});

test('trocar a senha pelo e-mail também pede o código', async () => {
  await assert.rejects(loginStaff(baseUrl, EMAIL, SENHA), /primeiro acesso falhou \(302\)/, 'não abre o painel direto');
  assert.equal(dbm.get().prepare('SELECT COUNT(*) AS n FROM staff_sessions').get().n, 0, 'e desconecta os aparelhos');
  assert.ok(user().totp_secret);
});

test('cinco erros travam os códigos, mesmo digitando a senha de novo', async () => {
  dbm.get().prepare('UPDATE staff_users SET totp_failed = 0').run();
  mails = [];
  for (let i = 0; i < 5; i++) assert.throws(() => tf.spend(user().id, 'ZZZ', null), { status: 401 });
  assert.ok(mails.some((m) => /códigos errados/.test(m.subject)));
  assert.equal((await (await senha()).codigo(fresh())).status, 429);
  dbm.get().prepare('UPDATE staff_users SET totp_locked_until = 0').run();
  assert.equal((await (await senha()).codigo(fresh())).headers.get('location'), '/adm');
});

test('a emergência do servidor desliga uma vez só, e só para o e-mail certo', () => {
  const tenta = () => { tf.applyReset(user(), null); return tf.isOn(user().id); };
  config.admin2faReset = 'outra@clubpay.test';
  assert.equal(tenta(), true);
  config.admin2faReset = EMAIL;
  assert.equal(tenta(), false);
  tf.start(user().id);
  const staff = { ...user(), idHash: '' };
  tf.confirm(staff, tf.codeAt(user().totp_pending, Math.floor(Date.now() / tf.STEP_MS)), null);
  assert.equal(tenta(), true, 'o mesmo valor não vale de novo');
  assert.throws(() => tf.disable(staff, '1', null));
  tf.disable(staff, fresh(), null);
  assert.equal(tf.isOn(user().id), false);
});

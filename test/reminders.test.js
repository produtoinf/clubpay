'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const loyalty = require('../src/services/loyalty');
const reminders = require('../src/services/reminders');

const DAY = 86400000;
const realFetch = global.fetch;
const sent = [];
let failNext = false;

before(() => {
  config.mail.resendKey = 'teste';
  config.mail.from = 'ClubPay <avisos@exemplo.com>';
  global.fetch = async (url, opts) => {
    if (String(url) === 'https://api.resend.com/emails') {
      if (failNext) { failNext = false; return new Response('erro', { status: 500 }); }
      sent.push(JSON.parse(opts.body));
      return new Response('{"id":"x"}', { status: 200 });
    }
    return realFetch(url, opts);
  };
});
after(() => { global.fetch = realFetch; });

const company = (email, { paidUntil = null, plan = 'essencial', createdAgoDays = 0 } = {}) => {
  const c = loyalty.createCompany({ companyName: `Loja ${email}`, ownerName: 'Dona Maria', email, password: 'SenhaForte123' });
  const db = dbm.get();
  db.prepare(`UPDATE companies SET created_at = datetime('now', ?) WHERE id = ?`).run(`-${createdAgoDays} days`, c.companyId);
  if (paidUntil) db.prepare(`UPDATE companies SET plan = ?, plan_cycle = 'mensal', paid_until = ? WHERE id = ?`).run(plan, paidUntil.toISOString(), c.companyId);
  return c;
};
const to = (email) => sent.filter((m) => m.to[0] === email);

test('plano pago: avisa 3 dias antes, no último dia e depois de vencer, uma vez cada', async () => {
  const now = new Date();
  company('tres@x.com', { paidUntil: new Date(now.getTime() + 2.5 * DAY) });
  company('hoje@x.com', { paidUntil: new Date(now.getTime() + 5 * 3600000) });
  company('venceu@x.com', { paidUntil: new Date(now.getTime() - DAY) });
  company('longe@x.com', { paidUntil: new Date(now.getTime() + 20 * DAY) });
  company('antigo@x.com', { paidUntil: new Date(now.getTime() - 10 * DAY) });
  await reminders.run(now);
  assert.match(to('tres@x.com')[0].subject, /vence em 3 dias/);
  assert.match(to('tres@x.com')[0].html, /\/app\/assinatura/);
  assert.match(to('hoje@x.com')[0].subject, /menos de 24 horas/);
  assert.match(to('venceu@x.com')[0].subject, /venceu/);
  assert.equal(to('longe@x.com').length, 0);
  assert.equal(to('antigo@x.com').length, 0);
  const before = sent.length;
  await reminders.run(now);
  assert.equal(sent.length, before, 'não repete o mesmo lembrete');
});

test('teste grátis: avisa no último dia e quando termina', async () => {
  const now = new Date();
  company('trialfim@x.com', { createdAgoDays: 2.5 });
  company('trialacabou@x.com', { createdAgoDays: 4 });
  company('trialnovo@x.com');
  await reminders.run(now);
  assert.match(to('trialfim@x.com')[0].subject, /termina em breve/);
  assert.match(to('trialacabou@x.com')[0].subject, /terminou/);
  assert.equal(to('trialnovo@x.com').length, 0);
});

test('renovou: o lembrete do novo período volta a valer; empresa bloqueada não recebe', async () => {
  const now = new Date();
  const c = company('renova@x.com', { paidUntil: new Date(now.getTime() + 2 * DAY) });
  await reminders.run(now);
  assert.equal(to('renova@x.com').length, 1);
  dbm.get().prepare('UPDATE companies SET paid_until = ? WHERE id = ?').run(new Date(now.getTime() + 32 * DAY).toISOString(), c.companyId);
  await reminders.run(new Date(now.getTime() + 30 * DAY));
  assert.equal(to('renova@x.com').length, 2);
  const b = company('bloq@x.com', { paidUntil: new Date(now.getTime() + 2 * DAY) });
  dbm.get().prepare('UPDATE companies SET blocked = 1 WHERE id = ?').run(b.companyId);
  await reminders.run(now);
  assert.equal(to('bloq@x.com').length, 0);
});

test('falha no envio: tenta de novo na próxima rodada', async () => {
  const now = new Date();
  company('falha@x.com', { paidUntil: new Date(now.getTime() + 2 * DAY) });
  // Lembretes pendentes das outras empresas já foram enviados; só esta falta.
  failNext = true;
  const r1 = await reminders.run(now);
  assert.equal(r1.failed, 1);
  assert.equal(to('falha@x.com').length, 0);
  await reminders.run(now);
  assert.equal(to('falha@x.com').length, 1);
});

test('sem e-mail configurado: não envia nada nem marca como enviado', async () => {
  const now = new Date();
  config.mail.resendKey = '';
  company('semmail@x.com', { paidUntil: new Date(now.getTime() + 2 * DAY) });
  await reminders.run(now);
  config.mail.resendKey = 'teste';
  await reminders.run(now);
  assert.equal(to('semmail@x.com').length, 1);
});

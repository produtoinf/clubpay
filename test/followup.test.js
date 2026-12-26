'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');
dbm.setInstance(dbm.open(':memory:'));
const config = require('../src/config');
const loyalty = require('../src/services/loyalty');
const { loginOwner, loginStaff } = require('./helpers');

let server, base, equipe, id;
const d = () => dbm.get();
before(async () => {
  config.adminEmails = ['equipe@clubpay.test'];
  id = loyalty.createCompany({ companyName: 'Loja <Um>', ownerName: 'Ana Dias', email: 'ana@exemplo.com', password: 'SenhaForte123', whatsapp: '(11) 91234-5678' }).companyId;
  server = require('../src/app').createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  equipe = await loginStaff(base);
});
after(() => server.close());
const followup = require('../src/services/followup');
const tab = (t) => followup.list({ tab: t }).rows.map((c) => c.id);
const save = (data) => equipe.post(`/adm/followup/${id}`, { channel: 'whatsapp', stage: 'conversa', next: '', body: '', ...data }, '/adm/followup');
const get = async (p) => (await equipe.get(p)).text();

test('follow-up: a fila mostra o motivo, o contato tira dela e o retorno traz de volta', async () => {
  const h = await get('/adm/followup');
  assert.match(h, /Cadastro novo/);
  assert.match(h, /Loja &lt;Um&gt;/);
  assert.match(h, /https:\/\/wa\.me\/5511912345678\?text=Oi%2C%20Ana!/);

  // Anotação interna não conta como conversa
  await save({ channel: 'nota', body: 'Ligar depois do almoço' });
  assert.deepEqual(tab('hoje'), [id]);
  const r = await save({ body: 'Gostou <b>', back: '/adm/followup?aba=hoje', next: '3' });
  assert.equal(r.headers.get('location'), '/adm/followup?aba=hoje');
  assert.deepEqual([tab('hoje'), tab('agendados')], [[], [id]]);
  const page = await get(`/adm/empresas/${id}`);
  assert.match(page, /Gostou &lt;b&gt;/);
  assert.match(page, /Ligar depois do almoço/);

  // Chegou o dia do retorno
  d().prepare('UPDATE followups SET next_on = ?').run(followup.dayOf(new Date(Date.now() - 86400000)));
  assert.deepEqual(tab('hoje'), [id]);
  assert.match(await get('/adm/followup'), /Retorno atrasado desde/);
  await save({});
  assert.deepEqual(tab('hoje'), []);
});

test('follow-up: prazo do plano fura a fila, cada motivo aparece uma vez, e sem interesse sai de vez', async () => {
  const label = () => followup.forCompany(id).reason?.label;
  await save({ next: '30' });
  d().prepare(`UPDATE companies SET created_at = datetime('now', '-2 days', '-12 hours')`).run();
  assert.equal(label(), 'Teste grátis acabando');
  assert.deepEqual(tab('hoje'), [id], 'mesmo com retorno marcado para depois');
  await save({});
  assert.deepEqual(tab('hoje'), []);
  d().prepare(`UPDATE companies SET created_at = datetime('now', '-5 days')`).run();
  assert.equal(label(), 'Teste acabou sem assinar');
  assert.deepEqual(tab('hoje'), [id]);
  d().prepare(`UPDATE companies SET plan = 'essencial', plan_cycle = 'mensal', paid_until = datetime('now', '+3 days')`).run();
  assert.equal(label(), 'Plano vencendo');
  d().prepare(`UPDATE companies SET paid_until = datetime('now', '+20 days')`).run();
  assert.equal(label(), 'Ainda sem clientes');
  loyalty.createCustomerWithCard(id, { name: 'Cli', email: 'cli@exemplo.com' });
  d().prepare(`UPDATE users SET last_login_at = datetime('now', '-9 days')`).run();
  assert.equal(label(), 'Sem entrar há mais de 7 dias');
  d().prepare(`UPDATE companies SET paid_until = datetime('now', '-1 days')`).run();
  assert.equal(label(), 'Plano vencido');
  await save({ stage: 'perdido', next: '3' });
  assert.deepEqual([tab('hoje'), tab('agendados'), tab('perdidos')], [[], [], [id]]);
});

test('follow-up: a data escolhida vale mais que o prazo pronto', async () => {
  const date = followup.dayOf(new Date(Date.now() + 40 * 86400000));
  await save({ next: '3', date });
  assert.equal(followup.forCompany(id).next_on, date);
});

test('follow-up: recusa dados inválidos, não redireciona para fora e é só da equipe', async () => {
  const n = () => d().prepare('SELECT COUNT(*) AS n FROM followup_notes').get().n, before = n();
  for (const bad of [{ stage: 'x' }, { channel: 'x' }, { channel: 'nota' }, { next: 'data', date: '2020-01-01' }, { next: 'data', date: '2027-02-31' }, { next: 'data' }]) await save(bad);
  assert.equal(n(), before);
  for (const back of ['https://evil.test', '//evil.test', '/adm/followup?aba=hoje\n//x', '/adm/sair']) assert.equal((await save({ back })).headers.get('location'), '/adm/followup');
  assert.equal((await fetch(`${base}/adm/followup`, { redirect: 'manual' })).headers.get('location'), '/adm/entrar');
  const ana = await loginOwner(base, 'ana@exemplo.com');
  assert.equal((await ana.get('/adm/followup')).headers.get('location'), '/adm/entrar');
  assert.doesNotMatch(await (await ana.get('/app/conta')).text(), /Gostou/);
});

test('follow-up: mensagens prontas podem ser editadas, criadas e apagadas, e entram na conversa', async () => {
  const m = require('../src/services/followup-messages');
  assert.equal(m.fill('Oi, {nome}! {loja}', { nome: '$&', loja: '{nome}' }), 'Oi, $&! {nome}');
  assert.equal(m.fill('Oi, {nome}! {loja}', { nome: '', loja: 'X' }), 'Oi! X');
  const post = (data) => equipe.post('/adm/followup/mensagens', data);
  await post({ title: 'Plano <anual>', text: 'Oi, {nome}! Já viu o plano anual para a {loja}?' });
  let own = m.list().filter((x) => x.own);
  assert.equal(own.length, 1);
  const h = await get('/adm/followup?aba=todos');
  assert.match(h, /Plano &lt;anual&gt;<\/option>/);
  assert.match(h, /data-nome="Ana" data-loja="Loja &lt;Um&gt;"/);
  assert.match(h, /src="\/static\/followup\.js/);
  await post({ id: own[0].id, title: 'Anual', text: 'Texto novo {nome}' });
  assert.equal(m.list().find((x) => x.own).title, 'Anual');
  await post({ id: 'geral', text: 'Tudo bem, {nome}?' });
  assert.ok(m.list().find((x) => x.id === 'geral').edited);
  await post({ id: 'geral', remove: '1' });
  await post({ id: own[0].id, remove: '1' });
  await post({ title: 'x', text: '' });
  await post({ id: 'nao-existe', title: 'Teste', text: 'Texto qualquer' });
  own = m.list();
  assert.ok(own.length === 8 && !own.some((x) => x.edited || x.own));
  // Todo motivo da fila tem a sua mensagem
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/services/followup.js'), 'utf8');
  for (const [, key] of src.matchAll(/key: [`']([a-z_]+)/g)) assert.ok(own.some((x) => x.id === key), key);
});

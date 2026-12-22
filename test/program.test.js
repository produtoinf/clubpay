'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');
dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const { createApp } = require('../src/app');
const { loginOwner } = require('./helpers');

const c = loyalty.createCompany({ companyName: 'Loja Programa', ownerName: 'Dona Loja', email: 'dona@programa.test', password: 'SenhaForte123' });
const server = createApp().listen(0);
const ready = new Promise((r) => { if (server.listening) r(); else server.once('listening', r); });
after(() => server.close());

test('programa: a tela tem todos os campos e salva', async () => {
  await ready;
  const o = await loginOwner(`http://127.0.0.1:${server.address().port}`, 'dona@programa.test');
  const h = await (await o.get('/app/programa')).text();
  const form = h.match(/<form method="post" action="\/app\/programa" [\s\S]*?<\/form>/)[0];
  for (const n of ['name', 'bg_color', 'fg_color', 'label_color', 'loyalty_mode', 'points_per_real', 'stamps_per_purchase', 'min_purchase', 'welcome_points', 'max_points_per_purchase', 'max_purchases_per_day', 'terms']) {
    assert.ok(form.includes(`name="${n}"`), `falta o campo ${n}`);
  }
  for (const id of ['foto', 'perto-da-loja', 'previa']) assert.ok(h.includes(`id="${id}"`), `falta #${id}`);
  const r = await o.post('/app/programa', { name: 'Clube Novo', bg_color: '#1e3a8a', fg_color: '#ffffff', label_color: '#bfdbfe', loyalty_mode: 'stamps', points_per_real: '1', stamps_per_purchase: '2',
    min_purchase: '20,00', welcome_points: '1', max_points_per_purchase: '10', max_purchases_per_day: '3', terms: 'Regras' });
  assert.equal(r.status, 302);
  const p = loyalty.getProgram(c.companyId);
  assert.deepEqual([p.name, p.bg_color, p.loyalty_mode, p.stamps_per_purchase, p.min_purchase_cents, p.max_purchases_per_day], ['Clube Novo', '#1e3a8a', 'stamps', 2, 2000, 3]);
});

test('programa: a prévia usa a recompensa ativa mais barata', async () => {
  await ready;
  loyalty.saveReward(c.companyId, { name: 'Prêmio caro', points_cost: '15', active: '1' });
  loyalty.saveReward(c.companyId, { name: 'Prêmio perto', points_cost: '8', active: '1' });
  loyalty.saveReward(c.companyId, { name: 'Prêmio desligado', points_cost: '2' });
  const o = await loginOwner(`http://127.0.0.1:${server.address().port}`, 'dona@programa.test');
  const h = await (await o.get('/app/programa')).text();
  assert.match(h, /<strong>Prêmio perto<\/strong>/);
  assert.match(h, /data-card-mode="stamps">Faltam 5 selos</); // 3 de 8 selos na prévia
  assert.match(h, /data-card-mode="points" hidden>/);
  assert.equal((h.match(/<div class="pc-stamps"[\s\S]*?<\/div>/)[0].match(/<i /g) || []).length, 8);
  assert.doesNotMatch(h, /Prêmio desligado/);
});

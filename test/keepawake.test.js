'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const keepawake = require('../src/services/keepawake');

const RENDER = { RENDER_EXTERNAL_URL: 'https://clubpay-x.onrender.com/' };

test('manter acordado: só liga no Render e pode ser desligado', () => {
  assert.equal(keepawake.target(RENDER), 'https://clubpay-x.onrender.com/healthz');
  assert.equal(keepawake.target({}), null);
  assert.equal(keepawake.target({ ...RENDER, KEEP_AWAKE: '0' }), null);
  assert.equal(keepawake.schedule({}), null);
});

test('manter acordado: visita antes dos 15 minutos do Render', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = t.mock.method(globalThis, 'fetch', async () => new Response('{"ok":true}'));
  keepawake.schedule(RENDER);
  assert.equal(f.mock.callCount(), 0);
  t.mock.timers.tick(14 * 60 * 1000);
  assert.equal(f.mock.callCount(), 1);
  assert.equal(f.mock.calls[0].arguments[0], 'https://clubpay-x.onrender.com/healthz');
});

test('manter acordado: falha na visita não derruba o servidor', async (t) => {
  t.mock.method(console, 'warn', () => {});
  assert.equal(await keepawake.ping('https://x/healthz', async () => { throw new Error('sem rede'); }), false);
  assert.equal(await keepawake.ping('https://x/healthz', async () => new Response('', { status: 503 })), false);
  assert.equal(await keepawake.ping('https://x/healthz', async () => new Response('ok')), true);
});

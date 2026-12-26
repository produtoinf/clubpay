'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const config = require('../src/config');
const { loginOwner } = require('./helpers');
const { decodePng } = require('../src/services/preview');
const jsQR = require('../public/vendor/jsQR.js');

let server, base, a, b;
before(async () => {
  for (const n of ['a', 'b']) loyalty.createCompany({ companyName: `Loja <${n}> & Cia`, ownerName: 'Dona', email: `${n}@exemplo.com`, password: 'SenhaForte123' });
  server = require('../src/app').createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  a = await loginOwner(base, 'a@exemplo.com');
  b = await loginOwner(base, 'b@exemplo.com');
});
after(() => server.close());

const slugOf = (email) => dbm.get().prepare('SELECT c.slug FROM companies c JOIN users u ON u.company_id = c.id WHERE u.email = ?').get(email).slug;

test('QR Code: exige login e aparece no menu e nos primeiros passos', async () => {
  for (const p of ['/app/qrcode', '/app/qrcode/qr.png', '/app/qrcode/qr.svg']) assert.equal((await fetch(base + p, { redirect: 'manual' })).status, 302);
  const home = await (await a.get('/app')).text();
  assert.ok((home.match(/href="\/app\/qrcode"/g) || []).length >= 2);
});

test('QR Code: cada loja recebe o endereço dela, e o PNG é lido de verdade', async () => {
  for (const [client, email] of [[a, 'a@exemplo.com'], [b, 'b@exemplo.com']]) {
    const r = await client.get('/app/qrcode/qr.png');
    assert.equal(r.headers.get('content-type'), 'image/png');
    const img = decodePng(Buffer.from(await r.arrayBuffer()));
    assert.ok(img.w >= 1500);
    assert.equal(jsQR(new Uint8ClampedArray(img.px), img.w, img.h).data, `${config.baseUrl}/c/${slugOf(email)}`);
  }
  const svg = await a.get('/app/qrcode/qr.svg');
  assert.match(svg.headers.get('content-type'), /svg/);
  assert.match(await svg.text(), /^<svg xmlns=/);
});

test('QR Code: cartaz mostra a loja e o prêmio dela, com o texto escapado', async () => {
  const cid = dbm.get().prepare("SELECT company_id id FROM users WHERE email = 'a@exemplo.com'").get().id;
  dbm.get().prepare('DELETE FROM rewards WHERE company_id = ?').run(cid);
  loyalty.saveReward(cid, { name: 'Um corte grátis', points_cost: '20', active: '1' });
  const page = await (await a.get('/app/qrcode')).text();
  assert.match(page, /Loja &lt;a&gt; &amp; Cia/);
  assert.ok(!page.includes('Loja <a>'));
  assert.match(page, />Junte 20 (selos|pontos) e ganhe<\/p><h2[^>]*>Um corte grátis</);
});

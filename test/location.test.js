'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const apple = require('../src/wallet/apple');
const google = require('../src/wallet/google');

test('aviso perto da loja: lê coordenadas e links do Google Maps', () => {
  assert.deepEqual(loyalty.parseLocation('-23.5505, -46.6333'), { lat: -23.5505, lng: -46.6333 });
  assert.deepEqual(loyalty.parseLocation('-23.55 -46.63'), { lat: -23.55, lng: -46.63 });
  assert.deepEqual(loyalty.parseLocation('https://www.google.com/maps/place/Loja/@-23.561414,-46.6558819,17z/data=!3d-23.561414!4d-46.6558819'), { lat: -23.561414, lng: -46.6558819 });
  assert.deepEqual(loyalty.parseLocation('https://maps.google.com/?q=-22.9,-43.17'), { lat: -22.9, lng: -43.17 });
  assert.equal(loyalty.parseLocation('Rua das Flores, 10'), null);
  assert.equal(loyalty.parseLocation(''), null);
});

test('aviso perto da loja: grava no cartão da Apple e na classe do Google, e pode ser desligado', () => {
  const c = loyalty.createCompany({ companyName: 'Café Perto', ownerName: 'Dona', email: 'perto@exemplo.com', password: 'SenhaForte123' });
  const k = loyalty.createCustomerWithCard(c.companyId, { name: 'Ana', email: 'ana-perto@exemplo.com' });
  const opts = { passTypeId: 'pass.t', teamId: 'T', baseUrl: 'https://x.teste' };

  let ctx = loyalty.getCardContextByToken(k.public_token);
  assert.equal(apple.buildPassJson(ctx, opts).locations, undefined);
  assert.equal(google.buildClass(ctx, { issuerId: '1', baseUrl: 'https://x.teste' }).merchantLocations, undefined);

  assert.throws(() => loyalty.setStoreLocation(c.companyId, { location: 'perto da praça' }), /Localização inválida/);
  assert.throws(() => loyalty.setStoreLocation(c.companyId, { location: '120, 10' }), /Localização inválida/);

  const r = loyalty.setStoreLocation(c.companyId, { location: '-23.5505123, -46.6333', message: '' });
  assert.deepEqual(r, { lat: -23.550512, lng: -46.6333, msg: loyalty.DEFAULT_NEAR_MSG });
  ctx = loyalty.getCardContextByToken(k.public_token);
  assert.deepEqual(apple.buildPassJson(ctx, opts).locations, [{ latitude: -23.550512, longitude: -46.6333, relevantText: loyalty.DEFAULT_NEAR_MSG }]);
  assert.deepEqual(google.buildClass(ctx, { issuerId: '1', baseUrl: 'https://x.teste' }).merchantLocations, [{ latitude: -23.550512, longitude: -46.6333 }]);

  loyalty.setStoreLocation(c.companyId, { location: '-23.5, -46.6', message: 'Seu café te espera ☕' });
  ctx = loyalty.getCardContextByToken(k.public_token);
  assert.equal(apple.buildPassJson(ctx, opts).locations[0].relevantText, 'Seu café te espera ☕');

  assert.equal(loyalty.setStoreLocation(c.companyId, { location: '' }), null);
  ctx = loyalty.getCardContextByToken(k.public_token);
  assert.equal(apple.buildPassJson(ctx, opts).locations, undefined);
  assert.equal(google.buildClass(ctx, { issuerId: '1', baseUrl: 'https://x.teste' }).merchantLocations, undefined);
});

test('aviso perto da loja: a alteração chega ao Google com reviewStatus UNDER_REVIEW', async (t) => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
  const config = require('../src/config');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubpay-google-'));
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  fs.writeFileSync(path.join(dir, 'sa.json'), JSON.stringify({ client_email: 'teste@exemplo.test', private_key: privateKey }));
  const old = { google: { ...config.google }, baseUrl: config.baseUrl, fetch: global.fetch };
  t.after(() => { Object.assign(config.google, old.google); config.baseUrl = old.baseUrl; global.fetch = old.fetch; fs.rmSync(dir, { recursive: true }); });
  Object.assign(config.google, { issuerId: '1', serviceAccountPath: path.join(dir, 'sa.json') });
  config.baseUrl = 'https://x.teste';
  const calls = [];
  global.fetch = async (url, o) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 'x', expires_in: 3600 }));
    calls.push({ url: String(url), method: o.method, body: JSON.parse(o.body) });
    return new Response('{}');
  };
  const c = loyalty.createCompany({ companyName: 'Loja Google', ownerName: 'Dona', email: 'google@perto.test', password: 'SenhaForte123' });
  const token = loyalty.createCustomerWithCard(c.companyId, { name: 'Ana', email: 'ana@perto.test' }).public_token;
  loyalty.setStoreLocation(c.companyId, { location: '-23.5505, -46.6333' });
  assert.equal(await google.updateClass(loyalty.getCardContextByToken(token)), true);
  loyalty.setStoreLocation(c.companyId, { location: '' });
  await google.updateClass(loyalty.getCardContextByToken(token));
  assert.deepEqual(calls.map((x) => [x.method, x.body.reviewStatus, x.body.merchantLocations]), [
    ['PATCH', 'UNDER_REVIEW', [{ latitude: -23.5505, longitude: -46.6333 }]],
    ['PATCH', 'UNDER_REVIEW', []],
  ]);
});

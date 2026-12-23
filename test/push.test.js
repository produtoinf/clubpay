'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const dbm = require('../src/db');
dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const push = require('../src/services/push');
const wallet = require('../src/wallet');
const { createApp } = require('../src/app');
const { loginOwner } = require('./helpers');

const u = (s) => Buffer.from(s, 'base64url');
const c = loyalty.createCompany({ companyName: 'Loja Push', ownerName: 'Dona', email: 'dona@push.test', password: 'SenhaForte123' });
const server = createApp().listen(0);
const ready = new Promise((r) => { if (server.listening) r(); else server.once('listening', r); });
after(() => server.close());

/** Aparelho de mentira: chaves de navegador e leitura do que chegou cifrado. */
function device(path) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  return {
    sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
    read(body) {
      const salt = body.subarray(0, 16), as = body.subarray(21, 86), data = body.subarray(86);
      const ikm = hmac(hmac(auth, ecdh.computeSecret(as)), Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), as, Buffer.from([1])]));
      const prk = hmac(salt, ikm);
      const d = crypto.createDecipheriv('aes-128-gcm', hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12));
      d.setAuthTag(data.subarray(-16));
      const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
      assert.equal(plain.at(-1), 2);
      return JSON.parse(plain.subarray(0, -1));
    },
  };
}

test('push: a cifra bate com o exemplo oficial da RFC 8291', () => {
  const out = push.encrypt('When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { privateKey: u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: u('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('push: só aceita os serviços de push conhecidos', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5p.notify.windows.com/w/?token=x']) assert.equal(push.validEndpoint(ok), true, ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.evil.test/x', 'https://evil.test/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', '', null]) assert.equal(push.validEndpoint(bad), false, String(bad));
});

test('push: a assinatura do servidor é válida e a chave não muda', () => {
  const [, t, k] = push.vapidHeader('https://web.push.apple.com/abc').match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(k, push.publicKey());
  const [h, p, s] = t.split('.');
  assert.equal(JSON.parse(u(p)).aud, 'https://web.push.apple.com');
  const pub = u(k);
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.equal(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, u(s)), true);
});

test('push: cliente ativa, a campanha chega com o texto da loja, e desligar apaga o aparelho', async (t) => {
  await ready;
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = loyalty.createCustomerWithCard(c.companyId, { name: 'Ana', email: 'ana@push.test' }).public_token;
  const other = loyalty.createCustomerWithCard(c.companyId, { name: 'Bia', email: 'bia@push.test', marketing_consent: '1' }).public_token;
  const page = await fetch(`${base}/cartao/${token}`);
  const cookie = page.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  const h = await page.text();
  assert.ok(h.includes(`data-push-key="${push.publicKey()}"`) && h.includes('app.webmanifest'));
  const csrf = h.match(/name="_csrf" value="([^"]+)"/)[1];
  const post = (path, body, ck = cookie) => fetch(base + path, { method: 'POST', redirect: 'manual', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });

  const d = device('ana');
  assert.equal((await post(`/cartao/${token}/push`, { ...d.sub })).status, 403, 'sem CSRF');
  assert.equal((await post(`/cartao/${token}/push`, { _csrf: csrf, ...d.sub, endpoint: 'https://localhost/x' })).status, 400);
  assert.equal((await post(`/cartao/${token}/push`, { _csrf: csrf, ...d.sub, p256dh: 'abc' })).status, 400);
  assert.equal((await post('/cartao/nao-existe/push', { _csrf: csrf, ...d.sub })).status, 404);
  assert.equal((await post(`/cartao/${token}/push`, { _csrf: csrf, ...d.sub })).status, 200);
  assert.equal((await post(`/cartao/${token}/push`, { _csrf: csrf, ...d.sub })).status, 200, 'repetir não duplica');
  assert.equal(push.countCards(c.companyId), 1);

  const got = []; let status = 201;
  const real = global.fetch, g = wallet.google, old = { isConfigured: g.isConfigured, updateObject: g.updateObject, addMessage: g.addMessage };
  t.after(() => { global.fetch = real; Object.assign(g, old); });
  global.fetch = async (url, o) => {
    if (!String(url).startsWith('https://fcm.')) return real(url, o);
    got.push(d.read(o.body)); return new Response(null, { status });
  };
  const google = [];
  Object.assign(g, { isConfigured: () => true, updateObject: async () => true, addMessage: async (ctx, _t, _m, o) => { google.push([ctx.card.customer_name, o.notify]); return true; } });

  const owner = await loginOwner(base, 'dona@push.test');
  const r = await owner.post('/app/campanhas', { title: 'Terça do corte', message: 'Hoje o corte sai pela metade do preço!', audience: 'all' });
  assert.equal(r.status, 302);
  assert.equal(got.length, 1);
  assert.equal(got[0].title, 'Terça do corte · Loja Push');
  assert.equal(got[0].body, 'Hoje o corte sai pela metade do preço!');
  assert.ok(got[0].url.endsWith(`/cartao/${token}#novidades`));
  assert.deepEqual(google.sort(), [['Ana', false], ['Bia', true]], 'quem recebeu a da loja não recebe outra do Google');
  assert.match(await (await owner.get('/app/campanhas')).text(), /1 com o seu texto na tela/);

  status = 410; // aparelho não existe mais
  const card = loyalty.getCardContextByToken(token).card;
  assert.equal(await push.sendToCard(card.id, { title: 'x' }), 0);
  assert.equal(push.countCards(c.companyId), 0);

  assert.equal((await post(`/cartao/${token}/push`, { _csrf: csrf, ...d.sub })).status, 200);
  assert.equal((await post(`/cartao/${token}/avisos`, { _csrf: csrf, on: '0' })).status, 303);
  assert.equal(dbm.get().prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0);
  assert.ok(other);
});

test('push: o arquivo que recebe a mensagem e a instalação do cartão são servidos', async () => {
  await ready;
  const base = `http://127.0.0.1:${server.address().port}`;
  const sw = await fetch(`${base}/sw.js`);
  assert.match(sw.headers.get('content-type'), /javascript/);
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
  const token = loyalty.createCustomerWithCard(c.companyId, { name: 'Caio', email: 'caio@push.test' }).public_token;
  const m = await (await fetch(`${base}/cartao/${token}/app.webmanifest`)).json();
  assert.equal(m.start_url, `/cartao/${token}`);
  assert.equal(m.display, 'standalone');
});

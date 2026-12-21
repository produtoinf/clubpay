'use strict';
/**
 * Testa a geração de .pkpass, o web service PassKit e o JWT da Google Wallet com
 * certificados e chaves de TESTE gerados localmente. Isso valida formato e assinatura,
 * mas não substitui o teste em aparelho real com credenciais emitidas pela Apple e pelo Google.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTestP12, readStoredZip } = require('./helpers');

const creds = makeTestP12();
const config = require('../src/config');
config.baseUrl = 'https://clubpay.teste';
Object.assign(config.apple, { passTypeId: 'pass.test.clubpay', teamId: 'ABCDE12345', certP12Path: creds.p12Path, certPassword: creds.password, wwdrCertPath: creds.wwdrPath });

const dbm = require('../src/db');
dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const apple = require('../src/wallet/apple');
const google = require('../src/wallet/google');
const { createApp } = require('../src/app');

let server, base, card, ctx;

before(async () => {
  const c = loyalty.createCompany({ companyName: 'Café Teste', ownerName: 'Dona', email: 'dona@exemplo.com', password: 'SenhaForte123' });
  loyalty.saveReward(c.companyId, { name: 'Café', points_cost: '100', active: '1' });
  card = loyalty.createCustomerWithCard(c.companyId, { name: 'Marina', email: 'm@exemplo.com' });
  ctx = loyalty.getCardContextByToken(card.public_token);
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(creds.dir, { recursive: true, force: true }); });

test('Apple: configuração detectada', () => {
  assert.deepEqual(apple.missingSettings(), []);
});

test('Apple: .pkpass contém manifest com SHA-1 corretos e assinatura PKCS#7 válida', () => {
  const files = readStoredZip(apple.buildPkpass(ctx));
  for (const f of ['pass.json', 'icon.png', 'manifest.json', 'signature']) assert.ok(files[f], `faltando ${f}`);
  const manifest = JSON.parse(files['manifest.json']);
  for (const [name, hash] of Object.entries(manifest)) {
    assert.equal(crypto.createHash('sha1').update(files[name]).digest('hex'), hash, name);
  }
  const pass = JSON.parse(files['pass.json']);
  assert.equal(pass.serialNumber, card.serial);
  assert.equal(pass.storeCard.headerFields[0].value, 0);
  assert.equal(pass.webServiceURL, 'https://clubpay.teste/wallet/apple');
  assert.equal(pass.barcodes[0].message, `CP:${card.serial}`);

  // Verificação criptográfica com OpenSSL, se disponível no sistema
  try { execFileSync('openssl', ['version']); } catch { return; }
  const dir = fs.mkdtempSync(path.join(creds.dir, 'v-'));
  fs.writeFileSync(path.join(dir, 'manifest.json'), files['manifest.json']);
  fs.writeFileSync(path.join(dir, 'signature'), files.signature);
  fs.writeFileSync(path.join(dir, 'ca.pem'), creds.leafCertPem);
  execFileSync('openssl', ['smime', '-verify', '-binary', '-inform', 'DER', '-in', path.join(dir, 'signature'),
    '-content', path.join(dir, 'manifest.json'), '-noverify', '-out', '/dev/null'], { stdio: 'pipe' });
});

test('Apple: web service exige token e serve passe atualizado', async () => {
  const url = `${base}/wallet/apple/v1/passes/pass.test.clubpay/${card.serial}`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { authorization: 'ApplePass errado-errado-errado' } })).status, 401);
  const ok = await fetch(url, { headers: { authorization: `ApplePass ${card.auth_token}` } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'application/vnd.apple.pkpass');

  const reg = `${base}/wallet/apple/v1/devices/dev123/registrations/pass.test.clubpay/${card.serial}`;
  const r1 = await fetch(reg, { method: 'POST', headers: { authorization: `ApplePass ${card.auth_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ pushToken: 'tok' }) });
  assert.equal(r1.status, 201);
  const list = await fetch(`${base}/wallet/apple/v1/devices/dev123/registrations/pass.test.clubpay?passesUpdatedSince=0`);
  assert.equal(list.status, 200);
  const body = await list.json();
  assert.deepEqual(body.serialNumbers, [card.serial]);
  const none = await fetch(`${base}/wallet/apple/v1/devices/dev123/registrations/pass.test.clubpay?passesUpdatedSince=${body.lastUpdated}`);
  assert.equal(none.status, 204);
  const del = await fetch(reg, { method: 'DELETE', headers: { authorization: `ApplePass ${card.auth_token}` } });
  assert.equal(del.status, 200);
});

test('Google: JWT "save to wallet" assinado com RS256 e com o objeto do cartão', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'wallet@projeto.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  const url = google.saveUrl(ctx, { serviceAccount: sa, issuerId: '3388000000000000000', baseUrl: 'https://clubpay.teste' });
  const jwt = url.replace('https://pay.google.com/gp/v/save/', '');
  const [h, p, s] = jwt.split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, 'base64url')));
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(payload.typ, 'savetowallet');
  assert.equal(payload.aud, 'google');
  assert.deepEqual(payload.origins, ['https://clubpay.teste']);
  const obj = payload.payload.loyaltyObjects[0];
  assert.equal(obj.id, `3388000000000000000.clubpay_card_${card.serial}`);
  assert.equal(obj.loyaltyPoints.balance.int, 0);
  assert.equal(payload.payload.loyaltyClasses[0].id, obj.classId);
  // A URL da logo muda quando o programa muda, para o Google buscar a imagem nova.
  assert.match(payload.payload.loyaltyClasses[0].programLogo.sourceUri.uri, /^https:\/\/clubpay\.teste\/marca\/[^/]+\/logo\.png\?v=\d+$/);
});

test('Páginas públicas e segurança básica', async () => {
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<h1 id="hero-title">Seus clientes, sempre de volta\.<\/h1>/);
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(base + '/app', { redirect: 'manual' })).status, 302);
  const noCsrf = await fetch(base + '/entrar', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=a&password=b' });
  assert.equal(noCsrf.status, 403);
  assert.equal((await fetch(`${base}/cartao/${card.public_token}`)).status, 200);
  assert.equal((await fetch(`${base}/cartao/token-invalido-de-teste-123`)).status, 404);
});

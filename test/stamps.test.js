'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const apple = require('../src/wallet/apple');
const google = require('../src/wallet/google');

function stampCompany(email) {
  const c = loyalty.createCompany({ companyName: 'Café Selo', ownerName: 'Dona', email, password: 'SenhaForte123' });
  const p = loyalty.getProgram(c.companyId);
  loyalty.updateProgram(c.companyId, { ...p, loyalty_mode: 'stamps', stamps_per_purchase: '1', min_purchase: '5,00', max_purchases_per_day: '5' });
  loyalty.saveReward(c.companyId, { name: 'Café grátis', points_cost: '10', active: '1' });
  return c;
}

test('modo selos: cada compra vale um selo, independentemente do valor', () => {
  const c = stampCompany('selo1@exemplo.com');
  const k = loyalty.createCustomerWithCard(c.companyId, { name: 'Charles', email: 'ch@exemplo.com' });
  assert.equal(loyalty.earnPoints(c.companyId, k.cardId, '8,00', { userId: c.userId }).points, 1);
  assert.equal(loyalty.earnPoints(c.companyId, k.cardId, '250,00', { userId: c.userId }).points, 1);
  assert.throws(() => loyalty.earnPoints(c.companyId, k.cardId, '4,99', { userId: c.userId }), /Compra mínima para ganhar selo/);
  assert.equal(loyalty.getCard(c.companyId, k.cardId).points_balance, 2);
  assert.throws(() => loyalty.redeemDirect(c.companyId, k.cardId, loyalty.listRewards(c.companyId)[0].id, { userId: c.userId }), /Saldo insuficiente \(2 selos\)/);
});

test('troca entre pontos e selos é bloqueada com saldo em aberto', () => {
  const c = stampCompany('selo2@exemplo.com');
  const k = loyalty.createCustomerWithCard(c.companyId, { name: 'Ana', email: 'ana@exemplo.com' });
  loyalty.earnPoints(c.companyId, k.cardId, '10', { userId: c.userId });
  const p = loyalty.getProgram(c.companyId);
  assert.throws(() => loyalty.updateProgram(c.companyId, { ...p, loyalty_mode: 'points' }), /saldos em aberto/);
  loyalty.adjustPoints(c.companyId, k.cardId, '-1', 'Zerar para troca', { userId: c.userId });
  loyalty.updateProgram(c.companyId, { ...p, loyalty_mode: 'points' });
  assert.equal(loyalty.getProgram(c.companyId).loyalty_mode, 'points');
});

test('carteiras mostram selos e a cartela', () => {
  const c = stampCompany('selo3@exemplo.com');
  const k = loyalty.createCustomerWithCard(c.companyId, { name: 'Bia', email: 'bia@exemplo.com' });
  for (let i = 0; i < 4; i++) loyalty.earnPoints(c.companyId, k.cardId, '10', { userId: c.userId });
  const ctx = loyalty.getCardContextByToken(k.public_token);
  const pass = apple.buildPassJson(ctx, { passTypeId: 'pass.t', teamId: 'T', baseUrl: 'https://x.teste' });
  assert.equal(pass.storeCard.headerFields[0].label, 'SELOS');
  assert.equal(pass.storeCard.auxiliaryFields[0].value, '●●●●○○○○○○');
  const obj = google.buildObject(ctx, { issuerId: '1', baseUrl: 'https://x.teste' });
  assert.equal(obj.loyaltyPoints.label, 'Selos');
  assert.match(obj.textModulesData.map((t) => t.body).join(' '), /faltam 6 selos/);
});

test('migração adiciona as colunas novas a um banco antigo', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-mig-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE programs (company_id INTEGER PRIMARY KEY, name TEXT NOT NULL, points_per_real REAL NOT NULL DEFAULT 1);
    INSERT INTO programs (company_id, name) VALUES (1, 'Antigo');`);
  old.close();
  const db = dbm.open(file);
  const row = db.prepare('SELECT loyalty_mode, stamps_per_purchase FROM programs WHERE company_id = 1').get();
  assert.deepEqual({ ...row }, { loyalty_mode: 'points', stamps_per_purchase: 1 });
  db.close();
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('página do cliente: com meta acima de 20 selos, o primeiro selo já acende uma casa', () => {
  const views = require('../src/views/customer');
  const c = loyalty.createCompany({ companyName: 'Clube Grande', ownerName: 'Dono', email: 'selo-meta@exemplo.com', password: 'SenhaForte123' });
  const p = loyalty.getProgram(c.companyId);
  loyalty.updateProgram(c.companyId, { ...p, loyalty_mode: 'stamps', stamps_per_purchase: '1', min_purchase: '5,00', max_purchases_per_day: '5' });
  loyalty.saveReward(c.companyId, { name: 'Clube', points_cost: '344', active: '1' });
  const k = loyalty.createCustomerWithCard(c.companyId, { name: 'Branco', email: 'branco@exemplo.com' });
  const acesas = () => {
    const ctx = loyalty.getCardContextByToken(k.public_token);
    const out = String(views.card({ locals: {} }, { ctx, qrSvg: '', logoUrl: null, wallets: { apple: { configured: false }, google: { configured: false } }, googleUrl: null }));
    const m = out.match(/<div class="cx-marks[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    return (m[1].match(/<span class="on">/g) || []).length;
  };
  assert.equal(acesas(), 0);
  loyalty.earnPoints(c.companyId, k.cardId, '10', { userId: c.userId });
  assert.equal(acesas(), 1);
});

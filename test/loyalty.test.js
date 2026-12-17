'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');

let A, B, cardA, rewardA;

before(() => {
  A = loyalty.createCompany({ companyName: 'Loja A', ownerName: 'Dona A', email: 'a@exemplo.com', password: 'SenhaForte123' });
  B = loyalty.createCompany({ companyName: 'Loja B', ownerName: 'Dono B', email: 'b@exemplo.com', password: 'SenhaForte123' });
  const p = loyalty.getProgram(A.companyId);
  loyalty.updateProgram(A.companyId, { ...p, points_per_real: '2', welcome_points: '10', min_purchase: '', max_points_per_purchase: '1000', max_purchases_per_day: '3' });
  rewardA = loyalty.saveReward(A.companyId, { name: 'Café', points_cost: '100', active: '1', stock: '1' });
  cardA = loyalty.createCustomerWithCard(A.companyId, { name: 'Cliente A', email: 'cli@exemplo.com' });
});

test('emite cartão com bônus de boas-vindas', () => {
  const card = loyalty.getCard(A.companyId, cardA.cardId);
  assert.equal(card.points_balance, 10);
  assert.ok(card.public_token.length >= 40);
  assert.ok(card.auth_token.length >= 16);
});

test('isolamento entre empresas: B não acessa cartão de A', () => {
  assert.throws(() => loyalty.getCard(B.companyId, cardA.cardId), /não encontrado/);
  assert.throws(() => loyalty.earnPoints(B.companyId, cardA.cardId, '10', { userId: 1 }), /não encontrado/);
  assert.equal(loyalty.getCardBySerial(B.companyId, cardA.serial), undefined);
  assert.equal(loyalty.searchCustomers(B.companyId, 'Cliente').length, 0);
  assert.throws(() => loyalty.saveReward(B.companyId, { name: 'Brinde', points_cost: '1' }, rewardA), /não encontrada/);
});

test('acumula pontos conforme regra e ignora envio duplicado (idempotência)', () => {
  const r1 = loyalty.earnPoints(A.companyId, cardA.cardId, '50,00', { userId: A.userId, idemKey: 'k1' });
  assert.equal(r1.points, 100);
  const r2 = loyalty.earnPoints(A.companyId, cardA.cardId, '50,00', { userId: A.userId, idemKey: 'k1' });
  assert.equal(r2.duplicate, true);
  assert.equal(loyalty.getCard(A.companyId, cardA.cardId).points_balance, 110);
});

test('bloqueia compra acima do teto de pontos', () => {
  assert.throws(() => loyalty.earnPoints(A.companyId, cardA.cardId, '600', { userId: A.userId }), /Limite de 1\.000 pontos/);
});

test('código de resgate é de uso único', () => {
  const { code } = loyalty.requestRedemption(cardA.public_token, rewardA);
  loyalty.confirmRedemption(A.companyId, code, { userId: A.userId });
  assert.throws(() => loyalty.confirmRedemption(A.companyId, code, { userId: A.userId }), /já utilizado/);
  assert.equal(loyalty.getCard(A.companyId, cardA.cardId).points_balance, 10);
  // outra empresa não enxerga o código
  assert.throws(() => loyalty.lookupRedemption(B.companyId, code), /não encontrado/);
});

test('estoque esgotado impede novo resgate', () => {
  loyalty.earnPoints(A.companyId, cardA.cardId, '60', { userId: A.userId });
  assert.throws(() => loyalty.requestRedemption(cardA.public_token, rewardA), /esgotada/);
});

test('saldo nunca fica negativo', () => {
  assert.throws(() => loyalty.adjustPoints(A.companyId, cardA.cardId, '-999999', 'teste de débito', { userId: A.userId }), /Saldo insuficiente/);
});

test('limite diário de compras por cartão', () => {
  // já houve 2 compras; a terceira passa e a quarta é bloqueada (limite 3)
  loyalty.earnPoints(A.companyId, cardA.cardId, '1', { userId: A.userId });
  assert.throws(() => loyalty.earnPoints(A.companyId, cardA.cardId, '1', { userId: A.userId }), /Limite de 3 compras/);
});

test('cartão suspenso bloqueia operações; cancelado não reativa', () => {
  const c = loyalty.createCustomerWithCard(A.companyId, { name: 'Outro', phone: '11999990000' });
  loyalty.setCardStatus(A.companyId, c.cardId, 'suspended');
  assert.throws(() => loyalty.earnPoints(A.companyId, c.cardId, '10', { userId: A.userId }), /suspenso/);
  loyalty.setCardStatus(A.companyId, c.cardId, 'canceled');
  assert.throws(() => loyalty.setCardStatus(A.companyId, c.cardId, 'active'), /não podem ser reativados/);
  const n = loyalty.issueCard(A.companyId, c.customerId, A.userId);
  assert.equal(loyalty.getCard(A.companyId, n.cardId).status, 'active');
});

test('CSV neutraliza fórmulas', () => {
  const csv = loyalty.toCsv([{ nome: '=HYPERLINK("x")', v: 1 }]);
  assert.match(csv, /'=HYPERLINK/);
});

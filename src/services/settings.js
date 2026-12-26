'use strict';
/** Opções da plataforma que a equipe liga e desliga na área adm (valem para todas as empresas). */
const dbm = require('../db');
const { DomainError } = require('./loyalty');

const DEFAULT_DAYS = 3;

/** Aviso "Apple Wallet disponível X dias após o pagamento" na tela Carteiras digitais das lojas. */
function appleNotice() {
  const row = dbm.get().prepare("SELECT value FROM app_settings WHERE name = 'apple_notice'").get();
  const v = row ? JSON.parse(row.value) : {};
  return { on: v.on === true, days: v.days || DEFAULT_DAYS };
}

function setAppleNotice({ on, days }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 60) throw new DomainError('Informe de 1 a 60 dias.');
  const value = { on: Boolean(on), days: n };
  dbm.get().prepare("INSERT INTO app_settings (name, value) VALUES ('apple_notice', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(JSON.stringify(value));
  return value;
}

const appleNoticeText = (days) => `Apple Wallet disponível ${days} ${days === 1 ? 'dia' : 'dias'} após o pagamento`;

module.exports = { appleNotice, setAppleNotice, appleNoticeText };

'use strict';
/** Opções da plataforma que a equipe liga e desliga na área adm (valem para todas as empresas). */
const dbm = require('../db');
const { DomainError } = require('./loyalty');

const DEFAULT_DAYS = 3;

function read(name) {
  const row = dbm.get().prepare('SELECT value FROM app_settings WHERE name = ?').get(name);
  return row ? JSON.parse(row.value) : {};
}
function write(name, value) {
  dbm.get().prepare('INSERT INTO app_settings (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value').run(name, JSON.stringify(value));
  return value;
}

/** Aviso "Apple Wallet disponível X dias após o pagamento" na tela Carteiras digitais das lojas. */
function appleNotice() {
  const v = read('apple_notice');
  return { on: v.on === true, days: v.days || DEFAULT_DAYS };
}

function setAppleNotice({ on, days }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > 60) throw new DomainError('Informe de 1 a 60 dias.');
  const value = { on: Boolean(on), days: n };
  return write('apple_notice', value);
}

/** Assistente de IA: ligado por padrão (só funciona com o token no servidor), com teto de perguntas por dia. */
function assistant() {
  const v = read('assistant');
  return { on: v.on !== false, daily: v.daily || 300 };
}
function setAssistant({ on, daily }) {
  const n = Number(daily);
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new DomainError('Informe de 1 a 10.000 perguntas por dia.');
  return write('assistant', { on: Boolean(on), daily: n });
}

/** E-mail público de contato, mostrado nos termos e na política de privacidade. Vazio até a equipe informar. */
const contact = () => read('contact').email || '';
function setContact(email) {
  const v = String(email || '').trim().toLowerCase();
  if (v && (v.length > 254 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(v))) throw new DomainError('Informe um e-mail válido.');
  return write('contact', { email: v }).email;
}

/** WhatsApp de atendimento, mostrado só dentro do painel das lojas (tela Suporte). Vazio = botão escondido. */
function supportWhatsapp() {
  const v = read('support_whatsapp');
  return { number: v.number || '', hours: v.hours || '' };
}
function setSupportWhatsapp({ number, hours }) {
  return write('support_whatsapp', { number: require('./whatsapp').clean(number), hours: String(hours || '').replace(/\s+/g, ' ').trim().slice(0, 80) });
}

const appleNoticeText = (days) => `Apple Wallet disponível ${days} ${days === 1 ? 'dia' : 'dias'} após o pagamento`;

module.exports = { read, write, appleNotice, setAppleNotice, appleNoticeText, assistant, setAssistant, contact, setContact, supportWhatsapp, setSupportWhatsapp };

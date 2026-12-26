'use strict';
/** WhatsApp do assinante, para a equipe ClubPay fazer o acompanhamento. Guardado só com números e com o código do país. */
const dbm = require('../db');
const { DomainError } = require('./loyalty');

/** Vazio vira ''. Sem "+", é do Brasil: DDD + número. */
function clean(v) {
  const raw = String(v || '').trim().slice(0, 40);
  if (!raw) return '';
  let d = raw.replace(/\D/g, '');
  const abroad = raw.startsWith('+') && !d.startsWith('55');
  if (!abroad) {
    d = d.replace(/^0+/, '');
    if (d.length <= 11) d = `55${d}`;
  }
  if (abroad ? !/^[1-9]\d{7,14}$/.test(d) : !/^55[1-9]{2}(9\d{8}|[2-9]\d{7})$/.test(d)) throw new DomainError('Informe um WhatsApp válido, com DDD.');
  return d;
}
function format(d) {
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d || '');
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : d ? `+${d}` : '';
}
/** Um WhatsApp por conta. Quem já tinha número repetido antes desta regra continua podendo salvar o mesmo. */
function assertFree(number, companyId = 0) {
  if (!number) return;
  const rows = dbm.get().prepare('SELECT id FROM companies WHERE whatsapp = ?').all(number);
  if (rows.length && !rows.some((r) => r.id === companyId)) throw new DomainError('Este WhatsApp já está em uso em outra conta.');
}
const link = (d) => `https://wa.me/${d}`;

module.exports = { clean, format, link, assertFree };

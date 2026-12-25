'use strict';
const i18n = require('../i18n');
/** Template literal com escape automático. Use raw() para HTML confiável já montado. */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function render(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

function html(parts, ...values) {
  const strings = i18n.localize(parts); // só os textos fixos do modelo; os valores não passam pelo dicionário
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Raw(out);
}

const fmtInt = (n) => Number(n || 0).toLocaleString(i18n.info().html);
const fmtMoney = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Datas são gravadas em UTC (SQLite datetime('now')); exibidas no fuso de São Paulo. */
const fmtDate = (s) => {
  if (!s) return '—';
  const d = new Date(String(s).replace(' ', 'T') + (String(s).endsWith('Z') ? '' : 'Z'));
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
};

module.exports = { html, raw, esc, Raw, fmtInt, fmtMoney, fmtDate };

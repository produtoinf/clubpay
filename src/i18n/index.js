'use strict';
/**
 * Idiomas do site e das páginas do cliente: português (padrão), inglês e espanhol. O painel (/app) e a área /adm ficam em português.
 *
 * Como funciona: o idioma do pedido fica no AsyncLocalStorage. O `html` (views/html.js) troca só os textos FIXOS dos modelos;
 * os valores (nome da loja, prêmio, nome do cliente) nunca passam pelo dicionário. Textos montados em código usam t('...').
 */
const { AsyncLocalStorage } = require('node:async_hooks');
const STRINGS = require('./strings');

const LANGS = [
  { id: 'pt', html: 'pt-BR', name: 'Português', short: 'PT', flag: 'br' },
  { id: 'en', html: 'en', name: 'English', short: 'EN', flag: 'us' },
  { id: 'es', html: 'es', name: 'Español', short: 'ES', flag: 'es' },
];
const byId = Object.fromEntries(LANGS.map((l) => [l.id, l]));
const COOKIE = 'clubpay_lang';
const DICT = { en: new Map(), es: new Map() };
for (const [pt, en, es] of STRINGS) { DICT.en.set(pt, en); DICT.es.set(pt, es); }

const als = new AsyncLocalStorage();
const store = () => als.getStore() || null;
const lang = () => store()?.lang || 'pt';
const info = () => byId[lang()];
const run = (id, fn) => als.run({ lang: byId[id] ? id : 'pt', url: null }, fn);

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const find = (s) => DICT[lang()]?.get(norm(s));
const fill = (s, params) => (params ? s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : s);
/** Texto em português -> idioma atual. Sem tradução, devolve o próprio texto. {chaves} viram os parâmetros. */
const t = (s, params) => (s ? fill(lang() === 'pt' ? s : find(s) ?? s, params) : s);

const ATTRS = new Set(['aria-label', 'title', 'alt', 'placeholder', 'content']);
const escAttr = (s) => s.replace(/"/g, '&quot;');
const swap = (s, attr) => {
  const hit = /\p{L}/u.test(s) ? find(s) : undefined;
  if (hit === undefined) return s;
  return s.match(/^\s*/)[0] + (attr ? escAttr(hit) : hit) + s.match(/\s*$/)[0];
};

/** Traduz os pedaços fixos de um modelo, acompanhando se estamos em texto, dentro de uma tag ou de um atributo. */
function translateParts(parts) {
  let inTag = false, quote = '', attr = '';
  return parts.map((part) => {
    let out = '', buf = '';
    const flush = () => { if (!inTag) out += swap(buf, false); else if (quote && ATTRS.has(attr)) out += swap(buf, true); else out += buf; buf = ''; };
    for (let i = 0; i < part.length; i++) {
      const c = part[i];
      if (!inTag) {
        if (c === '<') { flush(); inTag = true; }
        buf += c;
      } else if (quote) {
        if (c === quote) { flush(); quote = ''; }
        buf += c;
      } else if (c === '"' || c === "'") {
        attr = (/([\w-]+)=$/.exec(buf) || [])[1] || '';
        buf += c; flush(); quote = c;
      } else {
        buf += c;
        if (c === '>') { flush(); inTag = false; }
      }
    }
    flush();
    return out;
  });
}
const cache = { en: new WeakMap(), es: new WeakMap() };
/** Pedaços fixos do modelo no idioma atual (cada modelo é traduzido uma vez só). */
function localize(strings) {
  const c = cache[lang()];
  if (!c) return strings;
  let r = c.get(strings);
  if (!r) { r = translateParts(strings); c.set(strings, r); }
  return r;
}

/** Página para onde o seletor aponta. Telas que respondem a um envio de formulário não abrem por link. */
function pageUrl(req) {
  const path = req.path.replace(/^\/+/, '/').replace(/\\/g, '');
  const query = new URLSearchParams(req.originalUrl.split('?')[1] || '');
  query.delete('lang');
  return { path: path.replace(/^(\/cartao\/[^/]+)\/(resgatar|avisos)$/, '$1'), query };
}

function middleware(req, res, next) {
  if (/^\/(app|adm)(\/|$)/.test(req.path)) return next();
  const { path, query } = pageUrl(req);
  const asked = req.query.lang;
  if (req.method === 'GET' && asked !== undefined) {
    if (byId[asked]) {
      const secure = require('../config').isProd ? '; Secure' : '';
      res.append('Set-Cookie', `${COOKIE}=${asked}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
    }
    const q = query.toString();
    return res.redirect(302, path + (q ? `?${q}` : ''));
  }
  const saved = require('../security').parseCookies(req.headers.cookie)[COOKIE];
  res.vary('Cookie');
  const url = (id) => { const q = new URLSearchParams(query); q.set('lang', id); return `${path}?${q}`; };
  return als.run({ lang: byId[saved] ? saved : 'pt', url }, next);
}

module.exports = { LANGS, COOKIE, DICT, lang, info, store, run, t, localize, translateParts, middleware };

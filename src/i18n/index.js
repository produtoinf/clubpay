'use strict';
/**
 * Idiomas do site público (português, inglês e espanhol).
 * As páginas são escritas em português; `page()` troca os textos do HTML pronto usando src/i18n/textos.js.
 * Só mexe em texto visível e em alguns atributos (nunca em `value`, que guarda o que a pessoa digitou).
 */
const sec = require('../security');
const { esc } = require('../views/html');
const { TEXTOS, SCRIPT_SITE, SCRIPT_BUILDER } = require('./textos');

const LANGS = {
  pt: { html: 'pt-BR', name: 'Português', label: 'Idioma' },
  en: { html: 'en', name: 'English', label: 'Language' },
  es: { html: 'es', name: 'Español', label: 'Idioma' },
};
const COOKIE = 'clubpay_lang';
const COLUMN = { en: 1, es: 2 };
const isLang = (v) => typeof v === 'string' && Object.hasOwn(LANGS, v);

const DICT = {};
for (const [lang, col] of Object.entries(COLUMN)) {
  DICT[lang] = new Map([...SCRIPT_BUILDER, ...SCRIPT_SITE, ...TEXTOS].map((t) => [t[0], t[col]]));
}
const scriptTexts = (list, lang) => list.map((t) => [t[0], t[COLUMN[lang]]]);

const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const PATTERNS = [
  [/^Faltam ([\d.]+) para$/, (t, n) => t('Faltam {n} para').replace('{n}', n)],
  [/^(\d+) de (\d+)$/, (t, n, total) => t('{n} de {total}').replace('{n}', n).replace('{total}', total)],
  [/^Novo selo! Agora você tem (\d+) de (\d+)\.$/, (t, n, total) => t('Novo selo! Agora você tem {n} de {total}.').replace('{n}', n).replace('{total}', total)],
  [/^Cartão (.+): (\d+) de (\d+) (.+)\. Faltam (\d+) para (.+)\.$/, (t, name, n, total, unit, left, reward, lang) => {
    const u = lowerFirst(t(upperFirst(unit))), r = lowerFirst(t(upperFirst(reward)));
    return lang === 'en' ? `${name} card: ${n} of ${total} ${u}. ${left} more for ${r}.` : `Tarjeta ${name}: ${n} de ${total} ${u}. Faltan ${left} para ${r}.`;
  }],
];

/** Traduz um texto solto. Sem tradução, avisa em `onMiss` e devolve o original. */
function translate(text, lang, onMiss) {
  const dict = DICT[lang];
  if (!dict) return text;
  const found = dict.get(text);
  if (found !== undefined) return found;
  if (text.endsWith(' · ClubPay')) return `${translate(text.slice(0, -10), lang, onMiss)} · ClubPay`;
  const t = (k) => translate(k, lang, onMiss);
  for (const [re, fn] of PATTERNS) {
    const m = re.exec(text);
    if (m) return fn(t, ...m.slice(1), lang);
  }
  if (onMiss) onMiss(text);
  return text;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (s) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]);

/** Traduz os textos e atributos de um HTML pronto. */
function translateHtml(html, lang, onMiss) {
  const one = (s) => {
    const core = decode(s).replace(/\s+/g, ' ').trim();
    if (!/\p{L}{2}|\d\.\d/u.test(core)) return s;
    const out = translate(core, lang, onMiss);
    return out === core ? s : s.match(/^\s*/)[0] + esc(out) + s.match(/\s*$/)[0];
  };
  const attrs = (tag) => tag
    .replace(/( (?:aria-label|title|alt|placeholder)=")([^"]*)"/g, (_, a, v) => `${a}${one(v)}"`)
    .replace(/^(<meta (?:name="description"|property="og:(?:title|description)") content=")([^"]*)"/, (_, a, v) => `${a}${one(v)}"`)
    .replace(/( data-types=")([^"]*)"/, (_, a, v) => {
      const types = JSON.parse(decode(v)).map((t) => ({ ...t, label: translate(t.label, lang, onMiss), reward: translate(t.reward, lang, onMiss), name: translate(t.name, lang, onMiss) }));
      return `${a}${esc(JSON.stringify(types))}"`;
    });
  return html.replace(/<!--[\s\S]*?-->|(<(?:script|style)\b[\s\S]*?<\/(?:script|style)>)|(<(?:"[^"]*"|[^">])*>)|([^<]+)/g,
    (all, code, tag, text) => (text ? one(text) : tag ? attrs(tag) : all));
}

/** Endereço da mesma página em outro idioma. Só a parte "?…", para nunca apontar para outro site. */
function langHref(req, lang) {
  const q = new URLSearchParams(String(req.originalUrl || '').split('?')[1] || '');
  q.set('lang', lang);
  return `?${q}`;
}

const GLOBE = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

function selector(req, lang) {
  const cur = LANGS[lang];
  const items = Object.entries(LANGS).map(([id, l]) => `<li><a href="${esc(langHref(req, id))}" lang="${l.html}" hreflang="${l.html}"${id === lang ? ' aria-current="true"' : ''}><b>${id.toUpperCase()}</b>${l.name}</a></li>`).join('');
  return `<details class="lang" data-lang><summary aria-label="${cur.label}: ${cur.name}" title="${cur.label}">${GLOBE}<span>${lang.toUpperCase()}</span></summary><ul>${items}</ul></details>`;
}

const SLOT = '<!--idiomas-->';

/** Página do site no idioma de quem está vendo, já com o seletor de idiomas no cabeçalho. */
function page(req, res, view) {
  const lang = req.lang || 'pt';
  let out = String(view).replace('<!--assistente-->', () => String(require('../views/assistant').widget()));
  if (lang !== 'pt') {
    const texts = Object.fromEntries([...scriptTexts(SCRIPT_SITE, lang), ...(out.includes('data-builder') ? scriptTexts(SCRIPT_BUILDER, lang) : [])]);
    out = translateHtml(out, lang).replace('<html lang="pt-BR">', () => `<html lang="${LANGS[lang].html}" data-tx="${esc(JSON.stringify(texts))}">`);
  }
  res.setHeader('Content-Language', LANGS[lang].html);
  res.append('Vary', 'Cookie');
  return out.replace(SLOT, () => selector(req, lang));
}

/** Define req.lang: ?lang= (e guarda a escolha por um ano), depois o cookie; sem nenhum dos dois, português. */
function middleware(req, res, next) {
  const saved = sec.parseCookies(req.headers.cookie)[COOKIE];
  req.lang = isLang(saved) ? saved : 'pt';
  if (isLang(req.query.lang)) {
    req.lang = req.query.lang;
    if (req.lang !== saved) res.append('Set-Cookie', `${COOKIE}=${req.lang}; ${sec.cookieAttrs(365 * 86400)}`);
  }
  res.locals.lang = req.lang;
  next();
}

module.exports = { LANGS, middleware, page, translate, translateHtml };

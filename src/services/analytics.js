'use strict';
/**
 * Visitas ao site, sem cookies e sem dados pessoais.
 * - Conta visualizações por dia e página (só páginas públicas do site, resposta 200 em HTML, sem robôs).
 * - Visitante único do dia = hash(sal do dia + IP + navegador). O sal é sorteado por dia e apagado depois de 2 dias,
 *   então não dá para descobrir o IP nem ligar a mesma pessoa entre dias.
 * - Guarda de onde veio (Google, Instagram, WhatsApp...), o tipo de aparelho e a página de entrada.
 */
const crypto = require('node:crypto');
const config = require('../config');
const dbm = require('../db');

const db = () => dbm.get();
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|preview|curl|wget|python|httpclient|headless|lighthouse|monitor|uptime|render\/|go-http|java\/|okhttp|axios|node-fetch|undici|^node$|scan/i;
// Áreas que não são "o site": painel, adm, cartões dos clientes, carteiras, arquivos.
const SKIP = /^\/(app|adm|static|wallet|marca|cartao|c|api|webhooks?|health|robots\.txt|sitemap\.xml|favicon)(\/|$)/;
const DAY_MS = 86400000;

/** Dia no horário de Brasília (AAAA-MM-DD). */
const dayOf = (d = new Date()) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);

const saltCache = new Map();
function saltFor(day) {
  if (saltCache.has(day)) return saltCache.get(day);
  let row = db().prepare('SELECT salt FROM site_salts WHERE day = ?').get(day);
  if (!row) {
    db().prepare('INSERT OR IGNORE INTO site_salts (day, salt) VALUES (?, ?)').run(day, crypto.randomBytes(16).toString('hex'));
    row = db().prepare('SELECT salt FROM site_salts WHERE day = ?').get(day);
    // Sal velho fora: os hashes antigos viram impossíveis de recalcular.
    db().prepare('DELETE FROM site_salts WHERE day < ?').run(dayOf(new Date(Date.now() - 2 * DAY_MS)));
    // Guarda 13 meses de histórico.
    const cutoff = dayOf(new Date(Date.now() - 400 * DAY_MS));
    db().prepare('DELETE FROM site_visitors WHERE day < ?').run(cutoff);
    db().prepare('DELETE FROM site_pageviews WHERE day < ?').run(cutoff);
    saltCache.clear();
  }
  saltCache.set(day, row.salt);
  return row.salt;
}

function deviceOf(ua) {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'tablet';
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return 'celular';
  return 'computador';
}

const SOURCES = [
  [/google\./, 'Google'], [/bing\.|duckduckgo|yahoo\.|ecosia/, 'Outros buscadores'],
  [/instagram|^l\.instagram/, 'Instagram'], [/facebook|fb\.|^l\.facebook|^lm\.facebook/, 'Facebook'],
  [/whatsapp|^wa\.me|^l\.wl\.co/, 'WhatsApp'], [/tiktok/, 'TikTok'], [/youtube|youtu\.be/, 'YouTube'],
  [/linkedin|lnkd\.in/, 'LinkedIn'], [/t\.co$|twitter|x\.com/, 'X (Twitter)'],
];
function sourceOf(req) {
  const utm = String(req.query && req.query.utm_source || '').trim().toLowerCase().slice(0, 40);
  const ref = String(req.get('referer') || '');
  let host = '';
  try { host = ref ? new URL(ref).hostname.replace(/^www\./, '').toLowerCase() : ''; } catch { host = ''; }
  const own = (() => { try { return new URL(config.baseUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const probe = utm || host;
  if (!probe || (host && (host === own || host === req.hostname))) return utm ? utm : 'Direto';
  for (const [re, name] of SOURCES) if (re.test(probe)) return name;
  return utm || host.slice(0, 60);
}

/** Registra a visita depois que a página foi enviada (nunca atrasa nem quebra a resposta). */
function middleware(req, res, next) {
  if (req.method !== 'GET' || SKIP.test(req.path)) return next();
  const ua = String(req.get('user-agent') || '');
  if (!ua || BOT.test(ua) || req.get('purpose') === 'prefetch' || req.get('sec-purpose')) return next();
  res.on('finish', () => {
    try {
      if (res.statusCode !== 200 || !/text\/html/.test(String(res.get('content-type') || ''))) return;
      record({ path: req.path, ip: req.ip || '', ua, source: sourceOf(req), gpc: req.get('sec-gpc') === '1' || req.get('dnt') === '1' });
    } catch (e) { console.error('[ClubPay] visita não registrada:', e.message); }
  });
  next();
}

function record({ path, ip, ua, source, gpc = false, now = new Date() }) {
  const day = dayOf(now);
  const p = String(path || '/').slice(0, 100).replace(/\/+$/, '') || '/';
  db().prepare(`INSERT INTO site_pageviews (day, path, views) VALUES (?, ?, 1)
    ON CONFLICT(day, path) DO UPDATE SET views = views + 1`).run(day, p);
  if (gpc) return; // quem pede para não ser rastreado entra só na contagem de páginas
  const visitor = crypto.createHash('sha256').update(`${saltFor(day)}|${ip}|${ua}`).digest('hex').slice(0, 32);
  db().prepare('INSERT OR IGNORE INTO site_visitors (day, visitor, device, source, landing) VALUES (?, ?, ?, ?, ?)')
    .run(day, visitor, deviceOf(ua), source, p);
}

// ---------------- Relatórios para a área adm ----------------
const PAGE_NAMES = {
  '/': 'Página inicial', '/cadastro': 'Cadastro', '/entrar': 'Entrar', '/precos': 'Preços', '/planos': 'Planos',
  '/crie-seu-cartao': 'Crie seu cartão', '/pagina-do-cliente': 'Página do cliente (demonstração)',
  '/privacidade': 'Privacidade', '/termos': 'Termos de uso',
};
const pageName = (p) => PAGE_NAMES[p] || p;

function days(n, end = new Date()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayOf(new Date(end.getTime() - i * DAY_MS)));
  return out;
}

/** Números do período [from, to] (dias, inclusive). */
function totals(from, to) {
  const v = db().prepare('SELECT COUNT(*) AS n FROM site_visitors WHERE day BETWEEN ? AND ?').get(from, to).n;
  const pv = db().prepare('SELECT COALESCE(SUM(views), 0) AS n FROM site_pageviews WHERE day BETWEEN ? AND ?').get(from, to).n;
  // cadastros pelo dia de Brasília
  const su = db().prepare(`SELECT COUNT(*) AS n FROM companies WHERE date(created_at, '-3 hours') BETWEEN ? AND ?`).get(from, to).n;
  return { visitors: v, views: pv, signups: su };
}

function report(rangeDays = 30, now = new Date()) {
  const list = days(rangeDays, now);
  const from = list[0], to = list[list.length - 1];
  const prev = days(rangeDays, new Date(now.getTime() - rangeDays * DAY_MS));
  const cur = totals(from, to);
  const before = totals(prev[0], prev[prev.length - 1]);

  const byDay = new Map(list.map((d) => [d, { day: d, visitors: 0, views: 0, signups: 0 }]));
  for (const r of db().prepare('SELECT day, COUNT(*) AS n FROM site_visitors WHERE day BETWEEN ? AND ? GROUP BY day').all(from, to)) byDay.get(r.day).visitors = r.n;
  for (const r of db().prepare('SELECT day, SUM(views) AS n FROM site_pageviews WHERE day BETWEEN ? AND ? GROUP BY day').all(from, to)) byDay.get(r.day).views = r.n;
  for (const r of db().prepare(`SELECT date(created_at, '-3 hours') AS day, COUNT(*) AS n FROM companies WHERE date(created_at, '-3 hours') BETWEEN ? AND ? GROUP BY day`).all(from, to)) {
    if (byDay.has(r.day)) byDay.get(r.day).signups = r.n;
  }
  const group = (col) => db().prepare(`SELECT ${col} AS name, COUNT(*) AS n FROM site_visitors WHERE day BETWEEN ? AND ? GROUP BY ${col} ORDER BY n DESC LIMIT 8`).all(from, to);
  const pages = db().prepare('SELECT path, SUM(views) AS n FROM site_pageviews WHERE day BETWEEN ? AND ? GROUP BY path ORDER BY n DESC LIMIT 8').all(from, to)
    .map((r) => ({ name: pageName(r.path), path: r.path, n: r.n }));
  return {
    range: rangeDays, from, to, cur, before,
    daily: [...byDay.values()],
    pages, sources: group('source'), devices: group('device'), landings: group('landing').map((r) => ({ ...r, name: pageName(r.name) })),
  };
}

module.exports = { middleware, record, report, dayOf, deviceOf, sourceOf, pageName };

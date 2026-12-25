'use strict';
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'clubpay-i18n-'));
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const views = require('../src/views/public');
const billing = require('../src/services/billing');
const { TEXTOS, SCRIPT_SITE, SCRIPT_BUILDER } = require('../src/i18n/textos');
const { translateHtml } = require('../src/i18n');
const { createApp } = require('../src/app');

// Nomes próprios e marcas: ficam iguais em todos os idiomas.
const KEEP = new Set(['Club', 'Pay', 'ClubPay', 'Apple Wallet', 'Google Wallet', 'Padaria Sol', 'Café Aurora', 'Pizzaria Forno', 'Açaí da Praia', 'Barbearia Navalha',
  'Studio Bella', 'MARINA SOUZA', 'Ana Souza', 'SN', 'ClubPay · CNPJ 70.098.328/0001-78']);

let server, base;
before(async () => { server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

test('idiomas: todo texto das páginas do site tem tradução em inglês e espanhol', () => {
  const res = { locals: { csrf: 'x', lang: 'en' } };
  const pages = [views.landing(), views.builder(), views.login(res), views.errorPage(404, 'O endereço acessado não existe.'), views.errorPage(403, 'Erro inesperado. Tente novamente.'),
    ...billing.PLAN_IDS.flatMap((plan) => ['mensal', 'anual'].map((cycle) => views.signup(res, { plan, cycle, plans: billing.PLANS })))];
  for (const lang of ['en', 'es']) {
    const missing = new Set();
    for (const p of pages) translateHtml(String(p), lang, (t) => { if (!KEEP.has(t)) missing.add(t); });
    assert.deepEqual([...missing], [], `sem tradução em ${lang}: acrescente em src/i18n/textos.js`);
  }
});

test('idiomas: dicionário completo, sem repetição, com as mesmas variáveis, e cobre o builder.js', () => {
  for (const list of [TEXTOS, SCRIPT_SITE, SCRIPT_BUILDER]) {
    assert.equal(new Set(list.map((t) => t[0])).size, list.length);
    for (const t of list) {
      assert.ok(t.length === 3 && t.every(Boolean), t[0]);
      const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
      assert.ok(vars(t[0]) === vars(t[1]) && vars(t[0]) === vars(t[2]), t[0]);
    }
  }
  const known = new Set(SCRIPT_BUILDER.map((t) => t[0]));
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'builder.js'), 'utf8');
  for (const call of js.match(/txt\((?:[^()]|\([^()]*\))*\)/g)) for (const m of call.matchAll(/'([^']*\p{L}{3}[^']*)'/gu)) assert.ok(known.has(m[1]), `builder.js: ${m[1]}`);
});

test('idiomas: ?lang= troca a página, guarda a escolha e o seletor mantém os outros parâmetros', async () => {
  const pt = await fetch(`${base}/`);
  const ptBody = await pt.text();
  assert.match(ptBody, /<html lang="pt-BR">/);
  assert.match(ptBody, /Seus clientes, sempre de volta\./);
  assert.match(ptBody, /<details class="lang"/);

  const en = await fetch(`${base}/cadastro?plano=premium&lang=en`);
  const enBody = await en.text();
  assert.equal(en.headers.get('content-language'), 'en');
  assert.match(enBody, /<html lang="en" /);
  assert.match(enBody, /Register your business/);
  assert.match(enBody, /the dashboard and your customers’ page are in Portuguese/);
  assert.match(enBody, /href="\?plano=premium&amp;lang=es"/);
  const cookie = en.headers.getSetCookie().find((c) => c.startsWith('clubpay_lang=en')).split(';')[0];
  assert.match(await (await fetch(`${base}/`, { headers: { cookie } })).text(), /Your customers, always back\./);
  assert.match(await (await fetch(`${base}/nao-existe`, { headers: { cookie } })).text(), /Page not found/);
  assert.match(await (await fetch(`${base}/?lang=pt`, { headers: { cookie } })).text(), /Seus clientes, sempre de volta\./);
});

test('idiomas: valor inválido cai no português e não entra na página', async () => {
  for (const q of ['lang=xx', 'lang=__proto__', 'lang=en&lang=es', 'lang=%22%3E%3Cscript%3E']) {
    const r = await fetch(`${base}/?${q}`);
    const body = await r.text();
    assert.equal(r.status, 200);
    assert.match(body, /<html lang="pt-BR">/);
    assert.ok(!r.headers.getSetCookie().some((c) => c.startsWith('clubpay_lang')));
    assert.ok(!body.includes('"><script>'));
  }
});

test('idiomas: erro do formulário é traduzido e o que a pessoa digitou não muda', async () => {
  const page = await fetch(`${base}/cadastro?lang=es`);
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const r = await fetch(`${base}/cadastro`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, company_name: 'Loja', owner_name: 'Outro', email: 'x', password: 'SenhaForte123', accept: '1' }) });
  const body = await r.text();
  assert.equal(r.status, 400);
  assert.match(body, /Escribe un correo válido\./);
  assert.match(body, /name="company_name"[^>]*value="Loja"/);
});

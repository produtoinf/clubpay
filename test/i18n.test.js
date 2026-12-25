'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const i18n = require('../src/i18n');
const { html } = require('../src/views/html');
const STRINGS = require('../src/i18n/strings');

let server, baseUrl, A, card;
before(async () => {
  A = loyalty.createCompany({ companyName: 'Café', ownerName: 'Dona', email: 'dona@x.com', password: 'SenhaForte123' });
  const p = loyalty.getProgram(A.companyId);
  loyalty.updateProgram(A.companyId, { ...p, name: 'Recompensas', loyalty_mode: 'stamps', stamps_per_purchase: '1', min_purchase: '', max_points_per_purchase: '1000', max_purchases_per_day: '3' });
  loyalty.saveReward(A.companyId, { name: 'Um corte grátis', points_cost: '10', active: '1' });
  card = loyalty.createCustomerWithCard(A.companyId, { name: 'Rosa Silva', email: 'rosa@x.com' });
  server = require('../src/app').createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const get = (url, lang) => fetch(baseUrl + url, { redirect: 'manual', headers: lang ? { cookie: `clubpay_lang=${lang}` } : {} });
const slug = () => loyalty.getCompany ? loyalty.getCompany(A.companyId).slug : dbm.get().prepare('SELECT slug FROM companies WHERE id = ?').get(A.companyId).slug;

/** Textos visíveis e de acessibilidade da página. */
function texts(page) {
  const out = [];
  const body = page.replace(/<details class="lang[\s\S]*?<\/details>/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/g, '');
  for (const m of body.matchAll(/<[^>]+>|[^<]+/g)) {
    if (m[0][0] !== '<') out.push(m[0]);
    else for (const a of m[0].matchAll(/\s(?:aria-label|title|alt|placeholder|content)="([^"]*)"/g)) out.push(a[1]);
  }
  return out.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => /\p{L}{2}/u.test(s));
}

test('dicionário: sem chave repetida, sem tradução vazia e com os mesmos parâmetros nos três idiomas', () => {
  const seen = new Set();
  const params = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const row of STRINGS) {
    assert.equal(row.length, 3, row[0]);
    assert.ok(row.every((s) => s && s.trim()), row[0]);
    assert.ok(!seen.has(row[0]), `repetida: ${row[0]}`); seen.add(row[0]);
    assert.equal(params(row[1]), params(row[0]), row[0]); assert.equal(params(row[2]), params(row[0]), row[0]);
    assert.ok(!/[<>]/.test(row[1] + row[2]), row[0]);
  }
});

test('páginas públicas e do cliente não deixam texto em português nas versões em inglês e espanhol', async () => {
  const pages = ['/', '/crie-seu-cartao', '/pagina-do-cliente', '/cadastro', '/entrar', '/nao-existe', `/c/${slug()}`, `/cartao/${card.public_token}`, `/cartao/${card.public_token}/pronto`];
  // Nomes próprios, marcas, dados da loja e palavras iguais nos idiomas.
  const same = /^(ClubPay|Club|Pay|Apple Wallet|Google Wallet|Padaria Sol|Café Aurora|Pizzaria Forno|Açaí da Praia|Barbearia Navalha|MARINA SOUZA|Ana Souza|Rosa|Café|Recompensas|Um corte grátis|um corte grátis|Logo|SN|width=device-width.*|summary_large_image|website|https?:.*|\/static.*|ClubPay · CNPJ.*|[A-Z0-9]{12}|Bar|Pet shop|.* · ClubPay|CSRF)$/;
  const sameEs = /^(Cliente|Color|Cor|Rosa|Café|Azul|Petróleo|Verde|Liso|\(opcional\)|· opcional|agosto|abril|Antifraude|Cortes|Tema claro|recompensa\(s\)|recompensas|e recompensas\.|Recompensas|Entrar|Recomendado|Idioma|Política de privacidad|a de b|1 de 6|Ver recompensas|Próxima recompensa|Quitar|Açaí de 500 ml)$/;
  for (const url of pages) {
    const pt = new Set(texts(await (await get(url)).text()));
    assert.ok(pt.size > 5, url);
    for (const lang of ['en', 'es']) {
      const body = await (await get(url, lang)).text();
      assert.match(body, new RegExp(`<html lang="${lang}">`));
      const left = texts(body).filter((s) => pt.has(s) && !same.test(s) && !(lang === 'es' && sameEs.test(s)));
      assert.deepEqual(left, [], `${url} (${lang})`);
    }
  }
});

test('o que a loja e o cliente escreveram nunca é traduzido', async () => {
  const body = await (await get(`/cartao/${card.public_token}`, 'en')).text();
  assert.match(body, /<b>Café<\/b>/); assert.match(body, /Hi, Rosa/); assert.match(body, /<strong>Um corte grátis<\/strong>/); assert.match(body, /id="cx-program">Recompensas</);
  assert.match(i18n.run('en', () => String(html`<b>${'Entrar'}</b><i title="Entrar">Entrar</i>`)), /<b>Entrar<\/b><i title="Sign in">Sign in<\/i>/);
  assert.equal(i18n.run('en', () => String(html`<p>${i18n.t('Seu cartão {programa}', { programa: '<script>' })}</p>`)), '<p>Your &lt;script&gt; card</p>');
});

test('seletor: grava a escolha, volta para a mesma página e ignora idioma ou endereço inválido', async () => {
  const r = await get('/cadastro?plano=x&lang=es');
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/cadastro?plano=x');
  assert.match(r.headers.get('set-cookie'), /clubpay_lang=es; Path=\/; Max-Age=31536000; HttpOnly; SameSite=Lax/);
  const bad = await get('/?lang=xx');
  assert.equal(bad.headers.get('location'), '/'); assert.equal(bad.headers.get('set-cookie'), null);
  const evil = await get('//evil.com/%5c?lang=en');
  assert.ok(evil.headers.get('location').startsWith('/') && !/^\/[/\\]/.test(evil.headers.get('location')));
  assert.match(await (await get('/', 'xx')).text(), /<html lang="pt-BR">/);
  const page = await (await get('/')).text();
  for (const l of ['pt', 'en', 'es']) assert.match(page, new RegExp(`href="/\\?lang=${l}"`));
});

test('seletor aparece na página da loja e no cartão; painel e versão estática ficam em português', async () => {
  for (const url of [`/c/${slug()}`, `/cartao/${card.public_token}`, `/cartao/${card.public_token}/pronto`]) {
    assert.ok((await (await get(url)).text()).includes(`href="${url}?lang=en"`), url);
  }
  assert.ok(!fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').includes('data-lang-pick'));
  assert.equal((await get('/app?lang=en')).headers.get('set-cookie')?.includes('clubpay_lang') || false, false);
});

test('erros do cadastro do cliente e e-mail do cartão saem no idioma escolhido', async () => {
  const page = await get(`/c/${slug()}`, 'en');
  const cookie = `clubpay_lang=en; ${page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')}`;
  const csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const r = await fetch(`${baseUrl}/c/${slug()}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, name: 'Bia', email: 'bia@x.com' }) });
  assert.equal(r.status, 400); assert.match(await r.text(), /To join, accept the privacy policy\./);
  const { cardEmail } = require('../src/services/mailer');
  const m = i18n.run('es', () => cardEmail({ name: 'Rosa', companyName: 'Café', programName: 'Clube', cardUrl: 'https://x/1' }));
  assert.equal(m.subject, 'Tu tarjeta Clube'); assert.match(m.text, /está lista/); assert.match(m.htmlBody, /¡tu tarjeta está lista!/);
});

test('scripts: todo texto passado para T() tem tradução em public/i18n.js', () => {
  const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  const ctx = (lang) => { const window = {}; vm.runInNewContext(pub('i18n.js'), { window, document: { documentElement: { lang } } }); return window.clubT; };
  const en = ctx('en');
  const dict = pub('i18n.js');
  for (const f of ['app.js', 'builder.js', 'join-demo.js']) {
    for (const m of pub(f).matchAll(/\bT\(((?:[^()']|'[^']*')*)\)/g)) {
      for (const s of m[1].matchAll(/'([^']*)'/g)) if (/[a-z]{3}/i.test(s[1])) assert.ok(dict.includes(`'${s[1]}': [`), `${f}: ${s[1]}`);
    }
  }
  assert.equal(en('Novo selo! Agora você tem {a} de {b}.', { a: 1, b: 8 }), 'New stamp! You now have 1 of 8.');
});

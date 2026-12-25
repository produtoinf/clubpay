'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');
const { storePreview, decodePng } = require('../src/services/preview');
const { encodePng } = require('../src/wallet/assets');

const flat = (size, [r, g, b, a]) => encodePng(size, size, Buffer.concat(Array.from({ length: size }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 4, Buffer.from([r, g, b, a]))]))));
const at = (img, x, y) => [...img.px.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 3)];

let server, base, company;
before(async () => {
  const { companyId } = loyalty.createCompany({ companyName: 'Barbearia <do Zé> & Cia', ownerName: 'Zé', email: 'previa@exemplo.com', password: 'SenhaForte123' });
  company = dbm.get().prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
  server = require('../src/app').createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('prévia do link: página de cadastro mostra a loja, não a propaganda do ClubPay', async () => {
  const body = await (await fetch(`${base}/c/${company.slug}`)).text();
  assert.match(body, /og:title" content="Cartão fidelidade · Barbearia &lt;do Zé&gt; &amp; Cia"/);
  assert.match(body, new RegExp(`og:image" content="https://[^"]+/marca/${company.slug}/previa\\.png\\?v=`));
  assert.ok(!body.includes('social/previa.jpg'));
  // O texto do link promete exatamente a regra da loja, mesmo com meta acima de 12 selos.
  const { joinSocial } = require('../src/views/join');
  const program = { ...loyalty.getProgram(company.id), loyalty_mode: 'stamps' };
  assert.match(joinSocial(company, program, require('../src/views/join').offer(program, [{ name: 'Um corte grátis', points_cost: 20, active: 1 }])).description, /^Junte 20 selos e ganhe: Um corte grátis\./);
  assert.match(await (await fetch(`${base}/`)).text(), /og:image" content="[^"]*social\/previa\.jpg/);
});

test('prévia do link: página do cartão não expõe nome nem saldo do cliente', async () => {
  const { public_token: token } = loyalty.createCustomerWithCard(company.id, { name: 'Marina Sigilosa', email: 'marina@exemplo.com' });
  const body = await (await fetch(`${base}/cartao/${token}`)).text();
  const metas = body.match(/<meta [^>]*>/g).join('');
  assert.match(metas, /Seu cartão fidelidade · Barbearia/);
  assert.ok(!metas.includes('Marina'));
});

test('prévia do link: imagem 1200x630, leve, com a foto da loja e atualizada quando a foto muda', async () => {
  const get = async () => { const r = await fetch(`${base}/marca/${company.slug}/previa.png`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); return Buffer.from(await r.arrayBuffer()); };
  const before1 = await get();
  loyalty.setLogo(company.id, flat(200, [10, 200, 30, 255]));
  const png = await get(), img = decodePng(png);
  assert.deepEqual([img.w, img.h], [1200, 630]);
  assert.ok(png.length < 300 * 1024);
  assert.deepEqual(at(img, 600, 236), [10, 200, 30]);
  assert.ok(!png.equals(before1));
  assert.equal((await fetch(`${base}/marca/nao-existe/previa.png`)).status, 404);
});

test('prévia do link: PNG que não dá para ler usa a inicial da loja', () => {
  const program = { ...loyalty.getProgram(company.id), logo_png: Buffer.concat([flat(64, [1, 2, 3, 255]).subarray(0, 40), Buffer.from('quebrado')]) };
  assert.equal(decodePng(program.logo_png), null);
  assert.equal(decodePng(storePreview(company, program)).w, 1200);
});

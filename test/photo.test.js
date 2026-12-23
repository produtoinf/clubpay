'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const dbm = require('../src/db');

dbm.setInstance(dbm.open(':memory:'));
const loyalty = require('../src/services/loyalty');

/** PNG válido de w×h, uma cor só (sem dependências). */
function png(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 200)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

let server, baseUrl, company;
before(async () => {
  company = loyalty.createCompany({ companyName: 'Padaria Foto', ownerName: 'Dona', email: 'foto@exemplo.com', password: 'SenhaForte123' });
  const { createApp } = require('../src/app');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('foto do comércio é servida como PNG (não como JSON) e chega ao programa como Buffer', async () => {
  const img = png(200, 200);
  loyalty.setLogo(company.companyId, img);
  const p = loyalty.getProgram(company.companyId);
  assert.ok(Buffer.isBuffer(p.logo_png));
  assert.ok(p.logo_png.equals(img));

  const res = await fetch(`${baseUrl}/marca/${company.slug}/logo.png`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^image\/png/);
  const body = Buffer.from(await res.arrayBuffer());
  assert.ok(body.equals(img), 'o corpo deve ser exatamente o PNG enviado');
});

test('sem foto: a logo das carteiras traz a inicial da loja, sem acento', () => {
  const { letterPng, solidPng } = require('../src/wallet/assets');
  const png = letterPng(320, 'Ótica Sol', '#ffffff', '#5c2d0e');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 320);
  assert.deepEqual(png, letterPng(320, 'otica', '#ffffff', '#5c2d0e'));
  assert.notDeepEqual(png, letterPng(320, 'Barbearia', '#ffffff', '#5c2d0e'));
  assert.deepEqual(letterPng(320, '★', '#ffffff', '#5c2d0e'), solidPng(320, 320, '#ffffff')); // sem letra: cor lisa
});

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { landing, builder, clientDemo } = require('../src/views/public');

test('index.html do GitHub Pages está atualizado (rode "npm run build:pages" se falhar)', () => {
  const expected = String(landing({ staticSite: true, appUrl: '', repoUrl: 'https://github.com/produtoinf/clubpay', assetBase: './public/' }));
  const actual = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(actual === expected, 'index.html desatualizado: rode npm run build:pages e faça commit');
});

test('crie-seu-cartao.html do GitHub Pages está atualizado (rode "npm run build:pages" se falhar)', () => {
  const expected = String(builder({ staticSite: true, appUrl: '', repoUrl: 'https://github.com/produtoinf/clubpay', assetBase: './public/' }));
  const actual = fs.readFileSync(path.join(__dirname, '..', 'crie-seu-cartao.html'), 'utf8');
  assert.ok(actual === expected, 'crie-seu-cartao.html desatualizado: rode npm run build:pages e faça commit');
});

test('pagina-do-cliente.html do GitHub Pages está atualizada (rode "npm run build:pages" se falhar)', () => {
  const expected = String(clientDemo({ staticSite: true, appUrl: '', repoUrl: 'https://github.com/produtoinf/clubpay', assetBase: './public/' }));
  const actual = fs.readFileSync(path.join(__dirname, '..', 'pagina-do-cliente.html'), 'utf8');
  assert.ok(actual === expected, 'pagina-do-cliente.html desatualizada: rode npm run build:pages e faça commit');
});

test('rodapé: letreiro decorativo com contorno e três rastros de luz por traço', () => {
  const { footerWord } = require('../src/views/footer-word');
  const h = String(footerWord);
  assert.match(h, /aria-hidden="true"/);
  assert.equal((h.match(/<g>/g) || []).length, 7);
  const lines = (h.match(/class="fw-line"/g) || []).length;
  assert.equal(lines, 11); // 7 letras + 4 furos (dois no B, um no P e um no A)
  assert.equal((h.match(/class="fw-light /g) || []).length, lines * 3);
  assert.equal((h.match(/pathLength="100"/g) || []).length, lines * 4);
});

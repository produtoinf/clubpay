'use strict';
/**
 * Gera a versão estática da página inicial para o GitHub Pages.
 *   node scripts/build-pages.js [pasta-de-saída]
 * Variáveis opcionais:
 *   APP_URL   endereço do ClubPay publicado num servidor; o botão "Começar agora" passa a levar ao cadastro
 *   REPO_URL  link do repositório exibido na seção "Em breve"
 * O GitHub Pages hospeda só arquivos estáticos: cadastro, painel e carteiras exigem o servidor (ver docs/DEPLOY.md).
 */
const fs = require('node:fs');
const path = require('node:path');
const { landing } = require('../src/views/public');

const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist-pages'));
const publicDir = path.join(__dirname, '..', 'public');

fs.mkdirSync(path.join(out, 'static'), { recursive: true });
const page = landing({
  staticSite: true,
  appUrl: process.env.APP_URL || '',
  repoUrl: process.env.REPO_URL || 'https://github.com/produtoinf/clubpay',
});
fs.writeFileSync(path.join(out, 'index.html'), String(page));
for (const f of ['app.css', 'app.js', 'js-flag.js', 'favicon.svg']) {
  fs.copyFileSync(path.join(publicDir, f), path.join(out, 'static', f));
}
fs.writeFileSync(path.join(out, '.nojekyll'), ''); // publica os arquivos como estão, sem processamento do Jekyll
console.log(`Página estática gerada em ${out}`);

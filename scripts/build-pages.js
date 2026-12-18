'use strict';
/**
 * Gera a versão estática da página inicial para o GitHub Pages.
 *   node scripts/build-pages.js           -> index.html na raiz do repositório (Pages publicando o branch main)
 *   node scripts/build-pages.js <pasta>   -> site completo numa pasta (index.html + static/), p. ex. para o branch gh-pages
 * Variáveis opcionais:
 *   APP_URL   endereço do ClubPay publicado num servidor; o botão "Começar agora" passa a levar ao cadastro
 *   REPO_URL  link do repositório exibido na seção "Em breve"
 * O GitHub Pages hospeda só arquivos estáticos: cadastro, painel e carteiras exigem o servidor (ver docs/DEPLOY.md).
 */
const fs = require('node:fs');
const path = require('node:path');
const { landing, builder, clientDemo } = require('../src/views/public');

const root = path.join(__dirname, '..');
const publicDir = path.join(root, 'public');
const outArg = process.argv[2];
const opts = {
  staticSite: true,
  appUrl: process.env.APP_URL || '',
  repoUrl: process.env.REPO_URL || 'https://github.com/produtoinf/clubpay',
};

if (outArg) {
  const out = path.resolve(outArg);
  fs.mkdirSync(path.join(out, 'static'), { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), String(landing(opts)));
  fs.writeFileSync(path.join(out, 'crie-seu-cartao.html'), String(builder(opts)));
  fs.writeFileSync(path.join(out, 'pagina-do-cliente.html'), String(clientDemo(opts)));
  fs.cpSync(publicDir, path.join(out, 'static'), { recursive: true });
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  console.log(`Página estática gerada em ${out}`);
} else {
  // Na raiz: reaproveita public/ como pasta de arquivos estáticos
  fs.writeFileSync(path.join(root, 'index.html'), String(landing({ ...opts, assetBase: './public/' })));
  fs.writeFileSync(path.join(root, 'crie-seu-cartao.html'), String(builder({ ...opts, assetBase: './public/' })));
  fs.writeFileSync(path.join(root, 'pagina-do-cliente.html'), String(clientDemo({ ...opts, assetBase: './public/' })));
  fs.writeFileSync(path.join(root, '.nojekyll'), ''); // sem Jekyll: o Pages publica o index.html em vez do README
  console.log('Página estática gerada em index.html (raiz). Faça commit de index.html, crie-seu-cartao.html e .nojekyll.');
}

'use strict';
// Gera src/asset-manifest.json: caminho -> hash do conteúdo, de tudo que está em ../public (o Worker não lê disco).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, '..', '..', 'public');
const out = {};
(function walk(dir, prefix) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p, `${prefix}${f}/`);
    else out[`${prefix}${f}`] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 10);
  }
})(root, '');
fs.writeFileSync(path.join(__dirname, '..', 'src', 'asset-manifest.json'), JSON.stringify(out, null, 1));
console.log(`asset-manifest.json: ${Object.keys(out).length} arquivos`);

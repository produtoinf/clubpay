'use strict';
/** Cópia consistente do banco SQLite (seguro com o app em execução). Uso: node src/backup.js [destino] */
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const dest = path.resolve(process.argv[2] || path.join(path.dirname(config.databasePath), `backup-${new Date().toISOString().slice(0, 10)}.db`));
if (fs.existsSync(dest)) { console.error(`Destino já existe: ${dest}`); process.exit(1); }
const db = new DatabaseSync(config.databasePath, { readOnly: true });
db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
db.close();
console.log(`Backup gravado em ${dest}`);

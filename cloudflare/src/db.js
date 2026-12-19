'use strict';
/**
 * Camada de banco assíncrona do ClubPay para o Cloudflare.
 * A mesma API serve para o D1 (produção) e para o SQLite local (testes), assim o código das regras
 * de negócio não muda entre os dois:
 *
 *   await db.get(sql, ...params)   -> primeira linha ou undefined
 *   await db.all(sql, ...params)   -> lista de linhas
 *   await db.run(sql, ...params)   -> { changes, lastId }
 *   await db.batch([[sql, ...params], ...])  -> executa tudo de forma ATÔMICA (tudo ou nada)
 *
 * O D1 não tem transações interativas; por isso as operações de saldo usam batch() e escritas
 * condicionais (ex.: UPDATE ... WHERE points_balance >= ?), conferindo `changes`.
 */

/** Compatibilidade com o estilo antigo: db.prepare(sql).get(...) / .all(...) / .run(...) (todos assíncronos). */
function stmt(d, sql) {
  return { get: (...p) => d.get(sql, ...p), all: (...p) => d.all(sql, ...p), run: (...p) => d.run(sql, ...p) };
}

/** Adaptador para o binding D1 (env.DB). */
function fromD1(d1) {
  const bind = (sql, params) => d1.prepare(sql).bind(...params.map((p) => (p === undefined ? null : p)));
  return {
    kind: 'd1',
    prepare(sql) { return stmt(this, sql); },
    async get(sql, ...p) { return (await bind(sql, p).first()) ?? undefined; },
    async all(sql, ...p) { return (await bind(sql, p).all()).results; },
    async run(sql, ...p) {
      const r = await bind(sql, p).run();
      return { changes: r.meta.changes, lastId: r.meta.last_row_id, lastInsertRowid: r.meta.last_row_id };
    },
    async batch(stmts) {
      const rs = await d1.batch(stmts.map(([sql, ...p]) => bind(sql, p)));
      return rs.map((r) => ({ changes: r.meta.changes, lastId: r.meta.last_row_id, rows: r.results }));
    },
  };
}

/** Adaptador para node:sqlite (testes e desenvolvimento). Mesmo contrato, mesma atomicidade. */
function fromNodeSqlite(sqlite) {
  const prep = (sql) => sqlite.prepare(sql);
  const norm = (p) => p.map((x) => (x === undefined ? null : x));
  return {
    kind: 'sqlite',
    prepare(sql) { return stmt(this, sql); },
    async get(sql, ...p) { return prep(sql).get(...norm(p)); },
    async all(sql, ...p) { return prep(sql).all(...norm(p)); },
    async run(sql, ...p) {
      const r = prep(sql).run(...norm(p));
      return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid), lastInsertRowid: Number(r.lastInsertRowid) };
    },
    async batch(stmts) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out = stmts.map(([sql, ...p]) => {
          const s = prep(sql);
          if (/^\s*select/i.test(sql)) return { changes: 0, lastId: 0, rows: s.all(...norm(p)) };
          const r = s.run(...norm(p));
          return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid), rows: [] };
        });
        sqlite.exec('COMMIT');
        return out;
      } catch (err) { sqlite.exec('ROLLBACK'); throw err; }
    },
  };
}

/** Abre um SQLite em memória/arquivo com o esquema das migrações (para testes). */
function openLocal(file = ':memory:') {
  const fs = require('node:fs');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(file);
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const dir = path.join(__dirname, '..', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    sqlite.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  return fromNodeSqlite(sqlite);
}

// Instância global: no Worker vem do binding (resolvido a cada acesso); nos testes é definida com setInstance().
let instance = null;
let resolver = null;
function get() { return instance || (resolver && resolver()); }
function setInstance(db) { instance = db; }
function setResolver(fn) { resolver = fn; }

module.exports = { fromD1, fromNodeSqlite, openLocal, get, setInstance, setResolver };

/**
 * Compatibilidade: o D1 não tem transações interativas. Este tx() só executa a função em sequência (SEM atomicidade).
 * As operações que mexem em saldo/estoque NÃO usam tx(): usam batch() com asserts (ver services/loyalty.js).
 */
async function tx(_db, fn) { return fn(); }
module.exports.tx = tx;

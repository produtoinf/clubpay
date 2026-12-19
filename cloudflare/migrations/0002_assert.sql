-- Tabela usada só para ABORTAR um batch inteiro quando uma condição falha (D1 não tem transações interativas).
-- Uso: INSERT INTO _assert (stock) SELECT NULL WHERE changes() = 0;  -> viola NOT NULL e desfaz o batch.
CREATE TABLE IF NOT EXISTS _assert (
  race INTEGER NOT NULL DEFAULT 1,
  stock INTEGER NOT NULL DEFAULT 1,
  funds INTEGER NOT NULL DEFAULT 1,
  card INTEGER NOT NULL DEFAULT 1
);

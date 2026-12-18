#!/bin/sh
# Volumes montados pela plataforma (Fly.io, Render, Docker) costumam pertencer ao root.
# Ajusta o dono do diretório de dados e executa o app como o usuário sem privilégios "node".
#
# Com LITESTREAM_BUCKET definido, o banco é copiado continuamente para um armazenamento S3
# (Supabase Storage, Backblaze B2...). Na inicialização, a última cópia é restaurada antes do app subir,
# então os dados sobrevivem a reinícios mesmo sem disco permanente.
set -e
export DATABASE_PATH="${DATABASE_PATH:-/data/clubpay.db}"
DATA_DIR="$(dirname "$DATABASE_PATH")"
RUN_AS=""
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R node:node "$DATA_DIR"
  RUN_AS="setpriv --reuid=node --regid=node --init-groups"
fi

if [ -n "$LITESTREAM_BUCKET" ] || [ -n "$LITESTREAM_CONFIG" ]; then
  export LITESTREAM_PATH="${LITESTREAM_PATH:-clubpay}"
  CONFIG="${LITESTREAM_CONFIG:-/etc/litestream.yml}"
  echo "[ClubPay] Litestream: restaurando a última cópia do banco, se houver..."
  # Se a cópia existe e a restauração falha, não sobe com o banco vazio: isso criaria uma cópia nova
  # por cima da antiga. A plataforma tenta iniciar de novo.
  if ! $RUN_AS litestream restore -config "$CONFIG" -if-db-not-exists -if-replica-exists "$DATABASE_PATH"; then
    echo "[ClubPay] Litestream: falha ao restaurar o banco. Confira as variáveis LITESTREAM_*." >&2
    exit 1
  fi
  echo "[ClubPay] Litestream: cópia contínua ativa."
  exec $RUN_AS litestream replicate -config "$CONFIG" -exec "$*"
fi

exec $RUN_AS "$@"

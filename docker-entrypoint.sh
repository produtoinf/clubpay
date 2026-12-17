#!/bin/sh
# Volumes montados pela plataforma (Fly.io, Render, Docker) costumam pertencer ao root.
# Ajusta o dono do diretório de dados e executa o app como o usuário sem privilégios "node".
set -e
DATA_DIR="$(dirname "${DATABASE_PATH:-/data/clubpay.db}")"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R node:node "$DATA_DIR"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"

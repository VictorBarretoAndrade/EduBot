#!/usr/bin/env bash
# Testa a gravação do rastreio no MySQL do servidor, numa CÓPIA do banco (ova_ensaio).
# O banco real só é lido. No fim, a cópia e o acesso a ela são apagados.
#
#   bash Database/fumaca_rastreio.sh
set -euo pipefail
cd "$(dirname "$0")/.."
sql() { docker exec -i ova_db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --default-character-set=utf8mb4 -uroot "$@"' sh "$@"; }
APP="$(docker exec ova_db printenv MYSQL_USER)"

sql -e "CREATE DATABASE ova_ensaio CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" </dev/null   # falha se já existir
limpa() {
  sql -e "REVOKE ALL ON ova_ensaio.* FROM '$APP'@'%'" </dev/null || true
  sql -e "DROP DATABASE ova_ensaio" </dev/null && echo "(ova_ensaio apagado)"
}
trap limpa EXIT
sql -e "GRANT ALL ON ova_ensaio.* TO '$APP'@'%'" </dev/null
docker exec ova_db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump --default-character-set=utf8mb4 -uroot --single-transaction --no-tablespaces ova_db' | sql ova_ensaio
docker compose run --rm --no-deps -T -e DB_NAME=ova_ensaio -e EDUBOT_LLM_PROVIDER=mock ova_flask \
  python tools/fumaca_rastreio.py </dev/null

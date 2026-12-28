#!/usr/bin/env bash
# Ensaia uma migration numa CÓPIA do banco, sem tocar no original.
#
#   bash Database/ensaia_migration.sh Database/sql/migration_031_competencia_curso.sql
#
# 1. backup do banco em ~/backup-AAAAMMDD-HHMMSS.sql.gz (fica guardado);
# 2. restaura o backup no banco temporário `ova_ensaio`;
# 3. roda a migration lá, duas vezes (confere que é idempotente);
# 4. mostra o resultado e apaga só o `ova_ensaio`.
set -euo pipefail

MIG="${1:?uso: ensaia_migration.sh <arquivo.sql>}"
DB_CONTAINER="${DB_CONTAINER:-ova_db}"
ENSAIO=ova_ensaio
BACKUP="$HOME/backup-$(date +%Y%m%d-%H%M%S).sql.gz"
[ -f "$MIG" ] || { echo "Não achei $MIG" >&2; exit 1; }

# A senha vem do ambiente do próprio container: não aparece aqui nem no histórico.
sql() { docker exec -i "$DB_CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --default-character-set=utf8mb4 -uroot "$@"' sh "$@"; }

echo "1/4 backup em $BACKUP"
(umask 077; docker exec "$DB_CONTAINER" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump --default-character-set=utf8mb4 -uroot --single-transaction --no-tablespaces "$MYSQL_DATABASE"' | gzip > "$BACKUP")
gunzip -c "$BACKUP" | tail -n 1 | grep -q "Dump completed" || { echo "Backup incompleto; parei aqui." >&2; exit 1; }

echo "2/4 cópia em $ENSAIO"
sql -e "CREATE DATABASE $ENSAIO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci" </dev/null   # falha se já existir
trap 'sql -e "DROP DATABASE $ENSAIO" </dev/null && echo "($ENSAIO apagado)"' EXIT
gunzip -c "$BACKUP" | sql "$ENSAIO"

echo "3/4 migration (duas vezes)"
for vez in 1 2; do
  sed "s/ova_db/$ENSAIO/g" "$MIG" | sql "$ENSAIO"
  echo "  rodada $vez: ok"
done

echo "4/4 resultado"
# Conferência própria da migration, se houver: Database/confere/<mesmo nome>.
CONFERE="$(dirname "$(dirname "$MIG")")/confere/$(basename "$MIG")"
if [ -f "$CONFERE" ]; then sql -t "$ENSAIO" < "$CONFERE"; fi
sql -t "$ENSAIO" <<'SQL'
SELECT CASE WHEN c.course_id IS NULL THEN 'todos os cursos'
            WHEN k.is_demo THEN 'curso da demo' ELSE 'curso real' END AS escopo, COUNT(*) AS competencias
FROM competencies c LEFT JOIN courses k ON k.course_id = c.course_id GROUP BY escopo;
-- Deve vir vazio: competência visível a todos, mas só com questões em OVAs da demo.
SELECT c.competency_id, LEFT(c.competency_description, 60) AS sobrou_da_demo
FROM competencies c JOIN questions q ON q.competency_id = c.competency_id
JOIN ovas o ON o.ova_id = q.ova_id LEFT JOIN courses k ON k.course_id = o.course_id
WHERE c.course_id IS NULL
GROUP BY c.competency_id, c.competency_description
HAVING SUM(COALESCE(k.is_demo, 0) = 0) = 0;
SQL
echo "Ensaio concluído. O banco original não mudou."

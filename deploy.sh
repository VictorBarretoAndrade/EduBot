#!/usr/bin/env bash
# Deploy no servidor, um passo por vez (confira a saída antes do próximo):
#
#   git pull --ff-only
#   bash deploy.sh ver                     # só lê: containers, segredo definido, espaço
#   bash deploy.sh guardar                 # imagens e front atuais, para poder voltar
#   bash deploy.sh ensaio <migration.sql>  # backup do banco e ensaio numa cópia
#   bash deploy.sh imagens                 # constrói Flask e Apache e valida o Caddyfile
#   bash deploy.sh migrar <migration.sql>  # aplica no banco real
#   bash deploy.sh trocar                  # recria Flask e Apache
#   bash deploy.sh front                   # publica o front
#   bash deploy.sh caddy                   # recria o Caddy
#   bash deploy.sh voltar <commit>         # volta ao que "guardar" salvou
#
# NUNCA rode `docker compose down` no servidor, nem `up` sem --no-deps: o volume do
# MySQL não tem nome no compose e o banco subiria vazio.
set -euo pipefail
cd "$(dirname "$0")"
ANTES="$HOME/deploy-antes"
estado() { docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}'; }

passo="${1:-}"
case "$passo" in
ver)
  git status --short | head; git log -1 --oneline; df -h / | tail -1; estado
  docker exec ova_back_end python -c "import os
s = os.environ.get('EDUBOT_SECRET', '')
print('segredo:', 'ok' if len(s) >= 32 and s != 'dev-secret-change-me' else 'TROCAR')
for k in ('EDUBOT_PROXY_HOPS', 'EDUBOT_CORS_ORIGINS', 'EDUBOT_LLM_PROVIDER', 'EDUBOT_LOGIN_RA'): print(k, '=', os.environ.get(k))"
  # Diferente de 0: o Flask passaria a usar uma senha que o banco pode não ter.
  echo "linhas MYSQL_ no .env: $(grep -c '^MYSQL_' .env || true)"
  ;;
guardar)
  rm -rf "$ANTES"; mkdir -p "$ANTES"; cp -a Front-End/files/app "$ANTES/app"
  docker tag "$(docker inspect -f '{{.Image}}' ova_back_end)" learnia-flask:antes
  docker tag "$(docker inspect -f '{{.Image}}' ova_front_end)" learnia-front:antes
  ls "$ANTES/app"; docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' | grep antes
  ;;
ensaio) bash Database/ensaia_migration.sh "${2:?informe a migration}" ;;
imagens)
  sudo docker compose build ova_flask ova_apache 2>&1 | tail -8
  docker compose run --rm --no-deps ova_flask python -c "import waitress, flask, anthropic; print('anthropic', anthropic.__version__)"
  docker run --rm -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:alpine caddy validate --config /etc/caddy/Caddyfile 2>&1 | tail -1
  ;;
migrar)
  docker exec -i ova_db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --default-character-set=utf8mb4 -uroot ova_db' < "${2:?informe a migration}"
  ;;
trocar)
  docker compose up -d --no-deps --no-build ova_flask ova_apache 2>&1 | tail -4
  sleep 10; estado; docker logs --tail 15 ova_back_end 2>&1
  ;;
front)
  docker compose run --rm --no-deps -e FORCE_REACT_BUILD=1 ova_react_build 2>&1 | tail -4
  # O npm do container reescreve o lock; sem desfazer, o próximo git pull para.
  git checkout -- Front-End/react-logic-demo/package-lock.json
  ls Front-End/files/app
  ;;
caddy)
  docker compose --profile cloud up -d --no-deps --force-recreate caddy 2>&1 | tail -2
  sleep 5; estado
  ;;
voltar)
  # A coluna de uma migration nova pode ficar no banco: o código antigo a ignora.
  git checkout "${2:?informe o commit anterior}"
  docker tag learnia-flask:antes "$(docker inspect -f '{{.Config.Image}}' ova_back_end)"
  docker tag learnia-front:antes "$(docker inspect -f '{{.Config.Image}}' ova_front_end)"
  docker compose up -d --no-deps --no-build --force-recreate ova_flask ova_apache
  sudo rsync -a --delete "$ANTES/app/" Front-End/files/app/
  docker compose --profile cloud up -d --no-deps --force-recreate caddy
  ;;
*) sed -n '2,16p' "$0"; exit 1 ;;
esac
echo "== fim: $passo =="

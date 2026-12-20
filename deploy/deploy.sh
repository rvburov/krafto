#!/usr/bin/env bash
# Запускать только после разрешения владельца, от deploy, из установленного /opt/krafto/deploy.
set -Eeuo pipefail
DEPLOY_DIR=/opt/krafto/deploy
EDGE_DIR=/opt/edge
[ "$(id -un)" = deploy ] || { echo 'Запускайте от пользователя deploy.' >&2; exit 1; }
[ "$(cd -- "$(dirname -- "$0")" && pwd -P)" = "$DEPLOY_DIR" ] || { echo 'Сначала установите deployment-файлы через install.sh.' >&2; exit 1; }
cd "$DEPLOY_DIR"
exec 9>.deploy.lock
flock -n 9 || { echo 'Выкладка Krafto уже идёт.' >&2; exit 1; }
compose() { docker compose --env-file .env -p krafto -f compose.yml -f compose.prod.yml "$@"; }
[ -s .env ] || { echo 'Нет deploy/.env с настройками входа.' >&2; exit 1; }
compose config --quiet
if [ "${1:-}" = --refresh-gateway ]; then
  compose up -d --wait --no-deps --force-recreate gateway
  exit 0
fi
[ "$#" = 0 ] || { echo 'Неизвестный аргумент deploy.sh.' >&2; exit 1; }
docker image inspect edge-caddy:latest >/dev/null
docker network inspect caddy-ingress >/dev/null
stage=$(mktemp -d /tmp/krafto-edge.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
chmod 755 "$stage"
cp "$EDGE_DIR"/sites/*.caddy "$stage/"
cp krafto.caddy "$stage/krafto.caddy"
docker run --rm --network none --cpus 0.25 --memory 128m \
  -v "$stage:/etc/caddy/sites:ro" --entrypoint caddy edge-caddy:latest \
  validate --config /etc/caddy/Caddyfile --adapter caddyfile
# The old edge configuration remains active until both containers are ready.
compose up -d --wait --wait-timeout 180
# The private gateway must challenge anonymous requests before the public route is enabled.
reply=$(compose exec -T gateway wget -S -O /dev/null http://127.0.0.1:8080/ 2>&1 || true)
[[ "$reply" == *'401 Unauthorized'* ]] || { echo 'Шлюз не запросил пароль; домен не подключён.' >&2; exit 1; }
if ! cmp -s krafto.caddy "$EDGE_DIR/sites/krafto.caddy"; then
  mkdir -p backups
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  had_site=0
  if [ -f "$EDGE_DIR/sites/krafto.caddy" ]; then
    cp "$EDGE_DIR/sites/krafto.caddy" "backups/krafto.caddy.$stamp"
    had_site=1
  fi
  install -m 644 krafto.caddy "$EDGE_DIR/sites/krafto.caddy"
  if ! docker exec edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; then
    if [ "$had_site" = 1 ]; then
      cp "backups/krafto.caddy.$stamp" "$EDGE_DIR/sites/krafto.caddy"
    else
      rm -- "$EDGE_DIR/sites/krafto.caddy"
    fi
    echo 'Перезагрузка Caddy не удалась, файл сайта восстановлен.' >&2
    exit 1
  fi
fi
# Wait for the public certificate without bypassing certificate verification.
for attempt in {1..30}; do
  status=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 5 \
    --noproxy '*' --resolve krafto.duckdns.org:443:127.0.0.1 https://krafto.duckdns.org/ || true)
  if [ "$status" = 401 ]; then
    echo 'Krafto: HTTPS работает, вход защищён паролем: https://krafto.duckdns.org'
    exit 0
  fi
  sleep 2
done
echo 'Контейнеры запущены, но HTTPS-проверка не прошла. Проверьте логи Krafto и edge; тома не удаляйте.' >&2
exit 1

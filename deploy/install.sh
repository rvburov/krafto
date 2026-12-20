#!/usr/bin/env bash
# Установка и обновление Krafto. Запускать с sudo после согласования.
set -Eeuo pipefail
[ "$(id -u)" = 0 ] || { echo 'Запускайте через sudo после согласования выкладки.' >&2; exit 1; }
source_dir=$(cd -- "$(dirname -- "$0")" && pwd -P)
[ "$source_dir" = /home/user/dev/krafto/deploy ] || { echo 'Источник должен быть ~/dev/krafto/deploy.' >&2; exit 1; }
validate_gateway() {
  local validation_hash
  validation_hash=$(docker run --rm --network none --cpus 0.25 --memory 128m \
    --entrypoint caddy edge-caddy:latest hash-password --plaintext krafto-config-check)
  docker run --rm --network none --cpus 0.25 --memory 128m \
    -e KRAFTO_PUBLIC_ORIGIN=https://krafto.duckdns.org -e KRAFTO_AUTH_USER=validation -e "KRAFTO_AUTH_HASH=$validation_hash" \
    -v "$source_dir/gateway.caddy:/etc/caddy/Krafto.caddy:ro" --entrypoint caddy edge-caddy:latest \
    validate --config /etc/caddy/Krafto.caddy --adapter caddyfile
}
if [ "${1:-}" = --upgrade-code-oss ] && [ "$#" = 1 ]; then
  target=/opt/krafto/deploy
  [ -s "$target/.env" ] && [ -x "$target/deploy.sh" ] || { echo 'Сначала установите Krafto.' >&2; exit 1; }
  cmp -s "$source_dir/compose.prod.yml" "$target/compose.prod.yml"
  cmp -s "$source_dir/krafto.caddy" "$target/krafto.caddy"
  cmp -s "$target/krafto.caddy" /opt/edge/sites/krafto.caddy
  docker image inspect krafto-web:code-oss >/dev/null
  docker image inspect "$(docker inspect --format '{{.Image}}' krafto-app-1)" >/dev/null
  validate_gateway
  exec 8>"$target/.upgrade.lock"
  flock -n 8 || { echo 'Обновление Krafto уже идёт.' >&2; exit 1; }
  stage=$(mktemp -d "$target/.upgrade.XXXXXXXX")
  trap 'rm -r -- "$stage"' EXIT
  backup=$(mktemp -d "$target/backups/code-oss.XXXXXXXX")
  files=(.env compose.yml gateway.caddy deploy.sh)
  cp -p -- "${files[@]/#/$target/}" "$backup/"
  (umask 077; awk '!/^KRAFTO_IMAGE=/ {print} END {print "KRAFTO_IMAGE=krafto-web:code-oss"}' "$target/.env" > "$stage/.env")
  install -m 644 "$source_dir/compose.yml" "$source_dir/gateway.caddy" "$stage/"
  install -m 755 "$source_dir/deploy.sh" "$stage/"
  chown deploy:deploy "${files[@]/#/$stage/}"
  docker compose --project-directory "$target" --env-file "$stage/.env" -p krafto \
    -f "$stage/compose.yml" -f "$target/compose.prod.yml" config --quiet
  printf 'Резервная копия конфигурации Krafto: %s\n' "$backup"
  if (
    for name in "${files[@]}"; do
      mv -fT -- "$stage/$name" "$target/$name" || exit
    done
    sudo -n -u deploy -H "$target/deploy.sh"
  ); then
    exit 0
  fi
  echo 'Выкладка завершилась ошибкой. Восстанавливаю предыдущую конфигурацию.' >&2
  for name in "${files[@]}"; do
    cp -p -- "$backup/$name" "$stage/$name"
    mv -fT -- "$stage/$name" "$target/$name"
  done
  sudo -n -u deploy -H "$target/deploy.sh"
  exit 1
fi
if [ "${1:-}" = --refresh-gateway ]; then
  target=/opt/krafto/deploy
  [ -f "$target/gateway.caddy" ] || { echo 'Сначала установите Krafto.' >&2; exit 1; }
  grep -q '^  service_socket:' "$target/compose.yml" || { echo 'Для нового шлюза сначала установите конфигурацию Code - OSS.' >&2; exit 1; }
  validate_gateway
  backup=$(mktemp /tmp/krafto-gateway.XXXXXXXX)
  trap 'rm -f -- "$backup"' EXIT
  cp "$target/gateway.caddy" "$backup"
  install -m 755 -o deploy -g deploy "$source_dir/deploy.sh" "$target/deploy.sh"
  install -m 644 -o deploy -g deploy "$source_dir/gateway.caddy" "$target/gateway.caddy"
  if ! sudo -u deploy -H "$target/deploy.sh" --refresh-gateway; then
    install -m 644 -o deploy -g deploy "$backup" "$target/gateway.caddy"
    sudo -u deploy -H "$target/deploy.sh" --refresh-gateway
    exit 1
  fi
  exit 0
fi
[ "$#" = 0 ] || { echo 'Неизвестный аргумент install.sh.' >&2; exit 1; }
[ ! -e /opt/krafto ] || { echo '/opt/krafto уже существует; первоначальная установка отменена.' >&2; exit 1; }
[ -s "$source_dir/.env" ] || { echo 'Подготовьте deploy/.env с bcrypt-хешем пароля.' >&2; exit 1; }
docker image inspect krafto-web:code-oss >/dev/null
install -d -m 755 -o deploy -g deploy /opt/krafto /opt/krafto/deploy
for name in compose.yml compose.prod.yml gateway.caddy krafto.caddy README.md; do
  install -m 644 -o deploy -g deploy "$source_dir/$name" "/opt/krafto/deploy/$name"
done
install -m 755 -o deploy -g deploy "$source_dir/deploy.sh" /opt/krafto/deploy/deploy.sh
install -m 600 -o deploy -g deploy "$source_dir/.env" /opt/krafto/deploy/.env
sudo -u deploy -H /opt/krafto/deploy/deploy.sh

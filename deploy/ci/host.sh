#!/usr/bin/env bash
# Run only in this deployment's private staging directory, alongside oss.mjs.
set -euo pipefail
export LC_ALL=C
root=/opt/spatial-memory
stage=$PWD
run=${stage#"$root/.deploy-"}
[[ "$stage" == "$root/.deploy-$run" && "$run" =~ ^[0-9]+-[0-9]+-[0-9a-f]{16}$ ]]

sign() {
  # A stopped app must not prevent a repair deployment.
  (cd "$root" && docker run --rm --network none -i --env-file .env spatial-memory:latest \
    node --input-type=module - "$1" "$run" "$2" < "$stage/oss.mjs")
}

transfer() {
  sign "$1" "$(cat count)" | curl -q --request "$1" --fail --silent --show-error --fail-early \
    --parallel --parallel-max 4 --connect-timeout 10 --max-time 300 --retry 3 --config -
}

cache() {
  mkdir -p image/blobs/sha256
  cat > checksums
  # Read the Docker containerd store via its CLI. No ctr or no cache means
  # a full OCI transfer. Never modify containerd's store directly.
  if ! ctr -n moby content ls -q > available 2>/dev/null; then return 0; fi
  while read -r hash name; do
    [[ "$hash" =~ ^[a-f0-9]{64}$ && "$name" == "blobs/sha256/$hash" ]] || continue
    grep -Fxq "sha256:$hash" available || continue
    if ctr -n moby content get "sha256:$hash" </dev/null > "image/$name"; then
      echo "$name"
    fi
  done < checksums
}

load_image() {
  [[ "$1" =~ ^[a-f0-9]{64}$ && "$2" =~ ^[a-f0-9]{40}$ ]]
  transfer GET
  cat part-??? > delta.tar
  echo "$1  delta.tar" | sha256sum -c -
  tar -xf delta.tar -C image
  (cd image && sha256sum --quiet -c ../checksums)
  if [[ -f image/pgadmin.tar.gz ]]; then docker load -i image/pgadmin.tar.gz; fi
  tar -C image -cf - blobs index.json oci-layout | docker load
  local label
  label=$(docker image inspect "spatial-memory:$2" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
  [[ "$label" == "$2" ]] || { echo "Unexpected image revision" >&2; exit 1; }
}

rollback() {
  trap - ERR
  echo "Restoring previous Compose files and image" >&2
  cp -p "$stage"/previous/{Caddyfile,Caddyfile.domain,Caddyfile.ip,backup.sh,docker-compose.yml} .
  cp -p "$stage"/previous/{servers.json,provision.py} pgadmin/
  docker tag "$previous" spatial-memory:latest
  docker compose up -d --wait --wait-timeout 180
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
  exit 1
}

release() {
  [[ "$1" =~ ^[a-f0-9]{40}$ ]]
  cd "$root"
  test -s .env && test -s pgadmin/private/login-password || { echo "Production not provisioned" >&2; exit 1; }
  local selected=Caddyfile
  if grep -qx 'CADDYFILE=Caddyfile.ip' .env; then selected=Caddyfile.ip; fi
  docker compose --env-file .env -f - config --quiet < "$stage/docker-compose.yml"
  docker compose exec -T caddy caddy validate --adapter caddyfile --config - < "$stage/$selected"
  previous=$(docker inspect "$(docker compose ps -a -q app)" --format '{{.Image}}')
  mkdir "$stage/previous"
  cp -p Caddyfile Caddyfile.domain Caddyfile.ip backup.sh docker-compose.yml pgadmin/{servers.json,provision.py} "$stage/previous/"
  trap rollback ERR
  cp "$stage"/{docker-compose.yml,backup.sh,Caddyfile.ip} .
  cp "$stage"/{servers.json,provision.py} pgadmin/
  cp "$stage/Caddyfile" Caddyfile.domain
  cp "$stage/$selected" Caddyfile
  docker tag "spatial-memory:$1" spatial-memory:latest
  docker compose up -d --wait --wait-timeout 180 --remove-orphans
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
  for service in app model-thumbnail; do
    test "$(docker inspect "$(docker compose ps -q "$service")" --format '{{.Image}}')" = "$(docker image inspect "spatial-memory:$1" --format '{{.Id}}')"
  done
  trap - ERR
  docker compose ps
}

case "$1" in
  cache) cache ;;
  sign) echo "$2" > count; sign PUT "$2" ;;
  load) load_image "$2" "$3" ;;
  release) release "$2" ;;
  cleanup)
    if [[ -f count ]]; then transfer DELETE; fi
    cd "$root"
    find "$stage" -xdev -depth -delete
    ;;
  *) exit 2 ;;
esac

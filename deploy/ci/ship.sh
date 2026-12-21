#!/usr/bin/env bash
# GitHub runner. Send the OCI metadata plus only blobs the server needs.
set -euo pipefail
export LC_ALL=C
umask 077
image=$(realpath "$1")
run="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$(openssl rand -hex 8)"
[[ "$run" =~ ^[0-9]+-[0-9]+-[0-9a-f]{16}$ && "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
stage="/opt/spatial-memory/.deploy-$run"
work=$(mktemp -d "$RUNNER_TEMP/ship.XXXXXXXX")
# ssh builds a remote shell command. Paths and arguments below use only the
# validated run ID, constant subcommands, counts and hex digests.
remote() {
  local command
  printf -v command '%q ' bash host.sh "$@"
  command="cd $stage && $command"
  ssh deploy "$command"
}

ssh deploy mkdir -m 700 "$stage"
scp -q deploy/ci/{host.sh,oss.mjs} deploy/{Caddyfile,Caddyfile.ip,docker-compose.yml,backup.sh} \
  deploy/pgadmin/{servers.json,provision.py} "deploy:$stage/"
trap 'remote cleanup || echo "::warning::Check temporary files for $run"' EXIT

# Cache hits are materialized on the server before upload so GC cannot race
# the release. The final checksum list includes both cache hits and misses.
start=$SECONDS
(cd "$image" && sha256sum index.json oci-layout blobs/sha256/*) > "$work/checksums"
remote cache < "$work/checksums" > "$work/reused"
awk '{ print $2 }' "$work/checksums" | sort > "$work/all"
sort -u -o "$work/reused" "$work/reused"
comm -23 "$work/all" "$work/reused" > "$work/missing"
tar -C "$image" -cf "$work/delta.tar" -T "$work/missing"

# pgAdmin stays on demand. Only ship its image on first provision / version change.
admin=$(awk '/^  pgadmin:$/ {found=1; next} found && $1=="image:" {print $2; exit}' deploy/docker-compose.yml)
[[ "$admin" =~ ^dpage/pgadmin4:[0-9.]+$ ]]
inspect="docker image inspect $admin >/dev/null 2>&1"
if ! ssh deploy "$inspect"; then
  docker pull --platform linux/amd64 "$admin"
  docker save "$admin" | gzip -1 > "$work/pgadmin.tar.gz"
  tar -C "$work" -rf "$work/delta.tar" pgadmin.tar.gz
fi

cd "$work"
split -b 8M -d -a 3 delta.tar part-
parts=(part-*)
digest=$(sha256sum delta.tar | cut -d' ' -f1)
upload=$SECONDS
# Signed URLs go straight to curl's stdin, never into argv, logs or artifacts.
remote sign "${#parts[@]}" | curl -q --fail --silent --show-error --fail-early \
  --parallel --parallel-max 8 --connect-timeout 20 --max-time 600 --retry 3 --config -
download=$SECONDS
remote load "$digest" "$GITHUB_SHA"
ready=$SECONDS
{
  echo "### OCI transfer"
  echo "- Reused $(wc -l < reused) of $(find "$image/blobs/sha256" -type f | wc -l) blobs"
  echo "- OCI bytes $(du -sb "$image" | cut -f1), OSS bytes $(stat -c %s delta.tar), parts ${#parts[@]}"
  echo "- Prepare $((upload-start))s, upload $((download-upload))s, download and verify $((ready-download))s"
} | tee -a "$GITHUB_STEP_SUMMARY"
remote release "$GITHUB_SHA"
echo "- Rollout $((SECONDS-ready))s" | tee -a "$GITHUB_STEP_SUMMARY"

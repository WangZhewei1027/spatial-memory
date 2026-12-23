#!/usr/bin/env bash
# Build the production image on this machine and release it.
#
#   npm run deploy                 # release HEAD, which must be on origin/main
#   npm run deploy -- <commit>     # release another commit from main
#   SKIP_CHECKS=1 npm run deploy   # do not wait for the GitHub checks
#
# The build uses the committed files only. Image layers the server lacks go
# straight to the private Shanghai bucket, the server reads them over the
# internal network, and Cloud Assistant runs deploy/ci/host.sh there. That needs
# the aliyun CLI, no SSH key. The server's .env is read, never replaced.
# Database migrations are NOT run here; the release stops if one is missing.
set -euo pipefail
export LC_ALL=C COPYFILE_DISABLE=1
cd "$(dirname "$0")/.."

region=cn-shanghai
address=${DEPLOY_HOST:-139.196.189.102}
bucket=${BACKUP_BUCKET:-spatial-memory-backups}
root=/opt/spatial-memory
sha=$(git rev-parse --verify "${1:-HEAD}^{commit}")
git fetch -q origin main
git merge-base --is-ancestor "$sha" origin/main || { echo "Push $sha to main first" >&2; exit 1; }

run="$(date +%s)-1-$(openssl rand -hex 8)"
[[ "$run" =~ ^[0-9]+-1-[0-9a-f]{16}$ && "$sha" =~ ^[0-9a-f]{40}$ ]]
stage="$root/.deploy-$run"
objects="oss://$bucket/ops/deploy/$run"
work=$(mktemp -d "${TMPDIR:-/tmp}/web-release.XXXXXXXX")
staged= uploaded= busy=

oss() {
  local command=$1; shift
  aliyun oss "$command" "$@" --region "$region" --endpoint "oss-$region.aliyuncs.com"
}

field() {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));process.stdout.write(String(v??""))})' "$1"
}

# Run the script on stdin on the server and print its output. A failed status
# request is retried: the server keeps working whether or not we can see it.
host() {
  local limit=$1 id reply status deadline
  busy=1
  id=$(aliyun swas-open RunCommand --RegionId "$region" --InstanceId "$instance" --Name web-release \
    --Type RunShellScript --Timeout "$limit" --CommandContent "$(cat)" | field InvokeId)
  [[ -n "$id" ]] || { busy=; return 1; }
  deadline=$((SECONDS + limit + 60))
  while ((SECONDS < deadline)); do
    sleep 2
    reply=$(aliyun swas-open DescribeInvocationResult --RegionId "$region" --InstanceId "$instance" \
      --InvokeId "$id" 2>/dev/null) || continue
    status=$(field InvocationResult.InvocationStatus <<< "$reply") || continue
    case "$status" in
      "" | Pending | Running) continue ;;
    esac
    busy=
    field InvocationResult.Output <<< "$reply" | base64 -d
    [[ "$status" == Success && "$(field InvocationResult.ExitCode <<< "$reply")" == 0 ]]
    return
  done
  echo "No result from Cloud Assistant command $id" >&2
  return 1
}

finish() {
  local code=$?
  trap - EXIT
  if [[ -n "$busy" ]]; then
    echo "Stopped while the server was working. Check $stage and $objects/ before the next release." >&2
  else
    if [[ -n "$staged" ]]; then
      host 60 <<< "[ ! -d $stage ] || { cd $stage && rm -f count && bash host.sh cleanup; }" || echo "Check $stage on the server" >&2
    fi
    if [[ -n "$uploaded" ]]; then
      oss rm "$objects/" --recursive --force > /dev/null || echo "Check $objects/" >&2
    fi
  fi
  rm -rf "$work"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT TERM

echo "▶ checking the server and its database migrations (read-only)"
instance=$(aliyun swas-open ListInstances --RegionId "$region" --PublicIpAddresses "[\"$address\"]" | field Instances.0.InstanceId)
[[ -n "$instance" ]] || { echo "No server at $address in this account" >&2; exit 1; }
git archive "$sha" -- . ':(exclude)public/js/viewer/terra_b3dms' | (mkdir "$work/src" && tar -xf - -C "$work/src")
check=$(node "$work/src/scripts/db/deployment-check.mjs" | base64 | tr -d '\n')
host 60 > "$work/settings" <<SH || { cat "$work/settings" >&2; exit 1; }
set -eu
cd $root
echo $check | base64 -d | docker compose exec -T db psql -X -q -v ON_ERROR_STOP=1 -U spatial_memory -d spatial_memory
grep -E '^NEXT_PUBLIC_(SITE_URL|MEDIA_BASE_URL|TIANDITU_KEY)=' .env
SH
site=$(sed -n 's/^NEXT_PUBLIC_SITE_URL=//p' "$work/settings")
[[ "$site" == https://* ]] || { echo "NEXT_PUBLIC_SITE_URL is missing on the server" >&2; exit 1; }
arguments=(--build-arg "APP_RELEASE=$sha")
while IFS= read -r line; do
  [[ "$line" == NEXT_PUBLIC_* ]] && arguments+=(--build-arg "$line")
done < "$work/settings"

echo "▶ building $sha (linux/amd64)"
docker buildx build --platform linux/amd64 --provenance=false \
  --label "org.opencontainers.image.revision=$sha" -t "spatial-memory:$sha" "${arguments[@]}" \
  --output "type=oci,tar=false,dest=$work/image,compression=gzip" "$work/src"

if [[ -z "${SKIP_CHECKS:-}" ]]; then
  echo "▶ waiting for the GitHub checks"
  deadline=$((SECONDS + 1800)) seen=
  while :; do
    checks=$(gh api "repos/{owner}/{repo}/commits/$sha/check-runs" \
      -q '.check_runs[]|select(.name|test("(^|/ )(validate|database-migrations)$"))|.conclusion // "pending"') || checks=pending
    if [[ -n "$checks" ]]; then seen=1; fi
    if grep . <<< "$checks" | grep -Eqv '^(success|pending)$'; then echo "Checks failed for $sha" >&2; exit 1; fi
    if [[ $(grep -c '^success$' <<< "$checks") -ge 2 ]] && ! grep -q pending <<< "$checks"; then break; fi
    if [[ -z "$seen" ]] && ((SECONDS > deadline - 1740)); then
      echo "GitHub has no checks for $sha ([skip ci]?). Use SKIP_CHECKS=1 to release it anyway." >&2; exit 1
    fi
    ((SECONDS < deadline)) || { echo "Checks did not finish" >&2; exit 1; }
    sleep 15
  done
fi

echo "▶ comparing layers with the server"
mkdir "$work/setup" "$work/parts"
cp "$work"/src/deploy/ci/{host.sh,oss.mjs} "$work"/src/deploy/{Caddyfile,Caddyfile.ip,docker-compose.yml,backup.sh} \
  "$work"/src/deploy/pgadmin/{servers.json,provision.py} "$work/setup/"
(cd "$work/image" && sha256sum index.json oci-layout blobs/sha256/*) > "$work/setup/sums"
tar --format ustar -czf "$work/setup.tgz" -C "$work/setup" .
uploaded=1
oss cp "$work/setup.tgz" "$objects/setup.tgz" --force > /dev/null
link=$(aliyun oss sign "$objects/setup.tgz" --timeout 600 --region "$region" --endpoint "oss-$region-internal.aliyuncs.com" | grep -m1 '^http')
admin=$(awk '/^  pgadmin:$/ {found=1; next} found && $1=="image:" {print $2; exit}' "$work/src/deploy/docker-compose.yml")
[[ "$admin" =~ ^dpage/pgadmin4:[0-9.]+$ ]]
staged=1
host 300 > "$work/reply" <<SH || { cat "$work/reply" >&2; exit 1; }
set -eu
cd $root
for other in .deploy-*-*-????????????????; do
  [ ! -d "\$other" ] || { echo "Another release is running or left \$other"; exit 1; }
done
mkdir -m 700 $stage
cd $stage
curl -q -fsS --max-time 60 -o setup.tgz '$link'
echo "$(sha256sum "$work/setup.tgz" | cut -d' ' -f1)  setup.tgz" | sha256sum --quiet -c -
tar -xzf setup.tgz --no-same-owner
rm setup.tgz
docker image inspect $admin > /dev/null 2>&1 || echo pgadmin-missing
bash host.sh cache < sums
SH
awk '{ print $2 }' "$work/setup/sums" | sort > "$work/all"
grep -E '^blobs/sha256/[a-f0-9]{64}$' "$work/reply" | sort -u > "$work/reused" || true
comm -23 "$work/all" "$work/reused" > "$work/missing"
tar --format ustar -cf "$work/delta.tar" -C "$work/image" -T "$work/missing"
if grep -qx pgadmin-missing "$work/reply"; then
  docker pull --platform linux/amd64 "$admin"
  docker save "$admin" | gzip -1 > "$work/pgadmin.tar.gz"
  tar --format ustar -rf "$work/delta.tar" -C "$work" pgadmin.tar.gz
fi

(cd "$work/parts" && split -b 8M -d -a 3 "$work/delta.tar" part-)
count=$(find "$work/parts" -type f | wc -l | tr -d ' ')
((count <= 128)) || { echo "The transfer exceeds 1 GiB" >&2; exit 1; }
echo "▶ uploading $(du -m "$work/delta.tar" | cut -f1) MB in $count parts, $(wc -l < "$work/reused" | tr -d ' ') of $(wc -l < "$work/all" | tr -d ' ') files reused"
start=$SECONDS
oss cp "$work/parts/" "$objects/" --recursive --force --disable-ignore-error --jobs 8 \
  --checkpoint-dir "$work/checkpoint" --output-dir "$work/report" > /dev/null
echo "  uploaded in $((SECONDS - start))s"

echo "▶ importing the image on the server"
start=$SECONDS
host 900 <<< "cd $stage && echo $count > count && bash host.sh load $(sha256sum "$work/delta.tar" | cut -d' ' -f1) $sha 2>&1 | tail -20; test \"\$(docker image inspect spatial-memory:$sha --format '{{index .Config.Labels \"org.opencontainers.image.revision\"}}')\" = $sha"
echo "  imported in $((SECONDS - start))s"

echo "▶ switching containers"
host 600 <<< "cd $stage && bash host.sh release $sha > release.log 2>&1; code=\$?; tail -20 release.log; exit \$code"

for _ in {1..12}; do
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "$site/" || true)
  [[ "$code" == 200 ]] && { echo "✔ $site runs $sha"; exit 0; }
  sleep 10
done
echo "$site answered $code" >&2
exit 1

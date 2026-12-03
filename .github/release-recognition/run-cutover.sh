#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export LC_ALL=C
files=$(realpath "${1:?release directory required}")
[[ ${RELEASE_SHA:?missing release SHA} =~ ^[0-9a-f]{40}$ ]]
cd /opt/spatial-memory
install -d -m 700 backups/adr0003-runs
exec 9>backups/adr0003-runs/cutover.lock
flock -n 9 || { echo 'Another ADR 0003 cutover owns the server lock'; exit 1; }
run=$(mktemp -d "$PWD/backups/adr0003-runs/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXXXX")
exec 3>&1 >"$run/cutover.log" 2>&1
say() { printf '%s\n' "$*" >&3; printf '%s\n' "$*"; }
say "Private cutover evidence: $run"
prod=spatial_memory
replica="sm_adr0003_$$"
m2=20261203000000_anchor_owned_locations.sql
m3=20261203120000_mount_team_recognition_targets.sql
image="spatial-memory:$RELEASE_SHA"
previous='' stopped=0 replica_owned=0 old_eligible=0
runner_name="sm-adr0003-migrator-${run##*/}"
runner_active=0
db() { docker compose exec -T db psql --no-psqlrc -XAtq -v ON_ERROR_STOP=1 -U spatial_memory -d "$1" "${@:2}"; }
ledger_state() {
  db "$1" -c "select (exists(select 1 from public.schema_migrations where name='$m2'))::int,
    (exists(select 1 from public.schema_migrations where name='$m3'))::int"
}
old_schema_safe() {
  [[ "$(db "$prod" -c "select not exists(select 1 from public.schema_migrations where name in ('$m2','$m3'))
    and not exists(select 1 from information_schema.columns where table_schema='public' and table_name='asset' and column_name='location')
    and to_regclass('migration_archive.anchor_location_source') is null
    and to_regclass('migration_archive.anchor_association_source') is null")" == t ]]
}
finish() {
  local rc=$?
  trap - EXIT HUP INT TERM
  set +e
  if (( runner_active )); then docker rm -f "$runner_name" >/dev/null 2>&1; fi
  if (( rc != 0 && stopped )); then
    if (( old_eligible )) && [[ -n "$previous" ]] && old_schema_safe; then
      if docker image tag "$previous" spatial-memory:latest &&
          docker compose up -d --no-deps --wait --wait-timeout 150 app; then
        say 'Original schema confirmed. Previous Web image restored.'
      else
        say 'Previous Web service did not recover. Manual recovery required.'
      fi
    else
      docker compose stop app
      say 'Cutover did not complete. The site is in maintenance. Do not start the previous image against this schema.'
    fi
  fi
  if (( replica_owned )); then
    docker compose exec -T db dropdb --if-exists -U spatial_memory "$replica" || say "Rehearsal database cleanup needed: $replica"
  fi
  if (( rc != 0 )); then say "Cutover failed. Private logs, backup paths, checksums and previous image: $run"; fi
  exit "$rc"
}
trap 'say "Cutover check failed at line $LINENO (status $?)"' ERR
trap finish EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
[[ -s "$files/gate.sql" && -s "$files/migrate/migrate.cjs" && -s "$files/migrate/migrate-target.cjs" ]]
for migration in "$m2" "$m3"; do test -s "$files/migrate/db/migrations/$migration"; done
find "$files/migrate/db/migrations" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | sort > "$run/required.txt"
ledger_check() {
  local state
  db "$1" -c 'select name from public.schema_migrations order by name collate "C"' > "$run/$1.installed.txt"
  comm -13 "$run/required.txt" "$run/$1.installed.txt" > "$run/$1.unknown.txt"
  # The historical ledger includes schema.sql and may contain earlier bootstrap records.
  # Only newer dated migrations indicate a possible downgrade.
  if awk -v latest="$m3" '/^[0-9]/ && $0 > latest { found=1 } END { exit !found }' "$run/$1.unknown.txt"; then
    say 'A newer migration is installed. Inspect the private ledger before deploying.'; return 1
  fi
  comm -23 "$run/required.txt" "$run/$1.installed.txt" > "$run/$1.pending.txt"
  while IFS= read -r migration; do
    [[ "$migration" == "$m2" || "$migration" == "$m3" ]] || { say 'Unrelated pending migrations. Inspect the private ledger.'; return 1; }
  done < "$run/$1.pending.txt"
  state=$(ledger_state "$1")
  [[ "$state" == '0|0' || "$state" == '1|0' || "$state" == '1|1' ]]
}
backup_to() {
  local phase=$1 path
  bash ./backup.sh </dev/null > "$run/$phase.backup-log" 2>&1
  path=$(sed -n 's/^backup ok: \([^ ]*\) .*/\1/p' "$run/$phase.backup-log" | tail -1)
  [[ "$path" =~ ^backups/spatial-memory-[0-9]{8}-[0-9]{6}\.dump$ && -s "$path" ]]
  # Keep a private hard link beyond the ordinary local three-day pruning window.
  ln "$path" "$run/$phase.dump"
  sha256sum "$run/$phase.dump" > "$run/$phase.sha256"
  sha256sum -c "$run/$phase.sha256"
  docker compose exec -T db pg_restore --list < "$run/$phase.dump" > "$run/$phase.toc"
  [[ -s "$run/$phase.toc" ]]
  say "Private backup verified: $run/$phase.dump"
}
# Predict the exact ADR3 impact after ADR2's (workspace,target) deduplication.
# Records are private; only counts are emitted on the workflow console.
impact() {
  local target=$1 out=$2
  db "$target" > "$out" <<'SQL'
with associations as (
  select p.*, a.name as target_name, row_number() over (
    partition by p.workspace_id,p.asset_id
    order by (p.status='active') desc,p.updated_at desc,p.id) as priority
  from placement p join asset a on a.id=p.asset_id
  where a.file_type='anchor' and p.status<>'archived'
), records(kind,id,detail) as (
  select 'association',p.id,
    jsonb_build_object('workspace',p.workspace_id,'target',p.asset_id,'preStatus',p.status,
      'mapOnlyName',case when p.name is distinct from p.target_name then p.name end) from associations p where priority=1
  union all
  select 'pause',c.id,jsonb_build_object('workspace',c.workspace_id,'target',c.anchor_id)
  from placement c join workspace w on w.id=c.workspace_id
  where c.status='active' and c.anchor_id is not null and w.miniapp_config->>'retrieval_mode'<>'gps'
    and not exists(select 1 from associations x where x.id=c.id and x.priority>1)
    and not exists(select 1 from associations x where x.workspace_id=c.workspace_id and x.asset_id=c.anchor_id and x.status='active')
)
select kind,id,detail from records order by kind,id;
SQL
}
private_conflicts() {
  # This query is sourced from ADR2; the official migration independently enforces it.
  sed -n '/^-- BEGIN ANCHOR LOCATION CONFLICT QUERY$/,/^-- END ANCHOR LOCATION CONFLICT QUERY$/p' "$files/migrate/db/migrations/$m2" > "$run/conflicts.sql"
  grep -q '^select ' "$run/conflicts.sql"
  db "$1" < "$run/conflicts.sql" > "$run/$2.location-conflicts"
}
gate() {
  db "$1" < "$files/gate.sql"
  [[ "$(ledger_state "$1")" == '1|1' ]]
  [[ "$(db "$1" -c "select
    exists(select 1 from information_schema.columns where table_schema='public' and table_name='asset' and column_name='location')
    and exists(select 1 from pg_index where indexrelid=to_regclass('public.asset_location_gix') and indisvalid)
    and to_regclass('migration_archive.anchor_location_source') is not null
    and to_regclass('migration_archive.anchor_association_source') is not null
    and not exists(select 1 from placement p join asset a on a.id=p.asset_id where a.file_type='anchor' and (p.status<>'archived' or p.location is not null))")" == t ]]
}
verify_impact() {
  local target=$1 phase=$2
  db "$target" > "$run/$phase.actual" <<'SQL'
with src as (
  select row_data as p from migration_archive.anchor_association_source where source_table='placement'
), records(kind,id,detail) as (
  select 'association',(p->>'id')::uuid,
    jsonb_build_object('workspace',p->>'workspace_id','target',p->>'asset_id','preStatus',p->>'status',
      'mapOnlyName',case when p->>'name' is distinct from a.name then p->>'name' end)
  from src join asset a on a.id=(p->>'asset_id')::uuid where p->>'status'<>'archived'
  union all
  select 'pause',p.id,jsonb_build_object('workspace',p.workspace_id,'target',p.anchor_id)
  from migration_archive.anchor_association_source s join placement p on p.id=s.source_key::uuid
  where s.source_table='paused_content' and (p.status='paused' or (p.status='archived' and exists(select 1 from src where src.p->>'id'=p.id::text)))
)
select kind,id,detail from records order by kind,id;
SQL
  cmp -s "$run/$phase.impact" "$run/$phase.actual"
}
run_migrations() {
  local target=$1 phase=$2 initial=$3
  if [[ "$initial" != '1|1' ]]; then
    runner_active=1
    docker compose run --name "$runner_name" --rm --no-deps -T -e PGOPTIONS='-c lock_timeout=10s' -v "$files/migrate:/release:ro" -w /release --entrypoint node app /release/migrate-target.cjs "$target" </dev/null
    runner_active=0
  fi
  gate "$target"
  if [[ "$initial" != '1|1' ]]; then verify_impact "$target" "$phase"; fi
}
target_image=$(docker image inspect --format '{{.Id}}' "$image")
ledger_check "$prod"
initial=$(ledger_state "$prod")
app_id=$(docker compose ps -aq app)
if [[ -n "$app_id" ]]; then previous=$(docker inspect --format '{{.Image}}' "$app_id"); fi
if [[ -n "$previous" ]]; then
  docker image tag "$previous" "spatial-memory:before-adr0003-${run##*/}"
  printf '%s\n' "$previous" > "$run/previous-image.txt"
fi
if [[ "$initial" == '1|1' && "$target_image" == "$previous" ]] &&
    [[ "$(docker inspect --format '{{.State.Status}}/{{.State.Health.Status}}' "$app_id")" == running/healthy ]]; then
  stopped=1
  gate "$prod"
  stopped=0
  say 'Release is already healthy and both production migrations pass the gate.'
  exit 0
fi
if [[ "$initial" == '0|0' && -n "$previous" ]] && old_schema_safe &&
    [[ "$(docker inspect --format '{{.State.Status}}/{{.State.Health.Status}}' "$app_id")" == running/healthy ]]; then
  old_eligible=1
fi
if [[ "$initial" == '1|0' || ( "$initial" == '1|1' && -n "$previous" && "$target_image" != "$previous" ) ]]; then
  # A retry may start with only ADR2 committed. Never serve the legacy Web in this state.
  stopped=1
  docker compose stop app
fi
backup_to rehearsal
docker compose exec -T db createdb -U spatial_memory --template=template0 "$replica"
replica_owned=1
docker compose exec -T db pg_restore --exit-on-error --no-owner --no-acl -U spatial_memory -d "$replica" < "$run/rehearsal.dump"
ledger_check "$replica"
[[ "$(ledger_state "$replica")" == "$initial" ]]
if [[ "$initial" == '0|0' ]]; then private_conflicts "$replica" rehearsal; fi
impact "$replica" "$run/rehearsal.impact"
run_migrations "$replica" rehearsal "$initial"
say "Restored rehearsal passed. Associations to archive: $(grep -c '^association|' "$run/rehearsal.impact" || true). Content placements to pause: $(grep -c '^pause|' "$run/rehearsal.impact" || true)."
stopped=1
docker compose stop app
backup_to production
ledger_check "$prod"
[[ "$(ledger_state "$prod")" == "$initial" ]]
if [[ "$initial" == '0|0' ]]; then private_conflicts "$prod" production; fi
impact "$prod" "$run/production.impact"
cmp -s "$run/rehearsal.impact" "$run/production.impact" || { say 'Production impact changed since rehearsal. See the two private reports.'; exit 1; }
run_migrations "$prod" production "$initial"
docker image tag "$image" spatial-memory:latest
docker compose up -d --no-deps --wait --wait-timeout 180 app
app_id=$(docker compose ps -q app)
[[ "$(docker inspect --format '{{.Image}}' "$app_id")" == "$target_image" ]]
[[ "$(docker inspect --format '{{.State.Status}}/{{.State.Health.Status}}' "$app_id")" == running/healthy ]]
stopped=0
say "Both production migration gates passed. Healthy Web image: $RELEASE_SHA"

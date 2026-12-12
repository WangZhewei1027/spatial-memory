create table public.vps_map_version (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organization(id) on delete cascade,
  map_id uuid not null,
  revision integer not null check (revision > 0),
  name text not null,
  storage_prefix text not null unique,
  source_bytes integer not null check (source_bytes between 1 and 1073741824),
  calibration jsonb not null,
  point_count integer check (point_count > 0),
  image_count integer check (image_count > 0),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  unique (organization_id, map_id, revision),
  unique (organization_id, id),
  check ((ready_at is null and point_count is null and image_count is null)
      or (ready_at is not null and point_count is not null and image_count is not null))
);

alter table public.scene add column vps_map_version_id uuid;
alter table public.scene add constraint scene_team_vps_map_version_fk
  foreign key (organization_id, vps_map_version_id)
  references public.vps_map_version (organization_id, id);
create index scene_vps_map_version_idx on public.scene(vps_map_version_id)
  where vps_map_version_id is not null;

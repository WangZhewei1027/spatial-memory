-- A map can be built in the cloud from one uploaded video. The build function
-- writes its progress next to the map files; build_status keeps the last
-- document the website read. A map built on one's own computer arrives as its
-- two final files ('files'). ZIP imports keep working and stay 'colmap-zip'.
alter table public.vps_map_version
  add column source_kind text not null default 'colmap-zip'
    check (source_kind in ('colmap-zip', 'video', 'files')),
  add column source_name text,
  add column build_settings jsonb,
  add column build_started_at timestamptz,
  add column build_status jsonb,
  add column failed_at timestamptz,
  drop constraint vps_map_version_source_bytes_check,
  add constraint vps_map_version_source_bytes_check check (source_bytes between 1 and 2147483647),
  add constraint vps_map_version_video_source check (source_kind <> 'video' or source_name is not null),
  add constraint vps_map_version_outcome check (failed_at is null or ready_at is null);

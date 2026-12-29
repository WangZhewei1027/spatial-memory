-- Keep the original video length in bytes, including uploads above the signed 32-bit range.
-- Only a video can use multipart upload. The upload ID never comes from the browser.
alter table public.vps_map_version
  drop constraint vps_map_version_source_bytes_check,
  alter column source_bytes type bigint,
  add column video_upload_id text,
  add constraint vps_map_version_source_bytes_check check (
    source_bytes between 1 and case when source_kind = 'video' then 20000000000 else 2147483647 end
  ),
  add constraint vps_map_version_video_upload_id_check check (video_upload_id is null or source_kind = 'video');

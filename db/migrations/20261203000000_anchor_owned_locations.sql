-- A recognition target owns one coordinate; a map association only enables or pauses it (ADR 0002).
-- Run the read-only scripts/db/anchor-location-preflight.ts before the coordinated application cutover.
lock table asset, placement in access exclusive mode;

create temporary table anchor_location_conflicts on commit drop as
-- BEGIN ANCHOR LOCATION CONFLICT QUERY
-- Non-archived placement coordinates of one target must agree within 20 m, far
-- below the 75 m minimum candidate radius; anything wider needs a team decision.
with sources as (
  select a.organization_id,a.id anchor_id,p.id placement_id,p.workspace_id,p.status,p.location
  from asset a join placement p on p.asset_id=a.id
  where a.file_type='anchor' and p.status<>'archived' and p.location is not null
), spread as (
  select s.anchor_id,max(st_distance(s.location::geography,o.location::geography)) max_distance_meters
  from sources s join sources o on o.anchor_id=s.anchor_id and o.placement_id>s.placement_id
  group by s.anchor_id
)
select s.organization_id,s.anchor_id,round(d.max_distance_meters::numeric,1) max_distance_meters,
  jsonb_agg(jsonb_build_object('placementId',s.placement_id,'workspaceId',s.workspace_id,'status',s.status,
    'longitude',st_x(s.location),'latitude',st_y(s.location)) order by s.placement_id) sources
from sources s join spread d on d.anchor_id=s.anchor_id
where d.max_distance_meters>20
group by s.organization_id,s.anchor_id,d.max_distance_meters
-- END ANCHOR LOCATION CONFLICT QUERY
;

do $$
declare conflict_count integer; samples text;
begin
  select count(*) into conflict_count from anchor_location_conflicts;
  if conflict_count>0 then
    select string_agg('anchor='||anchor_id::text||' spread='||max_distance_meters::text||'m', '; ')
      into samples from (select * from anchor_location_conflicts order by anchor_id limit 10) first_conflicts;
    raise exception 'Recognition-target locations migration blocked: % targets have placements more than 20 m apart. Run scripts/db/anchor-location-preflight.ts --output /private/path/anchor-locations.json', conflict_count
      using detail=samples,
            hint='Keep one coordinate per target, or duplicate the target in the library for each spot and remount its content.';
  end if;
end $$;

-- Exact source rows of every recognition-target placement, for review and rollback.
create table migration_archive.anchor_location_source (
  source_table text not null,
  source_key text not null,
  row_data jsonb not null,
  captured_at timestamptz not null default now(),
  primary key(source_table,source_key)
);
insert into migration_archive.anchor_location_source(source_table,source_key,row_data)
  select 'placement',p.id::text,to_jsonb(p) from placement p join asset a on a.id=p.asset_id where a.file_type='anchor';

alter table asset add column location geometry(Point,4326),
  add constraint asset_location_anchor check (location is null or file_type='anchor'),
  add constraint asset_location_valid check (location is null or (st_x(location) between -180 and 180 and st_y(location) between -90 and 90));
create index asset_location_gix on asset using gist((location::geography)) where location is not null;

-- updated_at keys a target's reference_version. Moving a target is not a content
-- edit, so an update that changes only its coordinate (and lock) keeps updated_at
-- and the mini-program's cached descriptors stay valid. Every other update still
-- refreshes it, as before.
create or replace function public.set_asset_updated_at() returns trigger
    language plpgsql
    set search_path to ''
    as $$
declare
  before jsonb := to_jsonb(old) - array['lock_version','updated_at'];
  after jsonb := to_jsonb(new) - array['lock_version','updated_at'];
begin
  if after - 'location' = before - 'location' and after->'location' is distinct from before->'location' then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- After the conflict check the non-archived coordinates agree, so the most recently
-- updated active placement represents them. A target only placed in archived
-- placements keeps the most recently updated of those rather than losing its spot.
update asset a set location=(
  select p.location from placement p
  where p.asset_id=a.id and p.location is not null
  order by (p.status='archived'),(p.status='active') desc,p.updated_at desc,p.id limit 1)
where a.file_type='anchor' and exists(select 1 from placement p where p.asset_id=a.id and p.location is not null);

-- One association per map and target: keep the active one (then the most recent).
with ranked as (
  select p.id,row_number() over (partition by p.workspace_id,p.asset_id
    order by (p.status='active') desc,p.updated_at desc,p.id) position
  from placement p join asset a on a.id=p.asset_id
  where a.file_type='anchor' and p.status<>'archived'
)
update placement p set status='archived',lock_version=p.lock_version+1,updated_at=now()
from ranked r where r.id=p.id and r.position>1;

-- Associations keep their IDs, names, statuses, tags and mounted content; only the coordinate moves.
update placement p set location=null,altitude=null,lock_version=p.lock_version+1,updated_at=now()
from asset a where a.id=p.asset_id and a.file_type='anchor' and (p.location is not null or p.altitude is not null);

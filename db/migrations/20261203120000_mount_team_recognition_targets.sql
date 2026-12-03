-- Content mounts any team recognition target directly; map associations are retired (ADR 0003).
-- The read-only scripts/db/anchor-association-preflight.ts lists what this upgrade pauses and drops.
lock table workspace, placement, placement_tag in exclusive mode;

create temporary table hidden_mounted_content on commit drop as
-- BEGIN HIDDEN MOUNTED CONTENT QUERY
-- Active content mounted on a target without an enabled association in its map is
-- not shown by recognition today. Once a mount alone makes a target recognizable it
-- would appear, so it is paused instead. GPS maps show mounted content at its own
-- coordinate whatever the association, so they are left alone.
select c.organization_id,c.workspace_id,c.id placement_id,c.anchor_id,
  coalesce((select p.status from placement p
    where p.workspace_id=c.workspace_id and p.asset_id=c.anchor_id and p.status<>'archived'
    order by p.updated_at desc,p.id limit 1),'none') association_status
from placement c join workspace w on w.id=c.workspace_id
where c.status='active' and c.anchor_id is not null
  and w.miniapp_config->>'retrieval_mode'<>'gps'
  and not exists(select 1 from placement p
    where p.workspace_id=c.workspace_id and p.asset_id=c.anchor_id and p.status='active')
-- END HIDDEN MOUNTED CONTENT QUERY
;

-- Exact source rows of every association, its tags and every paused content
-- placement, for review and rollback.
create table migration_archive.anchor_association_source (
  source_table text not null,
  source_key text not null,
  row_data jsonb not null,
  captured_at timestamptz not null default now(),
  primary key(source_table,source_key)
);
insert into migration_archive.anchor_association_source(source_table,source_key,row_data)
  select 'placement',p.id::text,to_jsonb(p) from placement p join asset a on a.id=p.asset_id where a.file_type='anchor';
insert into migration_archive.anchor_association_source(source_table,source_key,row_data)
  select 'placement_tag',t.placement_id::text||':'||t.tag_id::text,to_jsonb(t)
  from placement_tag t join placement p on p.id=t.placement_id join asset a on a.id=p.asset_id where a.file_type='anchor';
insert into migration_archive.anchor_association_source(source_table,source_key,row_data)
  select 'paused_content',p.id::text,to_jsonb(p) from placement p join hidden_mounted_content h on h.placement_id=p.id;

update placement p set status='paused',lock_version=p.lock_version+1,updated_at=now()
from hidden_mounted_content h where h.placement_id=p.id;

-- Associations keep their IDs for history but are no longer listed, edited or restored.
update placement p set status='archived',lock_version=p.lock_version+1,updated_at=now()
from asset a where a.id=p.asset_id and a.file_type='anchor' and p.status<>'archived';

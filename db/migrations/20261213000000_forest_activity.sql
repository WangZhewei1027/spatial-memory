-- Organizers own sites. Anonymous members and all interactions belong to a single placement.
alter table activity drop constraint activity_type_check,
  add constraint activity_type_check check (type in ('shop_checkin', 'danmaku', 'forest'));
alter table activity_point
  add column forest jsonb check (jsonb_typeof(forest) = 'object'),
  add column starter_id uuid unique,
  add column starter_planted_at timestamptz,
  add constraint forest_starter_identity check (
    (starter_id is null) = (starter_planted_at is null)
    and (starter_id is not null) = coalesce(jsonb_typeof(forest->'starter') = 'object', false)
  );

create table forest_member (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references activity_placement(id) on delete cascade,
  participant_hash text not null,
  code text not null, color text not null, shape text not null,
  present_until timestamptz, present_point_id uuid,
  seeds integer not null check (seeds >= 0),
  inventory jsonb not null default '{}' check (jsonb_typeof(inventory)='object'),
  pending_seeds integer not null default 0 check (pending_seeds >= 0),
  progress integer not null default 0 check (progress >= 0),
  credits integer not null default 0 check (credits >= 0),
  unique (placement_id, participant_hash), unique (id, placement_id)
);

-- Tree targets can be either a site's current starter or a participant-created
-- tree. Resolve both within the locked placement before accepting any action.
create table forest_entry (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null, organization_id uuid not null,
  placement_id uuid not null, point_id uuid, author_id uuid not null,
  kind text not null check (kind in ('tree','leaf','proposal')),
  status text not null default 'visible',
  content text not null check (length(btrim(content)) between 1 and 500),
  species text check (species in ('memory','question','chronicle','dialogue','ceremony','route')),
  parent_id uuid, tree_id uuid, hook text, branch text,
  partner_id uuid, invited_id uuid,
  nutrient_at timestamptz, open_at timestamptz,
  onsite boolean not null default false, answer boolean not null default false,
  media_mime text, media bytea,
  longitude double precision, latitude double precision,
  created_at timestamptz not null default clock_timestamp(),
  lock_version integer not null default 1,
  foreign key (placement_id,activity_id,organization_id) references activity_placement(id,activity_id,organization_id) on delete cascade,
  foreign key (point_id,activity_id,organization_id) references activity_point(id,activity_id,organization_id) on delete restrict,
  foreign key (author_id,placement_id) references forest_member(id,placement_id) on delete cascade,
  foreign key (partner_id,placement_id) references forest_member(id,placement_id),
  foreign key (invited_id,placement_id) references forest_member(id,placement_id),
  check ((kind='proposal' and status in ('pending','approved','rejected') and longitude is not null and latitude is not null)
    or (kind in ('tree','leaf') and status in ('visible','hidden') and point_id is not null)),
  check ((kind='leaf') = (tree_id is not null)),
  check ((kind='tree') = (species is not null)),
  check ((media is null and media_mime is null) or
    (kind='leaf' and media_mime is not null and media is not null and octet_length(media) between 1 and 1048576))
);
create index forest_entry_activity_idx on forest_entry(activity_id,created_at desc);
create index forest_entry_placement_idx on forest_entry(placement_id,status,point_id);
create index forest_entry_leaf_idx on forest_entry(placement_id,tree_id,author_id,created_at);

-- One row per accepted command. Never store raw GPS fixes, device IDs or media in the retry log.
create table forest_action (
  placement_id uuid not null, member_id uuid not null,
  idempotency_key text not null, request_hash text not null,
  action text not null, tree_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  primary key (placement_id,member_id,idempotency_key),
  foreign key (member_id,placement_id) references forest_member(id,placement_id) on delete cascade
);
create index forest_action_tree_idx on forest_action(placement_id,tree_id,action,created_at);

-- Retire the seed economy and tree lineage. No membership, tree, message,
-- location, shared care, or action record is deleted.
update public.activity
set config = config - 'initialSeeds' - 'repliesPerSeed',
    lock_version = lock_version + 1, updated_at = now()
where type = 'forest' and config ?| array['initialSeeds', 'repliesPerSeed'];

alter table public.forest_member
  drop column seeds,
  drop column inventory,
  drop column pending_seeds,
  drop column progress,
  drop column credits;

-- tree_id still associates each message with its original tree.
alter table public.forest_entry drop column parent_id;

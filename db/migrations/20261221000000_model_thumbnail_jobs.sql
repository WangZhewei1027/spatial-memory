-- One durable job per committed, managed model without a cover. Historical
-- exceptions stay out of the queue. Replacing a primary changes job_id.
create table public.model_thumbnail_job (
  asset_id uuid primary key references public.asset(id) on delete cascade,
  job_id uuid not null default gen_random_uuid(),
  storage_key text not null,
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  last_error text
);
create index model_thumbnail_job_ready on public.model_thumbnail_job(available_at)
  where attempts < 3;

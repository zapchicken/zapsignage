create table if not exists public.stream_sources (
  id text primary key default gen_random_uuid()::text,
  nome text not null,
  url text not null,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.stream_sources enable row level security;

alter table public.zone_timeline
  add column if not exists stream_source_id text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'zone_timeline_stream_source_id_fkey'
  ) then
    alter table public.zone_timeline
      add constraint zone_timeline_stream_source_id_fkey
      foreign key (stream_source_id)
      references public.stream_sources(id)
      on delete set null;
  end if;
end $$;

create index if not exists idx_stream_sources_created_at
  on public.stream_sources (created_at desc);

create index if not exists idx_zone_timeline_stream_source_id
  on public.zone_timeline (stream_source_id);

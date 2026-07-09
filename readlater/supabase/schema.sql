-- Read Later — sync schema. Run this once in the Supabase SQL editor
-- (Dashboard → SQL Editor → New query → paste → Run).
--
-- One row per synced thing: articles, quotes, websites, links (one row
-- each, keyed by the app's item id) plus the two category sets (single
-- "meta" documents). Deletes are tombstones so they propagate to other
-- devices instead of resurrecting.

create extension if not exists moddatetime schema extensions;

create table if not exists public.rl_sync (
  user_id    uuid not null references auth.users (id) on delete cascade,
  collection text not null,
  id         text not null,
  data       jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);

-- Server-stamped updated_at on every write: last-write-wins comparisons and
-- incremental pulls never depend on a device's clock.
create trigger rl_sync_touch
  before update on public.rl_sync
  for each row execute function extensions.moddatetime(updated_at);

alter table public.rl_sync enable row level security;

create policy "own rows only"
  on public.rl_sync
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Family Stream database setup.
-- Paste ALL of this into Supabase > SQL Editor > New query, then click Run.
-- Safe to run as many times as you like. It repairs older tables and keeps your data.

-- 1) Make sure every table exists (an older table is left alone and repaired below)
create table if not exists profiles (id uuid primary key default gen_random_uuid());
create table if not exists videos   (id uuid primary key default gen_random_uuid());
create table if not exists history  (id uuid primary key default gen_random_uuid());
create table if not exists devices  (id text primary key);
create table if not exists settings (key text primary key);
create table if not exists usage    (profile_id uuid, day date, seconds int default 0, primary key (profile_id, day));

-- 2) Add every column the app uses, if it is missing
alter table profiles add column if not exists name text;
alter table profiles add column if not exists color text default '#6c8cff';
alter table profiles add column if not exists pin_hash text;
alter table profiles add column if not exists daily_limit_min int;      -- empty = unlimited
alter table profiles add column if not exists created_at timestamptz default now();

alter table videos add column if not exists title text;
alter table videos add column if not exists url text;
alter table videos add column if not exists kind text default 'file';
alter table videos add column if not exists category text default 'video';
alter table videos add column if not exists playlist text;
alter table videos add column if not exists created_at timestamptz default now();

alter table history add column if not exists profile_id uuid;
alter table history add column if not exists video_id uuid;
alter table history add column if not exists title text;
alter table history add column if not exists watched_at timestamptz default now();

alter table devices add column if not exists name text;
alter table devices add column if not exists disabled boolean default false;
alter table devices add column if not exists message text;
alter table devices add column if not exists last_seen timestamptz default now();

alter table settings add column if not exists value text;
alter table usage add column if not exists seconds int default 0;

-- 3) Give older rows sensible values
update profiles set color = (array['#1e88e5','#43a047','#fb8c00','#e53935','#5e35b1','#00acc1','#d81b60'])[1 + (abs(hashtext(id::text)) % 7)] where color is null;
update profiles set created_at = now() where created_at is null;
update videos   set created_at = now() where created_at is null;
update videos   set category = 'video' where category is null;
update videos   set kind = 'file' where kind is null;

-- 4) Older tables may have extra required columns we do not use; make them optional
do $$ declare r record; begin
  for r in
    select c.table_name, c.column_name from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name in ('profiles','videos','history','devices','settings','usage')
      and c.is_nullable = 'NO'
      and not exists (
        select 1 from information_schema.key_column_usage k
        join information_schema.table_constraints tc
          on tc.constraint_name = k.constraint_name and tc.table_schema = k.table_schema
        where tc.constraint_type = 'PRIMARY KEY' and k.table_schema = 'public'
          and k.table_name = c.table_name and k.column_name = c.column_name)
  loop
    execute format('alter table public.%I alter column %I drop not null', r.table_name, r.column_name);
  end loop;
end $$;

-- 5) Let the app read and write (private family use)
do $$ declare t text; begin
  foreach t in array array['profiles','settings','videos','history','devices','usage'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists family on %I', t);
    execute format('create policy family on %I for all using (true) with check (true)', t);
  end loop;
end $$;
do $$ begin
  grant usage on schema public to anon, authenticated;
  grant all on all tables in schema public to anon, authenticated;
exception when others then null;
end $$;

-- 6) Starter profiles, only if you have none yet (never stops the script if it can't)
do $$ begin
  if not exists (select 1 from profiles) then
    insert into profiles (name, color) values ('Lincoln','#1e88e5'),('Landon','#43a047'),('Holden','#fb8c00');
  end if;
exception when others then
  raise notice 'Starter profiles skipped: %', sqlerrm;
end $$;

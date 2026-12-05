-- FAMILY STREAM: EVERYTHING IN ONE SCRIPT (paste into Supabase SQL Editor and click Run)
-- BEFORE RUNNING: change PUT-YOUR-MASTER-PASSWORD-HERE (about 70 lines down) to your own password.
-- Keep the quote marks. Use 8 or more characters. Safe to run again.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  pin_code text not null unique check (char_length(pin_code) = 4),
  weekday_limit_minutes int not null default 45,
  weekend_limit_minutes int not null default 90,
  bonus_minutes_today int not null default 0,
  minutes_watched_today int not null default 0,
  last_watched_date date default current_date,
  is_parent boolean not null default false,
  created_at timestamptz default now());
create table if not exists public.media_items (
  id uuid default gen_random_uuid() primary key,
  title text not null, creator text not null,
  category text not null check (category in ('episode','podcast','clip')),
  video_url text, audio_url text, thumbnail_url text,
  duration_seconds int default 0,
  include_in_live_tv boolean default true,
  created_at timestamptz default now());
create table if not exists public.creator_requests (
  id uuid default gen_random_uuid() primary key,
  requested_by_profile_id uuid references public.profiles(id) on delete set null,
  creator_name text not null, channel_or_video_url text, reason text,
  status text not null default 'pending' check (status in ('pending','approved','denied')),
  created_at timestamptz default now());
create table if not exists public.attention_alerts (
  id uuid default gen_random_uuid() primary key,
  target_profile_id uuid references public.profiles(id) on delete cascade,
  message text not null,
  speak_aloud boolean not null default true,
  stop_playback boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz default now());
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  master_hash text not null);

alter table public.media_items add column if not exists recorded_on date;
alter table public.media_items add column if not exists keep_forever boolean not null default false;
update public.media_items set recorded_on = created_at::date where recorded_on is null;

-- remove any old open policies, then lock everything down
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop; end $$;
alter table public.profiles enable row level security;
alter table public.media_items enable row level security;
alter table public.creator_requests enable row level security;
alter table public.attention_alerts enable row level security;
alter table public.app_settings enable row level security;
create policy "read media" on public.media_items for select using (true);
create policy "read alerts" on public.attention_alerts for select using (true);
create policy "kids send requests" on public.creator_requests for insert with check (true);

do $$ begin alter publication supabase_realtime add table public.attention_alerts;
exception when duplicate_object then null; end $$;

-- >>> YOUR MASTER PASSWORD: EDIT THE TEXT BETWEEN THE QUOTES <<<
insert into public.app_settings (id, master_hash)
values (1, extensions.crypt('PUT-YOUR-MASTER-PASSWORD-HERE', extensions.gen_salt('bf')))
on conflict (id) do nothing;

delete from public.profiles where is_parent = true or pin_code = '9999';
drop function if exists public.verify_pin_and_reset(text);
drop function if exists public.add_watched_minutes(uuid, int);
drop function if exists public.grant_bonus_minutes(uuid, int);
drop function if exists public.admin_add_media(text, text, text, text, text, text, text);

-- helpers (not callable from the app)
create or replace function public._is_master(pw text) returns boolean
language sql security definer set search_path = public, extensions as $$
  select exists (select 1 from public.app_settings where id = 1 and master_hash = crypt(pw, master_hash)) $$;

create or replace function public._require_master(pw text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._is_master(pw) then perform pg_sleep(1); raise exception 'Wrong master password'; end if;
end $$;

create or replace function public._profile_json(pid uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare today date := (now() at time zone 'America/Chicago')::date; r jsonb;
begin
  update public.profiles set minutes_watched_today = 0, bonus_minutes_today = 0, last_watched_date = today
   where id = pid and coalesce(last_watched_date, date '1970-01-01') < today;
  select to_jsonb(p) - 'pin_code' - 'created_at' - 'is_parent' into r from public.profiles p where p.id = pid;
  return r;
end $$;

create or replace function public._cutoff() returns date language sql stable as $$
  select make_date(extract(year from (now() at time zone 'America/Chicago'))::int - 2, 1, 1) $$;

create or replace function public._prune_old() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  with d as (delete from public.media_items where recorded_on < public._cutoff() and not keep_forever returning 1)
  select count(*) into n from d;
  return n;
end $$;

revoke execute on function public._is_master(text), public._require_master(text), public._profile_json(uuid),
  public._cutoff(), public._prune_old() from public, anon, authenticated;

-- kid functions
create or replace function public.login_pin(input_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare pid uuid;
begin
  select id into pid from public.profiles where pin_code = input_pin;
  if pid is null then return null; end if;
  return public._profile_json(pid);
end $$;

create or replace function public.add_watched_minutes(profile_id uuid, mins int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  update public.profiles set minutes_watched_today = minutes_watched_today + least(greatest(mins, 0), 5) where id = profile_id;
  return public._profile_json(profile_id);
end $$;

-- parent functions (every one needs the master password)
create or replace function public.admin_login(pw text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); return true; end $$;

create or replace function public.admin_list_profiles(pw text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  return (select coalesce(jsonb_agg(to_jsonb(p) - 'is_parent' order by p.created_at), '[]'::jsonb) from public.profiles p);
end $$;

create or replace function public.admin_get_profile(pw text, pid uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); return public._profile_json(pid); end $$;

create or replace function public.admin_save_profile(pw text, pid uuid, pname text, wd int, we int, ppin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  if ppin !~ '^[0-9]{4}$' then raise exception 'PIN must be exactly 4 digits'; end if;
  update public.profiles set name = pname, weekday_limit_minutes = wd, weekend_limit_minutes = we, pin_code = ppin where id = pid;
end $$;

create or replace function public.admin_add_profile(pw text, pname text, ppin text, wd int, we int) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  if ppin !~ '^[0-9]{4}$' then raise exception 'PIN must be exactly 4 digits'; end if;
  insert into public.profiles (name, pin_code, weekday_limit_minutes, weekend_limit_minutes) values (pname, ppin, wd, we);
end $$;

create or replace function public.admin_delete_profile(pw text, pid uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); delete from public.profiles where id = pid; end $$;

create or replace function public.admin_bonus(pw text, pid uuid, mins int) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  update public.profiles set bonus_minutes_today = greatest(0, bonus_minutes_today + mins) where id = pid;
end $$;

create or replace function public.admin_change_master(pw text, newpw text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  if char_length(coalesce(newpw, '')) < 8 then raise exception 'Use at least 8 characters'; end if;
  update public.app_settings set master_hash = crypt(newpw, gen_salt('bf')) where id = 1;
end $$;

create or replace function public.admin_add_media(pw text, t text, c text, cat text, v text, a text, th text, rd date, keep boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  insert into public.media_items (title, creator, category, video_url, audio_url, thumbnail_url, recorded_on, keep_forever)
  values (t, c, cat, v, a, th, rd, coalesce(keep, false));
end $$;

create or replace function public.admin_set_live(pw text, mid uuid, on_ boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); update public.media_items set include_in_live_tv = on_ where id = mid; end $$;

create or replace function public.admin_set_keep(pw text, mid uuid, keep boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); update public.media_items set keep_forever = keep where id = mid; end $$;

create or replace function public.admin_delete_media(pw text, mid uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); delete from public.media_items where id = mid; end $$;

create or replace function public.admin_count_old(pw text) returns int
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  return (select count(*) from public.media_items where recorded_on < public._cutoff() and not keep_forever);
end $$;

create or replace function public.admin_prune_old(pw text) returns int
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); return public._prune_old(); end $$;

create or replace function public.admin_list_requests(pw text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'creator_name', r.creator_name, 'url', r.channel_or_video_url,
    'reason', r.reason, 'status', r.status, 'who', p.name) order by r.created_at desc), '[]'::jsonb)
    from public.creator_requests r left join public.profiles p on p.id = r.requested_by_profile_id);
end $$;

create or replace function public.admin_set_request(pw text, rid uuid, status text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); update public.creator_requests set status = admin_set_request.status where id = rid; end $$;

create or replace function public.admin_send_alert(pw text, target uuid, msg text, speak boolean, stop boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  insert into public.attention_alerts (target_profile_id, message, speak_aloud, stop_playback) values (target, msg, speak, stop);
end $$;

-- starter kid profiles (rename and change PINs later in the parent dashboard)
insert into public.profiles (name, pin_code, weekday_limit_minutes, weekend_limit_minutes)
values ('Younger Kid', '1111', 45, 90), ('Older Kid', '2222', 90, 150)
on conflict (pin_code) do nothing;

insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict (id) do nothing;

-- ===== SECURE PHONE ALERTS =====
-- Your ntfy alert name lives only in the database (never in the website files).
do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net is not on yet. Database > Extensions > turn on pg_net, then run this script again.';
end $$;

alter table public.app_settings add column if not exists ntfy_topic text;
update public.app_settings set ntfy_topic = 'fam-4d05cmwbg8mckcjz-alerts' where id = 1;

-- Nobody can add requests directly any more; they must go through a valid child PIN (max 5 per hour each)
drop policy if exists "kids send requests" on public.creator_requests;

create or replace function public.submit_request(input_pin text, cname text, curl text, why text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare p public.profiles; topic text;
begin
  select * into p from public.profiles where pin_code = input_pin;
  if not found then raise exception 'Sign in with a child PIN to send a request'; end if;
  if char_length(coalesce(trim(cname), '')) not between 1 and 80 then raise exception 'Enter a creator name (80 letters max)'; end if;
  if char_length(coalesce(curl, '')) > 300 or char_length(coalesce(why, '')) > 300 then raise exception 'That is too long'; end if;
  if (select count(*) from public.creator_requests where requested_by_profile_id = p.id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many requests. Try again later.';
  end if;
  insert into public.creator_requests (requested_by_profile_id, creator_name, channel_or_video_url, reason)
  values (p.id, trim(cname), nullif(curl, ''), nullif(why, ''));
  select ntfy_topic into topic from public.app_settings where id = 1;
  if coalesce(topic, '') <> '' then
    begin
      perform net.http_post(url := 'https://ntfy.sh',
        body := jsonb_build_object('topic', topic, 'title', 'New creator request', 'message', p.name || ' asked for ' || left(trim(cname), 80)));
    exception when others then null;
    end;
  end if;
end $$;

-- ===== NIGHTLY CLEANUP OF OLD VIDEOS =====
do $$ begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('prune-old-media', '0 9 * * *', 'select public._prune_old()');
exception when others then
  raise notice 'pg_cron is not on yet. Database > Extensions > turn on pg_cron, then run this script again. (The Remove old videos now button works either way.)';
end $$;

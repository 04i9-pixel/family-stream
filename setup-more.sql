-- MORE FEATURES: podcasts, audiobooks, live streams, turn-off-a-device, unlimited time.
-- Run once in the Supabase SQL Editor (after the other setup files). Safe to run again.

-- 1) more kinds of things you can add
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.media_items'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%category%' loop
    execute format('alter table public.media_items drop constraint %I', c);
  end loop; end $$;
alter table public.media_items add constraint media_items_category_check
  check (category in ('episode','podcast','clip','audiobook','live','news','music'));

-- 2) unlimited time: remember the old limits so they can be put back
alter table public.profiles add column if not exists prev_weekday int;
alter table public.profiles add column if not exists prev_weekend int;

create or replace function public.admin_set_unlimited(pw text, pid uuid, on_ boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._require_master(pw);
  if on_ then
    update public.profiles set prev_weekday = case when weekday_limit_minutes >= 9000 then coalesce(prev_weekday, 45) else weekday_limit_minutes end,
                               prev_weekend = case when weekend_limit_minutes >= 9000 then coalesce(prev_weekend, 90) else weekend_limit_minutes end,
                               weekday_limit_minutes = 9999, weekend_limit_minutes = 9999 where id = pid;
  else
    update public.profiles set weekday_limit_minutes = coalesce(prev_weekday, 45), weekend_limit_minutes = coalesce(prev_weekend, 90) where id = pid;
  end if;
end $$;

-- 3) read any normal web address from inside the database (podcast feeds, Internet Archive, YouTube titles)
create or replace function public.admin_fetch(pw text, u text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare rid bigint;
begin
  perform public._require_master(pw);
  if u !~* '^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:[0-9]+)?(/|$|\?)' then raise exception 'Use a normal https:// web address'; end if;
  select net.http_get(url := u,
    headers := jsonb_build_object('User-Agent', 'Mozilla/5.0 (compatible; FamilyStream/1.0)', 'Accept', '*/*', 'Accept-Language', 'en-US,en;q=0.9'),
    timeout_milliseconds := 12000) into rid;
  return rid;
end $$;

create or replace function public._xml_text(t text) returns text
language sql immutable as $$
  select trim(replace(replace(replace(replace(replace(regexp_replace(coalesce(t, ''), '^\s*<!\[CDATA\[(.*)\]\]>\s*$', '\1'), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', '''')) $$;
revoke execute on function public._xml_text(text) from public, anon, authenticated;

create or replace function public.admin_read_json(pw text, rid bigint) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record;
begin
  perform public._require_master(pw);
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('ready', false); end if;
  if r.timed_out or r.status_code is null or r.status_code >= 400 then
    return jsonb_build_object('ready', true, 'error', coalesce(r.error_msg, 'That website answered with status ' || coalesce(r.status_code::text, 'none')));
  end if;
  begin return jsonb_build_object('ready', true, 'data', r.content::jsonb);
  exception when others then return jsonb_build_object('ready', true, 'error', 'That address did not give back what was expected'); end;
end $$;

-- 4) podcasts: add the newest episodes from a podcast feed
create or replace function public.admin_import_podcast(pw text, rid bigint, cname text, curl text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record; chunk text; show text; ttl text; url text; pub text; d date; idx int := 0; added int := 0; total int := 0;
begin
  perform public._require_master(pw);
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('ready', false); end if;
  if r.timed_out or r.status_code is null or r.status_code >= 400 then
    return jsonb_build_object('ready', true, 'error', coalesce(r.error_msg, 'That website answered with status ' || coalesce(r.status_code::text, 'none')));
  end if;
  show := coalesce(nullif(trim(cname), ''), public._xml_text(substring(split_part(r.content, '<item', 1) from '<title[^>]*>(.*?)</title>')));
  if coalesce(show, '') = '' then show := 'Podcast'; end if;
  for chunk in select * from regexp_split_to_table(r.content, '<item[ >]') offset 1 loop
    exit when idx >= 20;
    url := substring(chunk from '<enclosure[^>]*url=["'']([^"'']+)["'']');
    continue when url is null;
    url := replace(replace(url, '&amp;', '&'), 'http://', 'https://');
    ttl := public._xml_text(substring(chunk from '<title[^>]*>(.*?)</title>'));
    pub := substring(chunk from '<pubDate>[^<]*?([0-9]{1,2} [A-Za-z]{3} [0-9]{4})');
    d := null; begin d := to_date(pub, 'DD Mon YYYY'); exception when others then d := null; end;
    total := total + 1;
    if not exists (select 1 from public.media_items where audio_url = url) then
      insert into public.media_items (title, creator, category, video_url, audio_url, include_in_live_tv, recorded_on, created_at)
      values (left(coalesce(nullif(ttl, ''), 'Episode'), 150), left(show, 80), 'podcast', null, url, false,
              greatest(coalesce(d, current_date), public._cutoff()), now() - make_interval(secs => idx));
      added := added + 1;
    end if;
    idx := idx + 1;
  end loop;
  if total = 0 then return jsonb_build_object('ready', true, 'error', 'No episodes found in that feed'); end if;
  return jsonb_build_object('ready', true, 'added', added, 'total', total, 'name', show);
end $$;

-- 5) Internet Archive: audiobooks (chapters) and videos from an item page
create or replace function public.admin_import_archive(pw text, rid bigint, item text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record; j jsonb; f jsonb; ttl text; nm text; names text[] := '{}'; mp4s text[] := '{}'; mp3s text[] := '{}'; pick text[]; i int := 0;
        added int := 0; kind text; cat text; u text; ft text;
begin
  perform public._require_master(pw);
  if item !~ '^[A-Za-z0-9._-]+$' then raise exception 'That does not look like an Internet Archive item'; end if;
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('ready', false); end if;
  if r.timed_out or r.status_code is null or r.status_code >= 400 then
    return jsonb_build_object('ready', true, 'error', coalesce(r.error_msg, 'Internet Archive answered with status ' || coalesce(r.status_code::text, 'none')));
  end if;
  begin j := r.content::jsonb; exception when others then return jsonb_build_object('ready', true, 'error', 'Internet Archive did not give back what was expected'); end;
  ttl := coalesce(case when jsonb_typeof(j->'metadata'->'title') = 'array' then j->'metadata'->'title'->>0 else j->'metadata'->>'title' end, item);
  for f in select * from jsonb_array_elements(coalesce(j->'files', '[]'::jsonb)) loop
    nm := f->>'name';
    continue when nm is null or nm like '%/%';
    if nm ~* '\.(mp4|m4v)$' and nm !~* '(thumb|preview)' then mp4s := mp4s || nm;
    elsif nm ~* '\.mp3$' then mp3s := mp3s || nm; end if;
  end loop;
  if array_length(mp4s, 1) > 0 then pick := mp4s; kind := 'video'; cat := 'episode';
  elsif array_length(mp3s, 1) > 0 then
    pick := array(select n from unnest(mp3s) n where n ~* '64kb');
    if coalesce(array_length(pick, 1), 0) = 0 then pick := mp3s; end if;
    kind := 'audio'; cat := 'audiobook';
  else return jsonb_build_object('ready', true, 'error', 'No video or audio files found in that Internet Archive item'); end if;
  pick := array(select n from unnest(pick) n order by n limit 60);
  foreach nm in array pick loop
    u := 'https://archive.org/download/' || item || '/' || replace(replace(replace(nm, '%', '%25'), ' ', '%20'), '#', '%23');
    select x->>'title' into ft from jsonb_array_elements(j->'files') x where x->>'name' = nm limit 1;
    if not exists (select 1 from public.media_items where video_url = u or audio_url = u) then
      insert into public.media_items (title, creator, category, video_url, audio_url, include_in_live_tv, recorded_on, created_at)
      values (left(coalesce(nullif(ft, ''), regexp_replace(nm, '\.[A-Za-z0-9]+$', '')), 150), left(ttl, 80), cat,
              case when kind = 'video' then u end, case when kind = 'audio' then u end, false,
              greatest(current_date, public._cutoff()), now() - make_interval(secs => i));
      added := added + 1;
    end if;
    i := i + 1;
  end loop;
  return jsonb_build_object('ready', true, 'added', added, 'total', i, 'name', ttl, 'kind', kind);
end $$;

-- 6) turn a device off / send it a message
create table if not exists public.devices (
  id uuid primary key,
  name text not null default 'New device',
  child_name text,
  last_seen timestamptz default now(),
  locked boolean not null default false,
  lock_message text,
  msg text,
  msg_speak boolean default true,
  msg_seq int not null default 0,
  created_at timestamptz default now());
alter table public.devices enable row level security;

create or replace function public.device_ping(did uuid, dname text, cname text, last_seq int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare d public.devices;
begin
  insert into public.devices (id, name, child_name, last_seen)
  values (did, left(coalesce(nullif(trim(dname), ''), 'New device'), 60), left(cname, 60), now())
  on conflict (id) do update set last_seen = now(), child_name = excluded.child_name;
  select * into d from public.devices where id = did;
  return jsonb_build_object('name', d.name, 'locked', d.locked, 'lock_message', d.lock_message, 'msg_seq', d.msg_seq,
                            'msg', case when d.msg_seq > coalesce(last_seq, 0) then d.msg end, 'msg_speak', d.msg_speak);
end $$;

create or replace function public.admin_list_devices(pw text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'child_name', d.child_name, 'locked', d.locked,
            'online', d.last_seen > now() - interval '20 seconds', 'last_seen', d.last_seen) order by d.created_at), '[]'::jsonb) from public.devices d);
end $$;

create or replace function public.admin_device_message(pw text, did uuid, message text, speak boolean, then_lock boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  update public.devices set msg = left(message, 300), msg_speak = coalesce(speak, true), msg_seq = msg_seq + 1,
         locked = case when coalesce(then_lock, false) then true else locked end,
         lock_message = case when coalesce(then_lock, false) then 'A parent turned this device off.' else lock_message end
   where did is null or id = did;
end $$;

create or replace function public.admin_device_lock(pw text, did uuid, lock_it boolean, message text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  update public.devices set locked = lock_it, lock_message = case when lock_it then left(coalesce(nullif(message, ''), 'A parent turned this device off.'), 200) else null end
   where did is null or id = did;
end $$;

create or replace function public.admin_device_rename(pw text, did uuid, new_name text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); update public.devices set name = left(coalesce(nullif(trim(new_name), ''), name), 60) where id = did; end $$;

create or replace function public.admin_device_forget(pw text, did uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw); delete from public.devices where id = did; end $$;

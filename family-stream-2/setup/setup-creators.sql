-- APPROVED CREATORS (YouTube). Run once in the Supabase SQL Editor AFTER ALL-IN-ONE.sql. Safe to run again.

create table if not exists public.approved_creators (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  channel_id text not null unique,
  channel_url text,
  last_imported timestamptz,
  created_at timestamptz default now());
alter table public.approved_creators enable row level security;   -- no policies = locked from the public

create or replace function public.admin_import_videos(pw text, cname text, cid text, curl text, items jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare added int := 0; total int := 0; it jsonb; vurl text; pub date;
begin
  perform public._require_master(pw);
  if cid !~ '^UC[A-Za-z0-9_-]{22}$' then raise exception 'That is not a valid YouTube channel id'; end if;
  if char_length(coalesce(trim(cname), '')) = 0 then raise exception 'Creator name is required'; end if;
  insert into public.approved_creators (name, channel_id, channel_url, last_imported)
  values (left(trim(cname), 80), cid, curl, now())
  on conflict (channel_id) do update set name = excluded.name, last_imported = now();
  for it in select * from jsonb_array_elements(coalesce(items, '[]'::jsonb)) loop
    total := total + 1;
    if coalesce(it->>'id', '') !~ '^[A-Za-z0-9_-]{11}$' then continue; end if;
    vurl := 'https://www.youtube.com/watch?v=' || (it->>'id');
    if exists (select 1 from public.media_items where video_url = vurl) then continue; end if;
    pub := case when coalesce(it->>'published', '') ~ '^\d{4}-\d{2}-\d{2}$' then (it->>'published')::date else current_date end;
    insert into public.media_items (title, creator, category, video_url, include_in_live_tv, recorded_on)
    values (left(coalesce(nullif(it->>'title', ''), 'Untitled'), 150), left(trim(cname), 80), 'clip', vurl, false,
            greatest(pub, public._cutoff()));   -- never older than the cleanup cutoff, so they are not removed tonight
    added := added + 1;
  end loop;
  return jsonb_build_object('added', added, 'total', total);
end $$;

create or replace function public.admin_list_creators(pw text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin perform public._require_master(pw);
  return (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb) from public.approved_creators c);
end $$;

create or replace function public.admin_delete_creator(pw text, cid uuid, remove_videos boolean) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare nm text; n int := 0;
begin perform public._require_master(pw);
  select name into nm from public.approved_creators where id = cid;
  if remove_videos and nm is not null then
    with d as (delete from public.media_items where creator = nm and video_url like 'https://www.youtube.com/watch?v=%' returning 1)
    select count(*) into n from d;
  end if;
  delete from public.approved_creators where id = cid;
  return n;
end $$;

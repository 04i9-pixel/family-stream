-- YOUTUBE WITHOUT AN EDGE FUNCTION. Run once in the Supabase SQL Editor (after ALL-IN-ONE.sql and setup-creators.sql).
-- Uses pg_net (already switched on for your phone alerts) to read YouTube's public pages from inside the database.
-- Safe to run again.

create or replace function public.admin_yt_fetch(pw text, u text) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare rid bigint;
begin
  perform public._require_master(pw);
  if u !~ '^https://(www\.|m\.)?youtube\.com/' then raise exception 'Only youtube.com addresses are allowed'; end if;
  select net.http_get(
    url := u,
    headers := jsonb_build_object(
      'User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept-Language', 'en-US,en;q=0.9',
      'Cookie', 'CONSENT=YES+1; SOCS=CAI'),
    timeout_milliseconds := 9000) into rid;
  return rid;
end $$;

create or replace function public.admin_yt_channel_from(pw text, rid bigint) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record; cid text;
begin
  perform public._require_master(pw);
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('ready', false); end if;
  if r.timed_out or r.status_code is null or r.status_code >= 400 then
    return jsonb_build_object('ready', true, 'error', coalesce(r.error_msg, 'YouTube answered with status ' || coalesce(r.status_code::text, 'none')));
  end if;
  cid := coalesce(
    substring(r.content from 'rel="canonical" href="https://www\.youtube\.com/channel/(UC[A-Za-z0-9_-]{22})"'),
    substring(r.content from '"channelRenderer":\{"channelId":"(UC[A-Za-z0-9_-]{22})"'),
    substring(r.content from '"externalId":"(UC[A-Za-z0-9_-]{22})"'),
    substring(r.content from '"channelId":"(UC[A-Za-z0-9_-]{22})"'),
    substring(r.content from 'channel_id=(UC[A-Za-z0-9_-]{22})'),
    substring(r.content from '"browseId":"(UC[A-Za-z0-9_-]{22})"'));
  return jsonb_build_object('ready', true, 'channel_id', cid);
end $$;

create or replace function public.admin_yt_import(pw text, rid bigint, cid text, curl text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record; chunk text; items jsonb := '[]'::jsonb; nm text; vid text; ttl text; pub text;
begin
  perform public._require_master(pw);
  select * into r from net._http_response where id = rid;
  if not found then return jsonb_build_object('ready', false); end if;
  if r.timed_out or r.status_code is null or r.status_code >= 400 then
    return jsonb_build_object('ready', true, 'error', coalesce(r.error_msg, 'YouTube answered with status ' || coalesce(r.status_code::text, 'none')));
  end if;
  nm := substring(r.content from '<author>\s*<name>([^<]*)</name>');
  for chunk in select * from regexp_split_to_table(r.content, '<entry>') offset 1 loop
    vid := substring(chunk from '<yt:videoId>([A-Za-z0-9_-]{11})</yt:videoId>');
    continue when vid is null;
    ttl := substring(chunk from '<title>([^<]*)</title>');
    pub := substring(chunk from '<published>([0-9]{4}-[0-9]{2}-[0-9]{2})');
    ttl := replace(replace(replace(replace(replace(coalesce(ttl, ''), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', '''');
    items := items || jsonb_build_array(jsonb_build_object('id', vid, 'title', ttl, 'published', pub));
  end loop;
  if jsonb_array_length(items) = 0 then
    return jsonb_build_object('ready', true, 'error', 'No videos found for that channel');
  end if;
  nm := replace(replace(replace(replace(replace(coalesce(nullif(trim(nm), ''), 'YouTube creator'), '&amp;', '&'), '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', '''');
  return jsonb_build_object('ready', true, 'name', nm) || public.admin_import_videos(pw, nm, cid, curl, items);
end $$;

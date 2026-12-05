-- FIX: videos and parent alerts not showing. Run once in the Supabase SQL Editor. Safe to run again.
-- New Supabase projects do not let the public side read tables by default, so the app saw an empty video list
-- and no alerts. This gives that permission, and adds backup "readers" that work even without it.

grant usage on schema public to anon, authenticated;
grant select on public.media_items to anon, authenticated;
grant select on public.attention_alerts to anon, authenticated;

create or replace function public.app_media() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc), '[]'::jsonb) from public.media_items m $$;

create or replace function public.app_latest_alert() returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) from public.attention_alerts a order by a.created_at desc limit 1 $$;

create or replace function public.app_alerts_since(since timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at), '[]'::jsonb) from public.attention_alerts a where a.created_at > since $$;

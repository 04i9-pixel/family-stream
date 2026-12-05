-- FAMILY STREAM: RESET (deletes the app's tables and functions so you can start fresh)
do $$ begin perform cron.unschedule('prune-old-media'); exception when others then null; end $$;
drop table if exists public.creator_requests, public.attention_alerts, public.media_items, public.app_settings, public.profiles cascade;
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'admin\_%' or p.proname like '\_%'
             or p.proname in ('login_pin','add_watched_minutes','submit_request','verify_pin_and_reset','grant_bonus_minutes'))
  loop execute format('drop function %s', r.sig); end loop;
end $$;

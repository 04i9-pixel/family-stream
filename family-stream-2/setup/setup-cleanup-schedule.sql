-- Run this SEPARATELY, after setup.sql succeeds. Schedules the nightly old-video cleanup.
-- If it errors: Supabase > Database > Extensions > turn on pg_cron, then run it again.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('prune-old-media', '0 9 * * *', 'select public._prune_old()');

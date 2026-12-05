-- Shows which videos the nightly cleanup would remove. Does not delete anything.
select title, recorded_on from public.media_items where recorded_on < public._cutoff() and not keep_forever;

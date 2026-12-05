-- SECURE ALERTS. Run AFTER setup.sql (safe to run again).
-- Your phone-alert name now lives only inside the database. It is never in the website files,
-- so a public GitHub repo can't expose it, and nobody can send fake alerts to your phone.
-- Change the topic below if you like (long, random, no spaces) and subscribe to it in the ntfy app.

create extension if not exists pg_net;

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

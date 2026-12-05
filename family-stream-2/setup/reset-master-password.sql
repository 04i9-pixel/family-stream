-- Forgot your master password? Replace NEW-PASSWORD-HERE (keep the quotes) and run this in the SQL Editor.
update public.app_settings set master_hash = extensions.crypt('NEW-PASSWORD-HERE', extensions.gen_salt('bf')) where id = 1;

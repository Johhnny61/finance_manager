-- Воскресный дайджест: каждое воскресенье в 20:00 Asia/Bishkek.
-- Asia/Bishkek = UTC+6, поэтому pg_cron (UTC): 0 14 * * 0.
--
-- Секреты хранятся только в Supabase Vault и читаются job'ом во время выполнения.
-- Перед первым запуском выполните один раз (значения подставьте свои):
--
--   select vault.create_secret(
--     'https://<project-ref>.supabase.co',
--     'project_url',
--     'Supabase project URL для вызова Edge Function'
--   );
--   select vault.create_secret(
--     '<CRON_SECRET>',
--     'cron_secret',
--     'Bearer-секрет для weekly-digest (совпадает с CRON_SECRET функции)'
--   );
--
-- Никаких ключей/секретов в тексте job'а нет — только подзапросы к vault.decrypted_secrets.

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

do $do$
begin
  if exists (select 1 from cron.job where jobname = 'weekly-digest') then
    perform cron.unschedule('weekly-digest');
  end if;
end
$do$;

select cron.schedule(
  'weekly-digest',
  '0 14 * * 0',
  $job$
  select net.http_post(
    url := (
      select rtrim(decrypted_secret, '/')
      from vault.decrypted_secrets
      where name = 'project_url'
      order by updated_at desc nulls last, created_at desc
      limit 1
    ) || '/functions/v1/weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'cron_secret'
        order by updated_at desc nulls last, created_at desc
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) as request_id;
  $job$
);

-- Напоминания пополнить копилку: каждые 30 минут.
-- Сама функция проверяет due-цели (reminder_enabled=true, next_reminder_at <= now(),
-- current_amount < target_amount), антиспам по пополнениям за текущий период
-- Asia/Bishkek и доставляет Web Push или Telegram.
--
-- Секреты хранятся только в Supabase Vault и читаются job'ом во время выполнения.
-- Перед первым запуском выполните один раз (значения подставьте свои):
--
--   select vault.create_secret(
--     'https://<project-ref>.supabase.co',
--     'project_url',
--     'Supabase project URL для вызова Edge Function savings-reminders'
--   );
--   select vault.create_secret(
--     '<CRON_SECRET>',
--     'cron_secret',
--     'Bearer-секрет для savings-reminders (совпадает с CRON_SECRET функции)'
--   );
--
-- Никаких ключей/секретов в тексте job'а нет — только подзапросы к vault.decrypted_secrets.

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

do $do$
begin
  if exists (select 1 from cron.job where jobname = 'savings-reminders') then
    perform cron.unschedule('savings-reminders');
  end if;
end
$do$;

select cron.schedule(
  'savings-reminders',
  '*/30 * * * *',
  $job$
  select net.http_post(
    url := (
      select rtrim(decrypted_secret, '/')
      from vault.decrypted_secrets
      where name = 'project_url'
      order by updated_at desc nulls last, created_at desc
      limit 1
    ) || '/functions/v1/savings-reminders',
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

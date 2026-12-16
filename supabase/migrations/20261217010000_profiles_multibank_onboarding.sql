-- Мультибанковый онбординг: телефон, основной банк, отслеживаемые банки,
-- включённые модули автоматизации и флаг завершения настройки.

alter table public.profiles
  add column if not exists phone text;

alter table public.profiles
  add column if not exists primary_bank text not null default 'mbank';

alter table public.profiles
  add column if not exists tracked_banks text[] not null default '{mbank}';

alter table public.profiles
  add column if not exists enabled_features jsonb not null
  default '{"bank_push": true, "apple_wallet": false}'::jsonb;

alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false;

-- Ограничения добавляем идемпотентно: drop + add в одном DO-блоке.
do $$
begin
  alter table public.profiles drop constraint if exists profiles_phone_format_check;
  alter table public.profiles
    add constraint profiles_phone_format_check
    check (phone is null or phone ~ '^996[0-9]{9}$');
end $$;

do $$
begin
  alter table public.profiles drop constraint if exists profiles_primary_bank_check;
  alter table public.profiles
    add constraint profiles_primary_bank_check
    check (primary_bank in ('mbank', 'bakai', 'optima', 'demir', 'kicb', 'other'));
end $$;

-- Синхронизация пользовательского логотипа в центре ELQR между устройствами.
-- Логотип хранится как готовый 512x512 бейдж в формате data URL (без CORS-проблем при экспорте QR).

alter table public.profiles
  add column if not exists qr_logo_data_url text;

do $$
begin
  alter table public.profiles drop constraint if exists profiles_qr_logo_data_url_check;
  alter table public.profiles
    add constraint profiles_qr_logo_data_url_check
    check (
      qr_logo_data_url is null
      or (
        qr_logo_data_url ~ '^data:image/(png|jpeg|webp);base64,'
        and char_length(qr_logo_data_url) <= 1048576
      )
    );
end $$;

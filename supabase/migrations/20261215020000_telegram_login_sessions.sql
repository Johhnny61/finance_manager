create table if not exists public.telegram_login_sessions (
  token text primary key,
  status text not null default 'pending' check (status in ('pending', 'authorized', 'consumed')),
  telegram_id bigint,
  access_token text,
  refresh_token text,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  created_at timestamptz not null default now()
);

alter table public.telegram_login_sessions enable row level security;

revoke all on table public.telegram_login_sessions from public, anon, authenticated;
grant all on table public.telegram_login_sessions to service_role;

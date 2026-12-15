-- Начальный баланс профиля: сумма на счетах при старте учёта и флаг его установки.
alter table public.profiles
  add column if not exists initial_balance numeric(14, 2) not null default 0;

alter table public.profiles
  add column if not exists initial_balance_set boolean not null default false;

-- Telegram authentication and notification ingestion.
-- Apply after supabase/schema.sql (or after the base categories/transactions schema
-- has already been created in the project).

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  telegram_id bigint not null,
  username text,
  first_name text,
  avatar_url text,
  ingest_token text not null default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists telegram_id bigint;
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists first_name text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists ingest_token text;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

update public.profiles
set ingest_token = replace(gen_random_uuid()::text, '-', '')
where ingest_token is null or ingest_token = '';

alter table public.profiles
  alter column ingest_token set default replace(gen_random_uuid()::text, '-', '');
alter table public.profiles alter column ingest_token set not null;

do $$
begin
  if not exists (select 1 from public.profiles where telegram_id is null) then
    alter table public.profiles alter column telegram_id set not null;
  end if;
end $$;

create unique index if not exists profiles_telegram_id_key on public.profiles (telegram_id);
create unique index if not exists profiles_ingest_token_key on public.profiles (ingest_token);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

grant select, update on table public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Transactions: owner + fields used by ingest-transaction
-- ---------------------------------------------------------------------------

alter table public.transactions
  add column if not exists user_id uuid references auth.users (id) on delete cascade;

-- Клиент может не передавать user_id: RLS всё равно проверит владельца.
alter table public.transactions alter column user_id set default auth.uid();

-- Older schema.sql versions used "kind"; newer clients already send "type".
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transactions'
      and column_name = 'kind'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transactions'
      and column_name = 'type'
  ) then
    alter table public.transactions rename column kind to type;
  end if;
end $$;

alter table public.transactions add column if not exists type text;
update public.transactions set type = 'expense' where type is null;
alter table public.transactions alter column type set default 'expense';
alter table public.transactions alter column type set not null;

-- If both columns exist, keep the old one nullable so inserts with only "type" work.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transactions'
      and column_name = 'kind'
  ) then
    update public.transactions set kind = type where kind is null;
    alter table public.transactions alter column kind drop not null;
  end if;
end $$;

alter table public.transactions add column if not exists currency text;
update public.transactions set currency = 'KGS' where currency is null or currency = '';
alter table public.transactions alter column currency set default 'KGS';
alter table public.transactions alter column currency set not null;

alter table public.transactions add column if not exists category_name text;
update public.transactions set category_name = 'Прочее' where category_name is null or category_name = '';
alter table public.transactions alter column category_name set default 'Прочее';
alter table public.transactions alter column category_name set not null;

alter table public.transactions add column if not exists source text;
update public.transactions set source = 'manual' where source is null or source = '';
alter table public.transactions alter column source set default 'manual';
alter table public.transactions alter column source set not null;

alter table public.transactions add column if not exists is_reviewed boolean not null default true;

create index if not exists transactions_user_occurred_idx
  on public.transactions (user_id, occurred_at desc);

alter table public.transactions enable row level security;

drop policy if exists transactions_select on public.transactions;
drop policy if exists transactions_insert on public.transactions;
drop policy if exists transactions_update on public.transactions;
drop policy if exists transactions_delete on public.transactions;
drop policy if exists transactions_select_own on public.transactions;
drop policy if exists transactions_insert_own on public.transactions;
drop policy if exists transactions_update_own on public.transactions;
drop policy if exists transactions_delete_own on public.transactions;

create policy transactions_select_own on public.transactions
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy transactions_insert_own on public.transactions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy transactions_update_own on public.transactions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy transactions_delete_own on public.transactions
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.transactions to authenticated;

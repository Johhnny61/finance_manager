-- Пакет Б: копилка (ELQR-диплинки), лимиты категорий, долги, воскресный дайджест.

-- ---------------------------------------------------------------------------
-- profiles.telegram_chat_id — nullable chat id для Telegram-дайджеста
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists telegram_chat_id bigint;

-- ---------------------------------------------------------------------------
-- savings_goals / savings_transactions
-- ---------------------------------------------------------------------------

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  title text not null,
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0 check (current_amount >= 0),
  deadline date,
  icon text not null default 'piggy-bank',
  color text not null default '#10b981',
  storage_bank text not null check (storage_bank in ('mbank', 'bakai', 'optima', 'simbank', 'demir', 'kicb', 'other')),
  topup_bank text not null check (topup_bank in ('mbank', 'bakai', 'optima', 'simbank', 'demir', 'kicb', 'other')),
  account_number text not null,
  recipient_name text not null,
  created_at timestamptz not null default now(),
  constraint savings_goals_different_banks_check check (storage_bank <> topup_bank)
);

create index if not exists savings_goals_user_id_idx
  on public.savings_goals (user_id, created_at desc);

create table if not exists public.savings_transactions (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.savings_goals (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  amount numeric(14, 2) not null check (amount > 0),
  type text not null check (type in ('deposit', 'withdraw')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists savings_transactions_goal_id_idx
  on public.savings_transactions (goal_id, created_at desc);

create index if not exists savings_transactions_user_id_idx
  on public.savings_transactions (user_id);

alter table public.savings_goals enable row level security;
alter table public.savings_transactions enable row level security;

drop policy if exists savings_goals_select_own on public.savings_goals;
create policy savings_goals_select_own on public.savings_goals
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists savings_goals_insert_own on public.savings_goals;
create policy savings_goals_insert_own on public.savings_goals
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists savings_goals_update_own on public.savings_goals;
create policy savings_goals_update_own on public.savings_goals
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists savings_goals_delete_own on public.savings_goals;
create policy savings_goals_delete_own on public.savings_goals
  for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists savings_transactions_select_own on public.savings_transactions;
create policy savings_transactions_select_own on public.savings_transactions
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists savings_transactions_insert_own on public.savings_transactions;
create policy savings_transactions_insert_own on public.savings_transactions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists savings_transactions_update_own on public.savings_transactions;
create policy savings_transactions_update_own on public.savings_transactions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists savings_transactions_delete_own on public.savings_transactions;
create policy savings_transactions_delete_own on public.savings_transactions
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.savings_goals to authenticated;
grant select, insert, update, delete on table public.savings_transactions to authenticated;
grant all on table public.savings_goals to service_role;
grant all on table public.savings_transactions to service_role;

-- Атомарное пополнение/снятие: блокирует цель, проверяет остаток и пишет историю.
create or replace function public.savings_apply_transaction(
  p_goal_id uuid,
  p_amount numeric,
  p_type text,
  p_note text default ''
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_goal public.savings_goals;
  v_tx public.savings_transactions;
  v_delta numeric;
begin
  if v_uid is null then
    raise exception 'Требуется авторизация';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Сумма должна быть больше 0';
  end if;
  if p_type not in ('deposit', 'withdraw') then
    raise exception 'Неверный тип операции';
  end if;

  select * into v_goal
  from public.savings_goals
  where id = p_goal_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Цель не найдена';
  end if;

  v_delta := case when p_type = 'deposit' then p_amount else -p_amount end;
  if v_goal.current_amount + v_delta < 0 then
    raise exception 'Недостаточно средств в копилке';
  end if;

  update public.savings_goals
  set current_amount = current_amount + v_delta
  where id = p_goal_id
  returning * into v_goal;

  insert into public.savings_transactions (goal_id, user_id, amount, type, note)
  values (p_goal_id, v_uid, p_amount, p_type, coalesce(p_note, ''))
  returning * into v_tx;

  return jsonb_build_object(
    'goal', to_jsonb(v_goal),
    'transaction', to_jsonb(v_tx)
  );
end;
$$;

grant execute on function public.savings_apply_transaction(uuid, numeric, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- category_budgets
-- ---------------------------------------------------------------------------

create table if not exists public.category_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  category_id uuid not null references public.categories (id) on delete cascade,
  monthly_limit numeric(14, 2) not null check (monthly_limit > 0),
  created_at timestamptz not null default now(),
  constraint category_budgets_user_category_key unique (user_id, category_id)
);

create index if not exists category_budgets_user_id_idx
  on public.category_budgets (user_id);

alter table public.category_budgets enable row level security;

drop policy if exists category_budgets_select_own on public.category_budgets;
create policy category_budgets_select_own on public.category_budgets
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists category_budgets_insert_own on public.category_budgets;
create policy category_budgets_insert_own on public.category_budgets
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists category_budgets_update_own on public.category_budgets;
create policy category_budgets_update_own on public.category_budgets
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists category_budgets_delete_own on public.category_budgets;
create policy category_budgets_delete_own on public.category_budgets
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.category_budgets to authenticated;
grant all on table public.category_budgets to service_role;

-- ---------------------------------------------------------------------------
-- debts
-- ---------------------------------------------------------------------------

create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  person_name text not null,
  amount numeric(14, 2) not null check (amount > 0),
  remaining_amount numeric(14, 2) not null check (remaining_amount >= 0),
  direction text not null check (direction in ('owed_to_me', 'i_owe')),
  transaction_id uuid references public.transactions (id) on delete set null,
  note text not null default '',
  status text not null default 'open' check (status in ('open', 'settled')),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);

create index if not exists debts_user_status_idx
  on public.debts (user_id, status, created_at desc);

create index if not exists debts_transaction_id_idx
  on public.debts (transaction_id);

alter table public.debts enable row level security;

drop policy if exists debts_select_own on public.debts;
create policy debts_select_own on public.debts
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists debts_insert_own on public.debts;
create policy debts_insert_own on public.debts
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists debts_update_own on public.debts;
create policy debts_update_own on public.debts
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists debts_delete_own on public.debts;
create policy debts_delete_own on public.debts
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.debts to authenticated;
grant all on table public.debts to service_role;

-- ---------------------------------------------------------------------------
-- weekly_digests
-- ---------------------------------------------------------------------------

create table if not exists public.weekly_digests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  period_start date not null,
  period_end date not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists weekly_digests_user_period_key
  on public.weekly_digests (user_id, period_start);

create index if not exists weekly_digests_user_created_at_idx
  on public.weekly_digests (user_id, created_at desc);

alter table public.weekly_digests enable row level security;

drop policy if exists weekly_digests_select_own on public.weekly_digests;
create policy weekly_digests_select_own on public.weekly_digests
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists weekly_digests_insert_own on public.weekly_digests;
create policy weekly_digests_insert_own on public.weekly_digests
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists weekly_digests_update_own on public.weekly_digests;
create policy weekly_digests_update_own on public.weekly_digests
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists weekly_digests_delete_own on public.weekly_digests;
create policy weekly_digests_delete_own on public.weekly_digests
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.weekly_digests to authenticated;
grant all on table public.weekly_digests to service_role;

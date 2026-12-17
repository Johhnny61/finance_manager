-- Автоматизация копилки: статус/маска/изоляция баланса у операций,
-- калибровка и напоминания у целей, источник у истории копилки,
-- системная категория «Копилка» и обновлённые RPC.

-- ---------------------------------------------------------------------------
-- transactions: статус, маска карты, привязка к копилке, изоляция баланса
-- ---------------------------------------------------------------------------

alter table public.transactions
  add column if not exists status text not null default 'posted';

alter table public.transactions drop constraint if exists transactions_status_check;
alter table public.transactions
  add constraint transactions_status_check check (status in ('posted', 'declined'));

alter table public.transactions add column if not exists card_mask text;

alter table public.transactions
  add column if not exists savings_goal_id uuid references public.savings_goals (id) on delete set null;

alter table public.transactions
  add column if not exists exclude_from_bank_balance boolean not null default false;

create index if not exists transactions_user_exclude_from_bank_balance_idx
  on public.transactions (user_id, exclude_from_bank_balance);

create index if not exists transactions_savings_goal_id_idx
  on public.transactions (savings_goal_id)
  where savings_goal_id is not null;

-- ---------------------------------------------------------------------------
-- savings_goals: калибровка автоучёта и напоминания
-- ---------------------------------------------------------------------------

alter table public.savings_goals add column if not exists match_card_mask text;
alter table public.savings_goals add column if not exists match_outflow_pattern text;

alter table public.savings_goals
  add column if not exists calibration_status text not null default 'pending';
alter table public.savings_goals drop constraint if exists savings_goals_calibration_status_check;
alter table public.savings_goals
  add constraint savings_goals_calibration_status_check
  check (calibration_status in ('pending', 'active', 'skipped'));

alter table public.savings_goals add column if not exists calibration_started_at timestamptz;
alter table public.savings_goals add column if not exists calibration_amount numeric(14, 2);

alter table public.savings_goals
  add column if not exists reminder_enabled boolean not null default false;
alter table public.savings_goals
  add column if not exists reminder_frequency text not null default 'daily';
alter table public.savings_goals drop constraint if exists savings_goals_reminder_frequency_check;
alter table public.savings_goals
  add constraint savings_goals_reminder_frequency_check
  check (reminder_frequency in ('daily', 'weekly', 'monthly'));

alter table public.savings_goals add column if not exists reminder_weekday integer;
alter table public.savings_goals drop constraint if exists savings_goals_reminder_weekday_check;
alter table public.savings_goals
  add constraint savings_goals_reminder_weekday_check
  check (reminder_weekday is null or (reminder_weekday between 1 and 7));

alter table public.savings_goals add column if not exists reminder_day_of_month integer;
alter table public.savings_goals drop constraint if exists savings_goals_reminder_day_of_month_check;
alter table public.savings_goals
  add constraint savings_goals_reminder_day_of_month_check
  check (reminder_day_of_month is null or (reminder_day_of_month between 1 and 31));

alter table public.savings_goals
  add column if not exists reminder_time text not null default '20:00';
alter table public.savings_goals drop constraint if exists savings_goals_reminder_time_check;
alter table public.savings_goals
  add constraint savings_goals_reminder_time_check
  check (reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

alter table public.savings_goals add column if not exists reminder_amount numeric(14, 2);
alter table public.savings_goals add column if not exists next_reminder_at timestamptz;

create index if not exists savings_goals_reminders_due_idx
  on public.savings_goals (reminder_enabled, next_reminder_at)
  where reminder_enabled = true;

-- ---------------------------------------------------------------------------
-- savings_transactions: источник и привязка к банковской операции
-- ---------------------------------------------------------------------------

alter table public.savings_transactions
  add column if not exists source text not null default 'manual';
alter table public.savings_transactions drop constraint if exists savings_transactions_source_check;
alter table public.savings_transactions
  add constraint savings_transactions_source_check
  check (source in ('manual', 'auto'));

alter table public.savings_transactions
  add column if not exists transaction_id uuid references public.transactions (id) on delete set null;

create unique index if not exists savings_transactions_goal_transaction_uidx
  on public.savings_transactions (goal_id, transaction_id)
  where transaction_id is not null;

create index if not exists savings_transactions_transaction_id_idx
  on public.savings_transactions (transaction_id)
  where transaction_id is not null;

-- ---------------------------------------------------------------------------
-- Системная категория «Копилка» (PiggyBank) для каждого пользователя
-- ---------------------------------------------------------------------------

create or replace function public.ensure_savings_category(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_user_id is null then
    return null;
  end if;

  select c.id
  into v_id
  from public.categories c
  where c.user_id = p_user_id
    and lower(btrim(c.name)) = 'копилка'
  order by c.created_at asc
  limit 1;

  if v_id is null then
    insert into public.categories (user_id, name, type, icon, color, sort_order)
    values (
      p_user_id,
      'Копилка',
      'both',
      'piggy-bank',
      '#10b981',
      (
        select coalesce(max(c.sort_order), 0) + 1
        from public.categories c
        where c.user_id = p_user_id or c.user_id is null
      )
    )
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.ensure_savings_category(uuid) from public, anon;
grant execute on function public.ensure_savings_category(uuid) to authenticated, service_role;

insert into public.categories (user_id, name, type, icon, color, sort_order)
select
  p.id,
  'Копилка',
  'both',
  'piggy-bank',
  '#10b981',
  (
    select coalesce(max(c.sort_order), 0) + 1
    from public.categories c
    where c.user_id = p.id or c.user_id is null
  )
from public.profiles p
where not exists (
  select 1
  from public.categories c
  where c.user_id = p.id
    and lower(btrim(c.name)) = 'копилка'
);

create or replace function public.profiles_ensure_savings_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.ensure_savings_category(new.id);
  return new;
end;
$$;

drop trigger if exists profiles_ensure_savings_category on public.profiles;
create trigger profiles_ensure_savings_category
  after insert on public.profiles
  for each row execute function public.profiles_ensure_savings_category();

-- ---------------------------------------------------------------------------
-- savings_apply_transaction: source/transaction_id + дедуп автопополнений
-- ---------------------------------------------------------------------------

drop function if exists public.savings_apply_transaction(uuid, numeric, text, text);

create or replace function public.savings_apply_transaction(
  p_goal_id uuid,
  p_amount numeric,
  p_type text,
  p_note text default '',
  p_source text default 'manual',
  p_transaction_id uuid default null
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
  v_source text := coalesce(nullif(btrim(coalesce(p_source, '')), ''), 'manual');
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
  if v_source not in ('manual', 'auto') then
    raise exception 'Неверный источник операции';
  end if;

  select * into v_goal
  from public.savings_goals
  where id = p_goal_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'Цель не найдена';
  end if;

  if p_transaction_id is not null then
    select * into v_tx
    from public.savings_transactions
    where goal_id = p_goal_id
      and transaction_id = p_transaction_id
    limit 1;

    if found then
      return jsonb_build_object(
        'goal', to_jsonb(v_goal),
        'transaction', to_jsonb(v_tx)
      );
    end if;
  end if;

  v_delta := case when p_type = 'deposit' then p_amount else -p_amount end;
  if v_goal.current_amount + v_delta < 0 then
    raise exception 'Недостаточно средств в копилке';
  end if;

  update public.savings_goals
  set current_amount = current_amount + v_delta
  where id = p_goal_id
  returning * into v_goal;

  insert into public.savings_transactions (
    goal_id, user_id, amount, type, note, source, transaction_id
  )
  values (
    p_goal_id, v_uid, p_amount, p_type, coalesce(p_note, ''), v_source, p_transaction_id
  )
  returning * into v_tx;

  return jsonb_build_object(
    'goal', to_jsonb(v_goal),
    'transaction', to_jsonb(v_tx)
  );
end;
$$;

revoke all on function public.savings_apply_transaction(uuid, numeric, text, text, text, uuid) from public, anon;
grant execute on function public.savings_apply_transaction(uuid, numeric, text, text, text, uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- ingest_claim_transaction: статус, маска, привязка к копилке, изоляция баланса
-- ---------------------------------------------------------------------------

drop function if exists public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean, text, numeric
);

create or replace function public.ingest_claim_transaction(
  p_user_id uuid,
  p_source text,
  p_type text,
  p_amount numeric,
  p_currency text,
  p_category_id uuid,
  p_category_name text,
  p_comment text,
  p_occurred_at timestamptz,
  p_merchant_name text,
  p_raw_text text,
  p_ai_suggested_category boolean,
  p_is_reviewed boolean,
  p_bank text default null,
  p_balance numeric default null,
  p_status text default 'posted',
  p_card_mask text default null,
  p_savings_goal_id uuid default null,
  p_exclude_from_bank_balance boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_amount numeric(14, 2);
  v_existing public.transactions;
  v_updated public.transactions;
  v_category_undefined boolean;
  v_incoming_has_category boolean;
  v_merchant text := nullif(btrim(coalesce(p_merchant_name, '')), '');
  v_raw_text text := nullif(btrim(coalesce(p_raw_text, '')), '');
  v_category_name text := nullif(btrim(coalesce(p_category_name, '')), '');
  v_bank text := nullif(btrim(coalesce(p_bank, '')), '');
  v_balance numeric := case when p_balance is null then null else round(p_balance, 2) end;
  v_status text := coalesce(nullif(btrim(coalesce(p_status, '')), ''), 'posted');
  v_card_mask text := nullif(btrim(coalesce(p_card_mask, '')), '');
  v_exclude boolean := coalesce(p_exclude_from_bank_balance, false);
begin
  if p_user_id is null then
    raise exception 'Не указан пользователь';
  end if;

  if p_type is null or p_type not in ('income', 'expense') then
    raise exception 'Некорректный тип операции';
  end if;

  if p_source is null or btrim(p_source) = '' then
    raise exception 'Некорректный источник операции';
  end if;

  if p_status is null or v_status not in ('posted', 'declined') then
    raise exception 'Некорректный статус операции';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Некорректная сумма';
  end if;

  -- Приводим сумму к той же точности, что и public.transactions.amount,
  -- чтобы 450 и 450.00 давали одинаковый ключ блокировки.
  v_amount := round(p_amount, 2);

  -- Входящая категория считается реальной только если это не «Не разобрано».
  v_incoming_has_category :=
    p_category_id is not null
    and v_category_name is not null
    and lower(v_category_name) <> 'не разобрано';

  perform pg_advisory_xact_lock(
    hashtextextended(p_user_id::text || ':' || p_type || ':' || v_amount::text, 0)
  );

  if p_source in ('apple_wallet', 'bank_push') and v_status = 'posted' then
    select *
    into v_existing
    from public.transactions t
    where t.user_id = p_user_id
      and t.amount = v_amount
      and t.type = p_type
      and t.created_at >= now() - interval '3 minutes'
      and t.source in ('apple_wallet', 'bank_push')
      and t.source <> p_source
      and t.status = 'posted'
    order by t.created_at desc
    limit 1
    for update;

    if found then
      v_category_undefined :=
        v_existing.category_id is null
        or btrim(coalesce(v_existing.category_name, '')) = ''
        or lower(btrim(coalesce(v_existing.category_name, ''))) = 'не разобрано';

      update public.transactions t
      set
        source = 'apple_wallet+bank',
        raw_text = coalesce(nullif(btrim(coalesce(t.raw_text, '')), ''), v_raw_text),
        merchant_name = coalesce(nullif(btrim(coalesce(t.merchant_name, '')), ''), v_merchant),
        bank = coalesce(nullif(btrim(coalesce(t.bank, '')), ''), v_bank),
        balance = case when v_exclude then null else coalesce(t.balance, v_balance) end,
        card_mask = coalesce(t.card_mask, v_card_mask),
        status = case when t.status = 'declined' then t.status else v_status end,
        savings_goal_id = coalesce(t.savings_goal_id, p_savings_goal_id),
        exclude_from_bank_balance = t.exclude_from_bank_balance or v_exclude,
        category_id = case
          when v_category_undefined and v_incoming_has_category then p_category_id
          else t.category_id
        end,
        category_name = case
          when v_category_undefined and v_incoming_has_category then v_category_name
          else t.category_name
        end,
        ai_suggested_category = case
          when p_savings_goal_id is not null then false
          when v_category_undefined and v_incoming_has_category
          then coalesce(p_ai_suggested_category, false)
          else t.ai_suggested_category
        end,
        is_reviewed = case
          when p_savings_goal_id is not null then true
          when v_category_undefined and v_incoming_has_category then false
          else t.is_reviewed
        end
      where t.id = v_existing.id
      returning * into v_updated;

      return jsonb_build_object(
        'merged', true,
        'transaction', to_jsonb(v_updated)
      );
    end if;
  end if;

  insert into public.transactions (
    user_id,
    amount,
    type,
    category_id,
    category_name,
    comment,
    currency,
    source,
    occurred_at,
    is_reviewed,
    merchant_name,
    raw_text,
    bank,
    balance,
    ai_suggested_category,
    status,
    card_mask,
    savings_goal_id,
    exclude_from_bank_balance
  )
  values (
    p_user_id,
    v_amount,
    p_type,
    p_category_id,
    coalesce(v_category_name, 'Не разобрано'),
    coalesce(p_comment, ''),
    coalesce(nullif(btrim(coalesce(p_currency, '')), ''), 'KGS'),
    p_source,
    coalesce(p_occurred_at, now()),
    coalesce(p_is_reviewed, true),
    v_merchant,
    v_raw_text,
    v_bank,
    v_balance,
    coalesce(p_ai_suggested_category, false),
    v_status,
    v_card_mask,
    p_savings_goal_id,
    v_exclude
  )
  returning * into v_updated;

  return jsonb_build_object(
    'merged', false,
    'transaction', to_jsonb(v_updated)
  );
end;
$$;

revoke all on function public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean, text, numeric, text, text, uuid, boolean
) from public, anon, authenticated;

grant execute on function public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean, text, numeric, text, text, uuid, boolean
) to service_role;


-- ---------------------------------------------------------------------------
-- savings_apply_auto_deposit: атомарное автопополнение из ingest-transaction
-- (service_role, идемпотентно по transaction_id)
-- ---------------------------------------------------------------------------

create or replace function public.savings_apply_auto_deposit(
  p_user_id uuid,
  p_goal_id uuid,
  p_amount numeric,
  p_note text default '',
  p_transaction_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_goal public.savings_goals;
  v_tx public.savings_transactions;
begin
  if p_user_id is null then
    raise exception 'Не указан пользователь';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Сумма должна быть больше 0';
  end if;

  select * into v_goal
  from public.savings_goals
  where id = p_goal_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Цель не найдена';
  end if;

  if p_transaction_id is not null then
    select * into v_tx
    from public.savings_transactions
    where goal_id = p_goal_id
      and transaction_id = p_transaction_id
    limit 1;

    if found then
      return jsonb_build_object(
        'goal', to_jsonb(v_goal),
        'transaction', to_jsonb(v_tx),
        'created', false
      );
    end if;
  end if;

  update public.savings_goals
  set current_amount = current_amount + p_amount
  where id = p_goal_id
  returning * into v_goal;

  insert into public.savings_transactions (
    goal_id, user_id, amount, type, note, source, transaction_id
  )
  values (
    p_goal_id,
    p_user_id,
    p_amount,
    'deposit',
    coalesce(p_note, ''),
    'auto',
    p_transaction_id
  )
  returning * into v_tx;

  return jsonb_build_object(
    'goal', to_jsonb(v_goal),
    'transaction', to_jsonb(v_tx),
    'created', true
  );
end;
$$;

revoke all on function public.savings_apply_auto_deposit(uuid, uuid, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.savings_apply_auto_deposit(uuid, uuid, numeric, text, uuid) to service_role;

notify pgrst, 'reload schema';


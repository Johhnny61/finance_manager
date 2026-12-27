-- Этап 2 (P1): атомарное погашение долгов и атомарная калибровка копилки.

-- ---------------------------------------------------------------------------
-- 1. debt_repay: атомарное частичное/полное погашение долга с FOR UPDATE
-- ---------------------------------------------------------------------------

create or replace function public.debt_repay(
  p_debt_id uuid,
  p_amount numeric
)
returns public.debts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_debt public.debts;
  v_next_remaining numeric(14, 2);
  v_settled boolean;
begin
  if v_uid is null then
    raise exception 'Требуется авторизация';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Сумма погашения должна быть больше 0';
  end if;

  select *
  into v_debt
  from public.debts
  where id = p_debt_id
    and user_id = v_uid
  for update;

  if not found then
    raise exception 'Долг не найден';
  end if;

  v_next_remaining := greatest(0, round((v_debt.remaining_amount - p_amount)::numeric, 2));
  v_settled := v_next_remaining <= 0;

  update public.debts
  set
    remaining_amount = v_next_remaining,
    status = case when v_settled then 'settled' else 'open' end,
    settled_at = case when v_settled then coalesce(settled_at, now()) else null end
  where id = p_debt_id
    and user_id = v_uid
  returning * into v_debt;

  return v_debt;
end;
$$;

revoke all on function public.debt_repay(uuid, numeric) from public, anon;
grant execute on function public.debt_repay(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. savings_confirm_calibration: атомарная калибровка копилки в одной транзакции
-- ---------------------------------------------------------------------------

create or replace function public.savings_confirm_calibration(
  p_goal_id uuid,
  p_incoming_id uuid,
  p_outgoing_id uuid default null,
  p_match_card_mask text default null,
  p_match_outflow_pattern text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_goal public.savings_goals;
  v_incoming public.transactions;
  v_outgoing public.transactions;
  v_category_id uuid;
  v_tx public.savings_transactions;
  v_mask text := nullif(btrim(coalesce(p_match_card_mask, '')), '');
  v_pattern text := nullif(btrim(coalesce(p_match_outflow_pattern, '')), '');
begin
  if v_uid is null then
    raise exception 'Требуется авторизация';
  end if;

  select *
  into v_goal
  from public.savings_goals
  where id = p_goal_id
    and user_id = v_uid
  for update;

  if not found then
    raise exception 'Цель не найдена';
  end if;

  select *
  into v_incoming
  from public.transactions
  where id = p_incoming_id
    and user_id = v_uid
  for update;

  if not found then
    raise exception 'Операция не найдена';
  end if;

  if v_incoming.status = 'declined' then
    raise exception 'Отклонённая операция не подходит для калибровки';
  end if;
  if v_incoming.type <> 'income' then
    raise exception 'Для калибровки выберите входящую операцию';
  end if;
  if v_incoming.bank is distinct from v_goal.storage_bank then
    raise exception 'Операция должна быть входящей в банке копилки';
  end if;
  if v_incoming.savings_goal_id is not null and v_incoming.savings_goal_id <> v_goal.id then
    raise exception 'Операция уже привязана к другой копилке';
  end if;

  if p_outgoing_id is not null then
    select *
    into v_outgoing
    from public.transactions
    where id = p_outgoing_id
      and user_id = v_uid
    for update;

    if not found then
      raise exception 'Связанная операция не найдена';
    end if;
    if v_outgoing.status = 'declined' or v_outgoing.type <> 'expense' then
      raise exception 'Связанная операция должна быть списанием';
    end if;
    if v_outgoing.savings_goal_id is not null and v_outgoing.savings_goal_id <> v_goal.id then
      raise exception 'Связанная операция уже привязана к другой копилке';
    end if;
  end if;

  v_category_id := public.ensure_savings_category(v_uid);

  update public.savings_goals
  set
    match_card_mask = coalesce(v_mask, nullif(btrim(coalesce(v_incoming.card_mask, '')), '')),
    match_outflow_pattern = v_pattern,
    calibration_status = 'active'
  where id = v_goal.id
    and user_id = v_uid
  returning * into v_goal;

  update public.transactions
  set
    category_id = v_category_id,
    category_name = 'Копилка',
    comment = v_goal.title,
    is_reviewed = true,
    ai_suggested_category = false,
    savings_goal_id = v_goal.id,
    exclude_from_bank_balance = true,
    balance = null
  where id = v_incoming.id
    and user_id = v_uid
  returning * into v_incoming;

  if v_outgoing.id is not null then
    update public.transactions
    set
      category_id = v_category_id,
      category_name = 'Копилка',
      comment = v_goal.title,
      is_reviewed = true,
      ai_suggested_category = false,
      savings_goal_id = v_goal.id,
      exclude_from_bank_balance = false
    where id = v_outgoing.id
      and user_id = v_uid
    returning * into v_outgoing;
  end if;

  select *
  into v_tx
  from public.savings_transactions
  where goal_id = v_goal.id
    and transaction_id = v_incoming.id
  limit 1;

  if not found then
    update public.savings_goals
    set current_amount = current_amount + v_incoming.amount
    where id = v_goal.id
      and user_id = v_uid
    returning * into v_goal;

    insert into public.savings_transactions (
      goal_id, user_id, amount, type, note, source, transaction_id
    )
    values (
      v_goal.id, v_uid, v_incoming.amount, 'deposit', v_goal.title, 'manual', v_incoming.id
    )
    returning * into v_tx;
  end if;

  return jsonb_build_object(
    'goal', to_jsonb(v_goal),
    'incoming', to_jsonb(v_incoming),
    'outgoing', case when v_outgoing.id is null then null else to_jsonb(v_outgoing) end,
    'savings_transaction', to_jsonb(v_tx)
  );
end;
$$;

revoke all on function public.savings_confirm_calibration(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.savings_confirm_calibration(uuid, uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

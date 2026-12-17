-- Копилка: intents пополнения из TopupSheet, защита от опасных шаблонов
-- match_outflow_pattern и сохранение патча копилки при склейке операций.

-- ---------------------------------------------------------------------------
-- savings_topup_intents: намерение пополнить копилку из банка-источника
-- ---------------------------------------------------------------------------

create table if not exists public.savings_topup_intents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  goal_id uuid not null references public.savings_goals (id) on delete cascade,
  topup_bank text not null check (topup_bank in ('mbank', 'bakai', 'optima', 'simbank', 'demir', 'kicb', 'other')),
  amount numeric(14, 2) null check (amount is null or amount > 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes')
);

create index if not exists savings_topup_intents_lookup_idx
  on public.savings_topup_intents (user_id, topup_bank, expires_at desc);

create index if not exists savings_topup_intents_goal_id_idx
  on public.savings_topup_intents (goal_id, expires_at desc);

alter table public.savings_topup_intents enable row level security;

drop policy if exists savings_topup_intents_select_own on public.savings_topup_intents;
create policy savings_topup_intents_select_own on public.savings_topup_intents
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists savings_topup_intents_insert_own on public.savings_topup_intents;
create policy savings_topup_intents_insert_own on public.savings_topup_intents
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists savings_topup_intents_update_own on public.savings_topup_intents;
create policy savings_topup_intents_update_own on public.savings_topup_intents
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists savings_topup_intents_delete_own on public.savings_topup_intents;
create policy savings_topup_intents_delete_own on public.savings_topup_intents
  for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.savings_topup_intents to authenticated;
grant all on table public.savings_topup_intents to service_role;

-- ---------------------------------------------------------------------------
-- Чистим уже сохранённые опасные/общие шаблоны match_outflow_pattern
-- ---------------------------------------------------------------------------

update public.savings_goals
set match_outflow_pattern = null
where match_outflow_pattern is not null
  and lower(regexp_replace(btrim(match_outflow_pattern), '\s+', ' ', 'g')) in (
    'qr',
    'pay',
    'перевод',
    'перевод по qr',
    'purchase',
    'оплата',
    'пополнение',
    'mb',
    'mbank',
    'bakai',
    'optima',
    'simbank',
    'kg',
    'card',
    'kgs',
    'elqr'
  );

-- ---------------------------------------------------------------------------
-- ingest_claim_transaction: патч копилки (категория/комментарий) при склейке
-- ---------------------------------------------------------------------------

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
        comment = case
          when p_savings_goal_id is not null and p_comment is not null then p_comment
          else t.comment
        end,
        category_id = case
          when p_savings_goal_id is not null and p_category_id is not null then p_category_id
          when v_category_undefined and v_incoming_has_category then p_category_id
          else t.category_id
        end,
        category_name = case
          when p_savings_goal_id is not null and v_category_name is not null then v_category_name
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

notify pgrst, 'reload schema';

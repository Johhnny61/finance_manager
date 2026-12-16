-- Simbank в онбординге + сохранение банка и баланса из банковских пушей.

alter table public.transactions add column if not exists bank text;
alter table public.transactions add column if not exists balance numeric;

do $$
begin
  alter table public.profiles drop constraint if exists profiles_primary_bank_check;
  alter table public.profiles
    add constraint profiles_primary_bank_check
    check (primary_bank in ('mbank', 'bakai', 'optima', 'demir', 'kicb', 'simbank', 'other'));
end $$;

-- Пересоздаём функцию дедупликации с p_bank/p_balance, чтобы новая строка
-- сразу сохраняла распарсенные банк и баланс, а при склейке с Apple Wallet
-- подтягивала их, если у существующей строки их ещё нет.
drop function if exists public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean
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
  p_balance numeric default null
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

  if p_source in ('apple_wallet', 'bank_push') then
    select *
    into v_existing
    from public.transactions t
    where t.user_id = p_user_id
      and t.amount = v_amount
      and t.type = p_type
      and t.created_at >= now() - interval '3 minutes'
      and t.source in ('apple_wallet', 'bank_push')
      and t.source <> p_source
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
        balance = coalesce(t.balance, v_balance),
        category_id = case
          when v_category_undefined and v_incoming_has_category then p_category_id
          else t.category_id
        end,
        category_name = case
          when v_category_undefined and v_incoming_has_category then v_category_name
          else t.category_name
        end,
        ai_suggested_category = case
          when v_category_undefined and v_incoming_has_category
          then coalesce(p_ai_suggested_category, false)
          else t.ai_suggested_category
        end,
        is_reviewed = case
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
    ai_suggested_category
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
    coalesce(p_ai_suggested_category, false)
  )
  returning * into v_updated;

  return jsonb_build_object(
    'merged', false,
    'transaction', to_jsonb(v_updated)
  );
end;
$$;

revoke all on function public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean, text, numeric
) from public, anon, authenticated;

grant execute on function public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean, text, numeric
) to service_role;

notify pgrst, 'reload schema';

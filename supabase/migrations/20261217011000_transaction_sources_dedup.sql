-- Пакет А, субагент 2: источники транзакций, дедупликация Apple Wallet + банк
-- и атомарная склейка через advisory lock.

-- ---------------------------------------------------------------------------
-- Новые поля public.transactions
-- ---------------------------------------------------------------------------

-- source уже существует с миграции 20261215000000; гарантируем default/not null
-- и не трогаем исторические значения ('notification' и т.п.).
alter table public.transactions add column if not exists source text;
update public.transactions set source = 'manual' where source is null or source = '';
alter table public.transactions alter column source set default 'manual';
alter table public.transactions alter column source set not null;

alter table public.transactions add column if not exists merchant_name text;
alter table public.transactions add column if not exists raw_text text;

alter table public.transactions add column if not exists ai_suggested_category boolean;
update public.transactions set ai_suggested_category = false where ai_suggested_category is null;
alter table public.transactions alter column ai_suggested_category set default false;
alter table public.transactions alter column ai_suggested_category set not null;

-- Индекс для поиска потенциальных дублей в окне ±3 минуты.
create index if not exists transactions_dedup_lookup_idx
  on public.transactions (user_id, amount, type, created_at desc);

-- ---------------------------------------------------------------------------
-- Атомарная склейка apple_wallet + bank_push
-- ---------------------------------------------------------------------------
-- Вызывается из Edge Function ingest-transaction через service_role:
--
--   admin.rpc('ingest_claim_transaction', {
--     p_user_id, p_source, p_type, p_amount, p_currency,
--     p_category_id, p_category_name, p_comment, p_occurred_at,
--     p_merchant_name, p_raw_text, p_ai_suggested_category, p_is_reviewed
--   })
--
-- Возвращает jsonb: { "merged": boolean, "transaction": { ... } }.
--
-- Внутри одной транзакции берётся pg_advisory_xact_lock по ключу
-- (user_id, type, amount), поэтому одновременные apple_wallet и bank_push
-- с одинаковой суммой не могут оба вставить новую строку: второй вызов
-- дождётся коммита первого и увидит готовый дубль.
--
-- Склеиваем только разные автоматические источники (apple_wallet <-> bank_push).
-- Повторный запрос того же источника считается отдельной покупкой и не
-- склеивается. Уже склеенная строка (source = 'apple_wallet+bank') повторно
-- не склеивается.
--
-- security invoker + grant только service_role: функция не обходит RLS для
-- обычных пользователей (service_role и так обходит RLS).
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
  p_is_reviewed boolean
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
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean
) from public, anon, authenticated;

grant execute on function public.ingest_claim_transaction(
  uuid, text, text, numeric, text, uuid, text, text, timestamptz, text, text, boolean, boolean
) to service_role;

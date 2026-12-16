-- Приводим public.categories к реальной схеме Supabase:
-- колонка типа называется `type` (не `kind`), добавлен порядок сортировки `sort_order`.

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'categories'
      and column_name = 'kind'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'categories'
      and column_name = 'type'
  ) then
    alter table public.categories rename column kind to type;
  end if;
end $$;

alter table public.categories add column if not exists type text;

-- Если в таблице осталась и старая колонка kind (например, обе колонки
-- существовали одновременно), переносим из неё значения и снимаем NOT NULL,
-- чтобы insert/update с колонкой `type` не падали.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'categories'
      and column_name = 'kind'
  ) then
    update public.categories set type = kind where (type is null or type = '') and kind is not null;
    update public.categories set kind = type where kind is null;
    alter table public.categories alter column kind drop not null;
  end if;
end $$;

update public.categories set type = 'expense' where type is null or type = '';
alter table public.categories alter column type set default 'expense';
alter table public.categories alter column type set not null;

alter table public.categories add column if not exists sort_order integer;
update public.categories set sort_order = 0 where sort_order is null;
alter table public.categories alter column sort_order set default 0;
alter table public.categories alter column sort_order set not null;

create index if not exists categories_sort_order_idx
  on public.categories (sort_order, created_at);

-- Синхронизируем RPC «Умной памяти» с реальной колонкой categories.type
-- и поддерживаем вызов из service_role (ingest-transaction) через p_user_id.
drop function if exists public.upsert_category_rule(text, text, uuid);

create or replace function public.upsert_category_rule(
  p_type text,
  p_pattern text,
  p_category_id uuid,
  p_user_id uuid default null
)
returns public.category_rules
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := coalesce(auth.uid(), p_user_id);
  v_pattern text := btrim(lower(coalesce(p_pattern, '')));
  v_row public.category_rules;
begin
  if v_user_id is null then
    raise exception 'Требуется авторизация';
  end if;

  if p_type not in ('income', 'expense') then
    raise exception 'Некорректный тип операции';
  end if;

  if length(v_pattern) < 2 then
    raise exception 'Слишком короткий шаблон';
  end if;

  if not exists (
    select 1
    from public.categories c
    where c.id = p_category_id
      and (c.user_id is null or c.user_id = v_user_id)
      and (c.type = p_type or c.type = 'both')
  ) then
    raise exception 'Категория недоступна';
  end if;

  insert into public.category_rules (user_id, type, pattern, category_id, hits)
  values (v_user_id, p_type, v_pattern, p_category_id, 1)
  on conflict (user_id, type, pattern)
  do update set
    category_id = excluded.category_id,
    hits = public.category_rules.hits + 1,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.upsert_category_rule(text, text, uuid, uuid) to authenticated;

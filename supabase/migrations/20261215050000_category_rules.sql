-- «Умная память»: правила автокатегоризации по нормализованному описанию операции.

create table if not exists public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  pattern text not null,
  category_id uuid not null references public.categories (id) on delete cascade,
  hits integer not null default 1 check (hits > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint category_rules_user_type_pattern_key unique (user_id, type, pattern)
);

create index if not exists category_rules_user_type_idx
  on public.category_rules (user_id, type);

create or replace function public.touch_category_rules_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists category_rules_set_updated_at on public.category_rules;
create trigger category_rules_set_updated_at
before update on public.category_rules
for each row execute function public.touch_category_rules_updated_at();

alter table public.category_rules enable row level security;

drop policy if exists category_rules_select_own on public.category_rules;
create policy category_rules_select_own on public.category_rules
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists category_rules_insert_own on public.category_rules;
create policy category_rules_insert_own on public.category_rules
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists category_rules_update_own on public.category_rules;
create policy category_rules_update_own on public.category_rules
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists category_rules_delete_own on public.category_rules;
create policy category_rules_delete_own on public.category_rules
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.category_rules from anon;
grant select, insert, update, delete on table public.category_rules to authenticated;

-- Атомарный upsert: повторное подтверждение той же категории увеличивает hits.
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

-- Дубли категории «Не разобрано»: убираем повторы в рамках одной области
-- видимости (системные или конкретного пользователя) и привязываем операции
-- без category_id к существующей категории.

-- 1. Операции с category_name = «Не разобрано» без category_id получают ссылку
-- на подходящую категорию (личную, если есть, иначе системную).
update public.transactions t
set category_id = (
  select c.id
  from public.categories c
  where lower(btrim(c.name)) = 'не разобрано'
    and (c.user_id is null or c.user_id = t.user_id)
  order by (c.user_id is null) asc, c.created_at asc
  limit 1
)
where t.category_id is null
  and lower(btrim(coalesce(t.category_name, ''))) = 'не разобрано'
  and exists (
    select 1
    from public.categories c
    where lower(btrim(c.name)) = 'не разобрано'
      and (c.user_id is null or c.user_id = t.user_id)
  );

-- 2. Переносим операции с дублирующих категорий на оставляемую строку.
with ranked as (
  select
    id,
    user_id,
    row_number() over (
      partition by coalesce(user_id::text, 'system'), lower(btrim(name))
      order by (type = 'both') desc, created_at asc, id asc
    ) as rn
  from public.categories
  where lower(btrim(name)) = 'не разобрано'
),
keepers as (
  select id, user_id
  from ranked
  where rn = 1
)
update public.transactions t
set category_id = keep.id,
    category_name = 'Не разобрано'
from ranked dup
join keepers keep on keep.user_id is not distinct from dup.user_id
where dup.rn > 1
  and t.category_id = dup.id;

-- 3. Удаляем лишние дубликаты категорий.
with ranked as (
  select
    id,
    user_id,
    row_number() over (
      partition by coalesce(user_id::text, 'system'), lower(btrim(name))
      order by (type = 'both') desc, created_at asc, id asc
    ) as rn
  from public.categories
  where lower(btrim(name)) = 'не разобрано'
)
delete from public.categories c
using ranked dup
where c.id = dup.id
  and dup.rn > 1;

-- 4. Если у пользователя есть личная «Не разобрано», операции, ссылающиеся
-- на системную, переводим на личную — именно она показывается в интерфейсе.
update public.transactions t
set category_id = personal.id,
    category_name = 'Не разобрано'
from (
  select distinct on (user_id) id, user_id
  from public.categories
  where user_id is not null
    and lower(btrim(name)) = 'не разобрано'
  order by user_id, (type = 'both') desc, created_at asc, id asc
) personal
where t.user_id = personal.user_id
  and t.category_id in (
    select c.id
    from public.categories c
    where c.user_id is null
      and lower(btrim(c.name)) = 'не разобрано'
  );

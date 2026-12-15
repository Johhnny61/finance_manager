-- Управление категориями: скрытые системные категории в профиле и
-- владельческая защита строк categories на уровне RLS.

alter table public.profiles
  add column if not exists hidden_category_ids text[] not null default '{}';

drop policy if exists categories_select on public.categories;
drop policy if exists categories_insert on public.categories;
drop policy if exists categories_update on public.categories;
drop policy if exists categories_delete on public.categories;

create policy categories_select on public.categories
  for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));

create policy categories_insert on public.categories
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy categories_update on public.categories
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy categories_delete on public.categories
  for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.categories from anon;
grant select, insert, update, delete on table public.categories to authenticated;

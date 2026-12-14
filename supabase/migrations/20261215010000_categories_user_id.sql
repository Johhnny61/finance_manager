alter table public.categories
  add column if not exists user_id uuid references auth.users (id) on delete cascade;

alter table public.categories alter column user_id set default auth.uid();

create index if not exists categories_user_id_idx on public.categories (user_id);

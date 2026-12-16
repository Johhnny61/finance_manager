create extension if not exists "pgcrypto";

-- Категории: в реальной схеме Supabase колонка типа называется `type`
-- (в TypeScript-приложении она маппится в `kind`).
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null check (type in ('income', 'expense', 'both')),
  icon text not null default 'circle',
  color text not null default '#71717a',
  sort_order integer not null default 0,
  user_id uuid references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);

-- Операции: колонка типа также называется `type` (не `kind`).
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade default auth.uid(),
  amount numeric(14, 2) not null check (amount >= 0),
  type text not null check (type in ('income', 'expense')),
  category_id uuid references public.categories (id) on delete set null,
  category_name text not null default 'Прочее',
  comment text not null default '',
  currency text not null default 'KGS',
  source text not null default 'manual',
  occurred_at timestamptz not null default now(),
  is_reviewed boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.categories enable row level security;
alter table public.transactions enable row level security;

create policy "categories_select" on public.categories for select using (true);
create policy "categories_insert" on public.categories for insert with check (true);
create policy "categories_update" on public.categories for update using (true);
create policy "categories_delete" on public.categories for delete using (true);

create policy "transactions_select" on public.transactions for select using (true);
create policy "transactions_insert" on public.transactions for insert with check (true);
create policy "transactions_update" on public.transactions for update using (true);
create policy "transactions_delete" on public.transactions for delete using (true);

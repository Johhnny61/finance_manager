-- Убираем KICB из допустимых банков и очищаем сохранённые значения.
-- Старые миграции не изменяем: пересоздаём check-ограничения здесь.

update public.profiles
set primary_bank = 'mbank'
where primary_bank = 'kicb';

update public.profiles
set tracked_banks = array_remove(tracked_banks, 'kicb')
where 'kicb' = any(tracked_banks);

update public.profiles
set tracked_banks = array[primary_bank]
where cardinality(tracked_banks) = 0;

update public.transactions
set bank = null
where lower(bank) = 'kicb';

update public.savings_goals
set storage_bank = case when topup_bank = 'bakai' then 'mbank' else 'bakai' end
where storage_bank = 'kicb';

update public.savings_goals
set topup_bank = case when storage_bank = 'bakai' then 'mbank' else 'bakai' end
where topup_bank = 'kicb';

alter table public.profiles drop constraint if exists profiles_primary_bank_check;
alter table public.profiles
  add constraint profiles_primary_bank_check
  check (primary_bank in ('mbank', 'bakai', 'optima', 'demir', 'simbank', 'other'));

alter table public.savings_goals drop constraint if exists savings_goals_storage_bank_check;
alter table public.savings_goals drop constraint if exists savings_goals_topup_bank_check;
alter table public.savings_goals
  add constraint savings_goals_storage_bank_check
  check (storage_bank in ('mbank', 'bakai', 'optima', 'simbank', 'demir', 'other'));
alter table public.savings_goals
  add constraint savings_goals_topup_bank_check
  check (topup_bank in ('mbank', 'bakai', 'optima', 'simbank', 'demir', 'other'));

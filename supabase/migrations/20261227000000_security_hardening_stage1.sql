-- Этап 1 (P0): усиление безопасности SECURITY DEFINER функций и атомарное потребление Telegram-сессий.

-- ---------------------------------------------------------------------------
-- 1. ensure_savings_category: запрет вызова для чужого user_id
-- ---------------------------------------------------------------------------

create or replace function public.ensure_savings_category(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_role text := coalesce(auth.role(), '');
begin
  if p_user_id is null then
    return null;
  end if;

  if v_role <> 'service_role' and (auth.uid() is null or p_user_id <> auth.uid()) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select c.id
  into v_id
  from public.categories c
  where c.user_id = p_user_id
    and lower(btrim(c.name)) = 'копилка'
  order by c.created_at asc
  limit 1;

  if v_id is null then
    insert into public.categories (user_id, name, type, icon, color, sort_order)
    values (
      p_user_id,
      'Копилка',
      'both',
      'piggy-bank',
      '#10b981',
      (
        select coalesce(max(c.sort_order), 0) + 1
        from public.categories c
        where c.user_id = p_user_id or c.user_id is null
      )
    )
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

revoke all on function public.ensure_savings_category(uuid) from public, anon;
grant execute on function public.ensure_savings_category(uuid) to authenticated, service_role;

-- Запрет прямого вызова триггер-функции.
revoke all on function public.profiles_ensure_savings_category() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. consume_telegram_login_session: атомарное чтение, consume и зачистка токенов
-- ---------------------------------------------------------------------------

create or replace function public.consume_telegram_login_session(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.telegram_login_sessions;
begin
  if p_token is null or btrim(p_token) = '' then
    return null;
  end if;

  select *
  into v_row
  from public.telegram_login_sessions
  where token = btrim(p_token)
    and status = 'authorized'
    and expires_at > now()
  for update;

  if not found then
    return null;
  end if;

  update public.telegram_login_sessions
  set
    status = 'consumed',
    access_token = null,
    refresh_token = null
  where token = v_row.token;

  return jsonb_build_object(
    'access_token', v_row.access_token,
    'refresh_token', v_row.refresh_token
  );
end;
$$;

revoke all on function public.consume_telegram_login_session(text) from public, anon, authenticated;
grant execute on function public.consume_telegram_login_session(text) to service_role;

notify pgrst, 'reload schema';

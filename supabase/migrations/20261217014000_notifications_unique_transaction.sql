-- Одна транзакция — одно уведомление в Центре уведомлений.
-- Сначала убираем возможные дубли, оставляя самое свежее уведомление по операции.

delete from public.notifications n
using public.notifications keep
where n.transaction_id is not null
  and keep.transaction_id is not null
  and n.user_id = keep.user_id
  and n.transaction_id = keep.transaction_id
  and (
    n.created_at < keep.created_at
    or (n.created_at = keep.created_at and n.id < keep.id)
  );

create unique index if not exists notifications_user_transaction_uidx
  on public.notifications (user_id, transaction_id)
  where transaction_id is not null;

/**
 * Карта файла:
 * - subscribeLockChanges / notifyLockChanges — обновление UI после смены PIN/сессии
 */

type Listener = () => void

const listeners = new Set<Listener>()

/** Подписывает экран блокировки и настройки на изменения. */
export function subscribeLockChanges(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Сообщает, что защита или статус разблокировки изменились. */
export function notifyLockChanges(): void {
  listeners.forEach((listener) => {
    listener()
  })
}

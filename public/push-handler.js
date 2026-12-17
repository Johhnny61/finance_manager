/* Service Worker handler для Web Push (подключается через workbox importScripts). */

self.addEventListener('push', (event) => {
  let payload = {}

  if (event.data) {
    try {
      const parsed = event.data.json()
      if (parsed && typeof parsed === 'object') {
        payload = parsed
      }
    } catch {
      try {
        payload = { body: event.data.text() }
      } catch {
        payload = {}
      }
    }
  }

  const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
  const title =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title
      : 'Мои финансы'
  const body = typeof payload.body === 'string' ? payload.body : ''
  const url =
    typeof payload.url === 'string' && payload.url.trim()
      ? payload.url
      : typeof data.url === 'string' && data.url.trim()
        ? data.url
        : '/'

  const options = {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { ...data, url },
  }

  if (typeof payload.tag === 'string' && payload.tag.trim()) {
    options.tag = payload.tag
    options.renotify = true
  } else if (
    typeof data.transactionId === 'string' &&
    data.transactionId.trim()
  ) {
    // Повторный push по той же операции заменяет старое системное уведомление.
    options.tag = `finance-transaction-${data.transactionId.trim()}`
  } else {
    const kind =
      typeof payload.kind === 'string' && payload.kind.trim()
        ? payload.kind.trim()
        : typeof data.kind === 'string' && data.kind.trim()
          ? data.kind.trim()
          : ''
    if (kind) {
      options.tag = `finance-${kind}`
    }
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clientList) => {
          clientList.forEach((client) => {
            try {
              client.postMessage({
                type: 'push-notification',
                payload: { title, body, url, data },
              })
            } catch {
              // клиент мог быть уже закрыт
            }
          })
        })
        .catch(() => undefined),
    ]),
  )
})

self.addEventListener('message', (event) => {
  const message = event.data && typeof event.data === 'object' ? event.data : null
  if (!message) {
    return
  }

  if (message.type === 'CLEAR_NOTIFICATIONS') {
    event.waitUntil(
      self.registration
        .getNotifications()
        .then((notifications) => {
          notifications.forEach((notification) => notification.close())
        })
        .catch(() => undefined),
    )
    return
  }

  if (message.type === 'CLOSE_NOTIFICATIONS') {
    const notificationIds = new Set(
      Array.isArray(message.notificationIds)
        ? message.notificationIds.filter((id) => typeof id === 'string' && id)
        : [],
    )
    const transactionIds = new Set(
      Array.isArray(message.transactionIds)
        ? message.transactionIds.filter((id) => typeof id === 'string' && id)
        : [],
    )
    if (notificationIds.size === 0 && transactionIds.size === 0) {
      return
    }

    event.waitUntil(
      self.registration
        .getNotifications()
        .then((notifications) => {
          notifications.forEach((notification) => {
            const data =
              notification.data && typeof notification.data === 'object'
                ? notification.data
                : {}
            const notificationId =
              typeof data.notificationId === 'string' ? data.notificationId : ''
            const transactionId =
              typeof data.transactionId === 'string' ? data.transactionId : ''
            if (
              (notificationId && notificationIds.has(notificationId)) ||
              (transactionId && transactionIds.has(transactionId))
            ) {
              notification.close()
            }
          })
        })
        .catch(() => undefined),
    )
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const data = event.notification.data || {}
  const transactionId =
    typeof data.transactionId === 'string' && data.transactionId.trim()
      ? data.transactionId.trim()
      : ''
  const rawUrl = typeof data.url === 'string' && data.url.trim() ? data.url : '/'

  let requestedUrl
  try {
    const parsed = new URL(rawUrl, self.location.origin)
    requestedUrl =
      parsed.origin === self.location.origin
        ? parsed
        : new URL('/', self.location.origin)
  } catch {
    requestedUrl = new URL('/', self.location.origin)
  }

  // Если ссылка ведёт на конкретный экран (например /debts?confirm=...),
  // не подменяем её на карточку операции из-за transactionId.
  const hasCustomUrl =
    requestedUrl.pathname !== '/' ||
    requestedUrl.search.length > 0 ||
    requestedUrl.hash.length > 0
  const useTransactionMessage = Boolean(transactionId) && !hasCustomUrl
  const targetUrl = useTransactionMessage
    ? new URL(`/?tx=${encodeURIComponent(transactionId)}`, self.location.origin)
    : requestedUrl

  const targetPath = `${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })

      for (const client of clientList) {
        let sameOrigin = false
        try {
          sameOrigin = new URL(client.url).origin === self.location.origin
        } catch {
          sameOrigin = false
        }
        if (!sameOrigin) {
          continue
        }

        try {
          if ('focus' in client) {
            await client.focus()
          }
        } catch {
          // фокус мог не сработать — всё равно пробуем открыть операцию
        }

        let handled = false
        if (useTransactionMessage) {
          try {
            client.postMessage({ type: 'OPEN_TRANSACTION', transactionId })
            handled = true
          } catch {
            // клиент мог быть уже закрыт — пробуем следующий или откроем новое окно
          }
        } else {
          try {
            if ('navigate' in client) {
              await client.navigate(targetUrl.href)
              handled = true
            } else {
              client.postMessage({ type: 'push-navigate', url: targetPath })
              handled = true
            }
          } catch {
            try {
              client.postMessage({ type: 'push-navigate', url: targetPath })
              handled = true
            } catch {
              // игнорируем и пробуем открыть новое окно
            }
          }
        }

        if (handled) {
          return
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl.href)
      }
    })(),
  )
})

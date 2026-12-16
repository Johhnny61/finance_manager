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
  } else if (typeof payload.kind === 'string' && payload.kind.trim()) {
    options.tag = `finance-${payload.kind}`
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

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const data = event.notification.data || {}
  const transactionId =
    typeof data.transactionId === 'string' && data.transactionId.trim()
      ? data.transactionId.trim()
      : ''
  const rawUrl = typeof data.url === 'string' && data.url.trim() ? data.url : '/'

  let targetUrl
  try {
    const parsed = new URL(rawUrl, self.location.origin)
    targetUrl =
      parsed.origin === self.location.origin
        ? parsed
        : new URL('/', self.location.origin)
  } catch {
    targetUrl = new URL('/', self.location.origin)
  }

  if (transactionId) {
    targetUrl = new URL(
      `/?tx=${encodeURIComponent(transactionId)}`,
      self.location.origin,
    )
  }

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
        if (transactionId) {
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

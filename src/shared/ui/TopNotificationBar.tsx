/**
 * Карта файла:
 * - TopNotificationBar — фиксированный колокольчик с бейджем непрочитанных
 * - По нажатию открывает верхнюю выпадающую панель уведомлений и Web Push
 */

import { Bell, CheckCheck, Loader2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { triggerHaptic } from '@/lib/haptics'
import {
  useNotifications,
  usePushSubscription,
  type AppNotification,
} from '@/modules/notifications'
import { cn } from '@/shared/lib/cn'
import { usePresence } from '@/shared/lib/usePresence'
import { Toggle } from '@/shared/ui/Toggle'

const PANEL_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const PANEL_TRANSITION = `300ms ${PANEL_EASING}`

function formatNotificationTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }

  const now = new Date()
  const diffMinutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  if (diffMinutes < 0) {
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  }
  if (diffMinutes < 1) {
    return 'Только что'
  }
  if (diffMinutes < 60) {
    return `${diffMinutes} мин назад`
  }

  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === now.toDateString()) {
    return time
  }

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) {
    return `Вчера, ${time}`
  }

  const day = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
  return `${day}, ${time}`
}

export function TopNotificationBar() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const mounted = usePresence(open, 300)
  const [visible, setVisible] = useState(false)
  const [markingAll, setMarkingAll] = useState(false)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)

  const { notifications, unreadCount, loading, refresh, markRead, markAllRead } =
    useNotifications()
  const push = usePushSubscription()

  useEffect(() => {
    if (!open) {
      setVisible(false)
      return
    }

    void refresh()

    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        setVisible(true)
      })
    })

    return () => {
      window.cancelAnimationFrame(firstFrame)
      if (secondFrame) {
        window.cancelAnimationFrame(secondFrame)
      }
    }
  }, [open, refresh])

  useEffect(() => {
    if (!open) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    window.addEventListener('keydown', onKeyDown)

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusTimer = window.setTimeout(() => closeButtonRef.current?.focus(), 80)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.clearTimeout(focusTimer)
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      return
    }

    const onServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; url?: unknown } | null
      if (!data || data.type !== 'push-navigate' || typeof data.url !== 'string') {
        return
      }
      setOpen(false)
      if (/^https?:\/\//i.test(data.url)) {
        window.location.href = data.url
      } else {
        navigate(data.url.startsWith('/') ? data.url : `/${data.url}`)
      }
    }

    navigator.serviceWorker.addEventListener('message', onServiceWorkerMessage)
    return () => {
      navigator.serviceWorker.removeEventListener('message', onServiceWorkerMessage)
    }
  }, [navigate])

  const handleNotificationClick = (item: AppNotification) => {
    triggerHaptic('light')
    if (item.read_at === null) {
      void markRead(item.id)
    }
    setOpen(false)

    const rawUrl = item.url.trim() || '/'
    if (rawUrl.startsWith('/')) {
      navigate(rawUrl)
      return
    }
    if (/^https?:\/\//i.test(rawUrl)) {
      window.location.href = rawUrl
      return
    }
    navigate('/')
  }

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0 || notifications.length === 0) {
      return
    }
    setMarkingAll(true)
    try {
      await markAllRead()
    } finally {
      setMarkingAll(false)
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={
          unreadCount > 0 ? `Уведомления, непрочитанных: ${unreadCount}` : 'Уведомления'
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          triggerHaptic('light')
          setOpen((current) => !current)
        }}
        className="fixed right-4 top-[calc(0.75rem_+_env(safe-area-inset-top))] z-30 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-zinc-900/60 text-zinc-300 shadow-lg backdrop-blur-xl transition-transform duration-150 active:scale-95"
      >
        <Bell size={18} />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-black"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {mounted
        ? createPortal(
            <div
              className={cn(
                'fixed inset-0 z-50 flex justify-center',
                !visible && 'pointer-events-none',
              )}
            >
              <button
                type="button"
                aria-label="Закрыть уведомления"
                tabIndex={-1}
                onClick={() => setOpen(false)}
                className="absolute inset-0 bg-black/75 backdrop-blur-sm"
                style={{
                  opacity: visible ? 1 : 0,
                  transition: `opacity ${PANEL_TRANSITION}`,
                }}
              />

              <div
                role="dialog"
                aria-modal="true"
                aria-label="Уведомления"
                className="relative mx-4 mt-[calc(0.75rem_+_env(safe-area-inset-top))] flex max-h-[calc(100dvh_-_env(safe-area-inset-top)_-_5.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-white/10 bg-zinc-900 shadow-2xl"
                style={{
                  transform: visible
                    ? 'translate3d(0, 0, 0)'
                    : 'translate3d(0, -110%, 0)',
                  opacity: visible ? 1 : 0,
                  transition: `transform ${PANEL_TRANSITION}, opacity 220ms ease`,
                  willChange: 'transform, opacity',
                  backfaceVisibility: 'hidden',
                }}
              >
                <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-4">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300">
                      <Bell size={16} />
                    </span>
                    <h2 className="truncate text-[17px] font-semibold text-white">
                      Уведомления
                    </h2>
                  </div>
                  <button
                    ref={closeButtonRef}
                    type="button"
                    aria-label="Закрыть"
                    onClick={() => setOpen(false)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
                  >
                    <X size={17} />
                  </button>
                </div>

                <div className="mx-4 mb-3 shrink-0 rounded-2xl bg-zinc-800/60 p-3.5 ring-1 ring-white/5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-zinc-100">
                        Web Push на этом устройстве
                      </p>
                      <p className="mt-0.5 text-[12px] leading-snug text-zinc-500">
                        {push.hint}
                      </p>
                    </div>
                    <Toggle
                      checked={push.enabled}
                      disabled={!push.canToggle}
                      onChange={(next) => void push.toggle(next)}
                      ariaLabel="Web Push на этом устройстве"
                    />
                  </div>
                  {push.error ? (
                    <p role="alert" className="mt-2 text-[12px] leading-snug text-red-400">
                      {push.error}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2">
                  <span className="text-[12px] text-zinc-500">
                    {unreadCount > 0 ? `Непрочитанных: ${unreadCount}` : 'Все прочитаны'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    disabled={
                      unreadCount === 0 || notifications.length === 0 || markingAll
                    }
                    className="flex items-center gap-1.5 rounded-full bg-zinc-800 px-3 py-1.5 text-[12px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
                  >
                    {markingAll ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <CheckCheck size={13} />
                    )}
                    Прочитать все
                  </button>
                </div>

                <div
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
                  style={{
                    overscrollBehavior: 'contain',
                    WebkitOverflowScrolling: 'touch',
                  }}
                >
                  {loading && notifications.length === 0 ? (
                    <div className="flex flex-col items-center px-4 py-10 text-center">
                      <Loader2 size={20} className="animate-spin text-zinc-500" />
                      <p className="mt-3 text-[13px] text-zinc-500">
                        Загружаем уведомления…
                      </p>
                    </div>
                  ) : notifications.length === 0 ? (
                    <div className="flex flex-col items-center px-4 py-9 text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-300">
                        <Bell size={20} />
                      </span>
                      <p className="mt-3 text-[14px] font-medium text-zinc-300">
                        Пока нет уведомлений
                      </p>
                      <p className="mt-1 max-w-[260px] text-[13px] leading-relaxed text-zinc-500">
                        Здесь появятся сообщения о новых операциях и подсказки, что
                        это было
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {notifications.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNotificationClick(item)}
                          className={cn(
                            'flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors duration-150 active:scale-[0.99]',
                            item.read_at === null
                              ? 'bg-zinc-800/80 hover:bg-zinc-800'
                              : 'bg-transparent hover:bg-zinc-800/40',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                              item.read_at === null ? 'bg-red-500' : 'bg-transparent',
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-2">
                              <span
                                className={cn(
                                  'text-[14px] leading-snug',
                                  item.read_at === null
                                    ? 'font-semibold text-white'
                                    : 'font-medium text-zinc-300',
                                )}
                              >
                                {item.title}
                              </span>
                              <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-zinc-500">
                                {formatNotificationTime(item.created_at)}
                              </span>
                            </span>
                            {item.body ? (
                              <span className="mt-0.5 line-clamp-3 block text-[13px] leading-relaxed text-zinc-400">
                                {item.body}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

/**
 * Карта файла:
 * - ElqrCard — тёмная карточка «Мои финансы · QR для оплаты» с белой
 *   подложкой QR, центральным логотипом и бейджем ELQR
 */

import QRCodeStyling from 'qr-code-styling'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { loadElqrBadgeIcon, loadElqrLogoBadge } from '../lib/logo'
import { createElqrQrOptions } from '../lib/qrTheme'

interface ElqrCardProps {
  link: string
  customLogo?: string | null
}

const QR_SIZE = 280

function ElqrIconFallback({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="elqr-fallback-gradient" x1="0" y1="0" x2="24" y2="24">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#2dd4bf" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#elqr-fallback-gradient)" />
      <rect x="6" y="6" width="5" height="5" rx="1.2" fill="#ffffff" />
      <rect x="13" y="6" width="5" height="5" rx="1.2" fill="#ffffff" fillOpacity="0.85" />
      <rect x="6" y="13" width="5" height="5" rx="1.2" fill="#ffffff" fillOpacity="0.85" />
      <rect x="13.5" y="13.5" width="4" height="4" rx="1.2" fill="#111827" />
    </svg>
  )
}

function ElqrBadge() {
  const [icon, setIcon] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadElqrBadgeIcon().then((result) => {
      if (!cancelled) {
        setIcon(result)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mt-2 flex justify-center">
      <div className="inline-flex items-center gap-2 rounded-full bg-zinc-100 px-4 py-1.5">
        {icon ? (
          <img
            src={icon}
            alt=""
            aria-hidden="true"
            className="h-6 w-6 shrink-0 object-contain"
          />
        ) : (
          <ElqrIconFallback className="h-6 w-6 shrink-0" />
        )}
        <span className="text-[17px] font-bold leading-none tracking-tight text-[#111827]">
          ELQR
        </span>
      </div>
    </div>
  )
}

export function ElqrCard({ link, customLogo }: ElqrCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const qrRef = useRef<QRCodeStyling | null>(null)
  const linkRef = useRef(link)
  const customLogoRef = useRef(customLogo)
  const [ready, setReady] = useState(false)
  const [opacity, setOpacity] = useState(0)
  const [renderError, setRenderError] = useState(false)

  useEffect(() => {
    linkRef.current = link
  }, [link])

  useEffect(() => {
    customLogoRef.current = customLogo
  }, [customLogo])

  useEffect(() => {
    let cancelled = false
    let frame = 0
    const container = containerRef.current
    if (!container) {
      return
    }

    const setup = async () => {
      const logo = await loadElqrLogoBadge(customLogoRef.current)
      if (cancelled) {
        return
      }
      const target = containerRef.current
      if (!target) {
        return
      }

      try {
        const qr = new QRCodeStyling(createElqrQrOptions(linkRef.current, logo, QR_SIZE))
        qrRef.current = qr
        target.replaceChildren()
        qr.append(target)
        setRenderError(false)
        setReady(true)
        frame = window.requestAnimationFrame(() => setOpacity(1))
      } catch {
        if (!cancelled) {
          setRenderError(true)
          setReady(false)
        }
      }
    }

    void setup()

    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
      qrRef.current = null
      container.replaceChildren()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const qr = qrRef.current
    if (!qr) {
      return
    }

    void loadElqrLogoBadge(customLogo).then((logo) => {
      if (cancelled || qrRef.current !== qr) {
        return
      }
      try {
        qr.update({ image: logo ?? undefined })
      } catch {
        setRenderError(true)
      }
    })

    return () => {
      cancelled = true
    }
  }, [customLogo])

  useEffect(() => {
    if (!link) {
      return
    }
    const qr = qrRef.current
    if (!qr) {
      return
    }

    let failed = false
    try {
      qr.update({ data: link })
    } catch {
      failed = true
    }

    let settleFrame = 0
    const startFrame = window.requestAnimationFrame(() => {
      if (failed) {
        setRenderError(true)
        return
      }
      setRenderError(false)
      setOpacity(0.55)
      settleFrame = window.requestAnimationFrame(() => setOpacity(1))
    })

    return () => {
      window.cancelAnimationFrame(startFrame)
      if (settleFrame) {
        window.cancelAnimationFrame(settleFrame)
      }
    }
  }, [link])

  const showPlaceholder = !ready || renderError

  return (
    <div className="relative mx-auto w-full max-w-[360px] overflow-hidden rounded-[32px] border border-white/5 bg-black p-4 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[62%] bg-[radial-gradient(70%_100%_at_50%_0%,rgba(82,82,91,0.48),rgba(24,24,27,0.18)_55%,transparent_100%)]"
      />
      <div className="relative">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <span className="text-[19px] font-bold leading-none tracking-tight text-zinc-50">
            Мои финансы
          </span>
          <span className="text-[12px] font-medium leading-none text-zinc-500">
            QR для оплаты
          </span>
        </div>

        <div className="mt-4 rounded-[26px] bg-white p-4 shadow-[0_20px_60px_-24px_rgba(0,0,0,0.85)]">
          <div
            role="img"
            aria-label="QR-код для оплаты"
            className="relative mx-auto aspect-square w-full max-w-[280px]"
          >
            <div
              ref={containerRef}
              className={cn(
                'w-full transition-opacity duration-200 ease-out',
                '[&>canvas]:block [&>canvas]:h-auto [&>canvas]:w-full',
              )}
              style={{ opacity }}
            />
            {showPlaceholder ? (
              <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-zinc-100 px-6 text-center text-[13px] font-medium text-zinc-400">
                {renderError ? 'Не удалось нарисовать QR' : 'Собираем QR…'}
              </div>
            ) : null}
          </div>

          <ElqrBadge />
        </div>
      </div>
    </div>
  )
}

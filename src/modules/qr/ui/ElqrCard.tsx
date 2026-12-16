/**
 * Карта файла:
 * - ElqrCard — белая iOS-карточка только с QR (H, rounded, логотип по центру)
 */

import QRCodeStyling from 'qr-code-styling'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import { loadElqrLogoBadge } from '../lib/logo'
import { createElqrQrOptions } from '../lib/qrTheme'

interface ElqrCardProps {
  link: string
}

const QR_SIZE = 300

export function ElqrCard({ link }: ElqrCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const qrRef = useRef<QRCodeStyling | null>(null)
  const linkRef = useRef(link)
  const [ready, setReady] = useState(false)
  const [opacity, setOpacity] = useState(0)
  const [renderError, setRenderError] = useState(false)

  useEffect(() => {
    linkRef.current = link
  }, [link])

  useEffect(() => {
    let cancelled = false
    let frame = 0
    const container = containerRef.current
    if (!container) {
      return
    }

    const setup = async () => {
      const logo = await loadElqrLogoBadge()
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
    if (!link) {
      return
    }
    const qr = qrRef.current
    if (!qr) {
      return
    }

    try {
      setOpacity(0.55)
      qr.update({ data: link })
      setRenderError(false)
    } catch {
      setRenderError(true)
      return
    }

    const frame = window.requestAnimationFrame(() => setOpacity(1))
    return () => window.cancelAnimationFrame(frame)
  }, [link])

  const showPlaceholder = !ready || renderError

  return (
    <div className="mx-auto w-full max-w-[340px] rounded-[32px] bg-white p-4 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]">
      <div
        role="img"
        aria-label="QR-код для оплаты"
        className="relative mx-auto aspect-square w-full max-w-[300px]"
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
    </div>
  )
}

/**
 * Карта файла:
 * - SavingsQr — компактный QR-код ссылки пополнения копилки (qr-code-styling)
 */

import QRCodeStyling from 'qr-code-styling'
import { useEffect, useRef } from 'react'

interface SavingsQrProps {
  link: string
}

export function SavingsQr({ link }: SavingsQrProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const qrRef = useRef<QRCodeStyling | null>(null)
  const initialLinkRef = useRef(link)

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const qr = new QRCodeStyling({
      width: 220,
      height: 220,
      type: 'canvas',
      data: initialLinkRef.current,
      margin: 8,
      qrOptions: { errorCorrectionLevel: 'M' },
      dotsOptions: { color: '#18181b', type: 'rounded' },
      cornersSquareOptions: { color: '#18181b', type: 'extra-rounded' },
      cornersDotOptions: { color: '#18181b' },
      backgroundOptions: { color: '#ffffff' },
    })
    qrRef.current = qr
    container.replaceChildren()
    try {
      qr.append(container)
    } catch {
      // Контейнер может быть уже размонтирован.
    }
    return () => {
      qrRef.current = null
      container.replaceChildren()
    }
  }, [])

  useEffect(() => {
    if (!link) {
      return
    }
    try {
      qrRef.current?.update({ data: link })
    } catch {
      // Игнорируем ошибки перерисовки QR.
    }
  }, [link])

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label="QR-код для пополнения копилки"
      className="mx-auto w-[220px] max-w-full overflow-hidden rounded-2xl [&>canvas]:block [&>canvas]:h-auto [&>canvas]:w-full"
    />
  )
}

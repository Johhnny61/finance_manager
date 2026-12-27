/**
 * Карта файла:
 * - SplitReceiptTab — вкладка «Сплит чека»: фото/галерея, сжатие, Gemini Vision,
 *   ручной fallback, автосохранение черновика, округление долей и два режима деления
 * - onShowQr(amount, comment) открывает генератор QR на вкладке «Мой QR»
 */

import { Camera, ImagePlus, Loader2, Pencil, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { isSupabaseConfigured } from '@/shared/api/env'
import { cn } from '@/shared/lib/cn'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import type { Receipt, ReceiptBusyState, RoundingMode, SplitMode } from './model/types'
import { analyzeReceiptImage } from './api/splitApi'
import { clearSplitDraft, loadSplitDraft, saveSplitDraft } from './lib/draftStorage'
import { compressImageFile } from './lib/image'
import { EqualSplitPanel } from './ui/EqualSplitPanel'
import { ItemizedSplitPanel } from './ui/ItemizedSplitPanel'
import { ManualReceiptForm } from './ui/ManualReceiptForm'
import { ReceiptSummary } from './ui/ReceiptSummary'

interface SplitReceiptTabProps {
  onShowQr: (amount: number, comment?: string) => void
}

const MODE_OPTIONS: ReadonlyArray<{ value: SplitMode; label: string }> = [
  { value: 'equal', label: 'Поровну на всех' },
  { value: 'itemized', label: 'Каждый платит за своё' },
]

const ROUNDING_OPTIONS: ReadonlyArray<{ value: RoundingMode; label: string }> = [
  { value: 'exact', label: 'Точно' },
  { value: 'unit', label: 'До 1 сом' },
  { value: 'ten', label: 'До 10 сом' },
]

export function SplitReceiptTab({ onShowQr }: SplitReceiptTabProps) {
  const [initialDraft] = useState(() => loadSplitDraft())
  const [receipt, setReceipt] = useState<Receipt | null>(initialDraft?.receipt ?? null)
  const [receiptKey, setReceiptKey] = useState(0)
  const [mode, setMode] = useState<SplitMode>(initialDraft?.mode ?? 'equal')
  const [rounding, setRounding] = useState<RoundingMode>(initialDraft?.rounding ?? 'exact')
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState<ReceiptBusyState>(null)
  const [error, setError] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)

  const demoMode = !isSupabaseConfigured()

  useEffect(() => {
    if (!receipt) {
      return
    }
    saveSplitDraft({ receipt, mode, rounding })
  }, [receipt, mode, rounding])

  const handleFile = async (file: File) => {
    if (busy) {
      return
    }

    setError(null)
    setPreviewUrl(null)
    setBusy('compressing')

    try {
      const compressed = await compressImageFile(file)
      setPreviewUrl(compressed.dataUrl)
      setBusy('analyzing')

      const parsed = await analyzeReceiptImage({
        base64: compressed.base64,
        mimeType: compressed.mimeType,
      })

      setReceipt(parsed)
      setReceiptKey((current) => current + 1)
      setMode('equal')
      triggerHaptic('success')
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Не удалось обработать чек. Попробуйте другое фото или добавьте позиции вручную.',
      )
      triggerHaptic('light')
    } finally {
      setBusy(null)
    }
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) {
      void handleFile(file)
    }
  }

  const handleManualCreate = (nextReceipt: Receipt) => {
    setReceipt(nextReceipt)
    setReceiptKey((current) => current + 1)
    setPreviewUrl(null)
    setManual(false)
    setError(null)
    setMode('equal')
  }

  const handleUpdateReceipt = (nextReceipt: Receipt) => {
    setReceipt(nextReceipt)
  }

  const resetReceipt = () => {
    clearSplitDraft()
    setReceipt(null)
    setPreviewUrl(null)
    setError(null)
    setManual(false)
    setMode('equal')
    setRounding('exact')
    setReceiptKey((current) => current + 1)
    triggerHaptic('light')
  }

  if (receipt) {
    return (
      <div className="space-y-4">
        <ReceiptSummary
          receipt={receipt}
          previewUrl={previewUrl}
          onChangeReceipt={resetReceipt}
          onUpdateReceipt={handleUpdateReceipt}
        />

        <div className="space-y-2.5">
          <div>
            <p className="mb-2 px-1 text-[13px] font-medium text-zinc-500">
              Как делим?
            </p>
            <SegmentedControl
              value={mode}
              options={MODE_OPTIONS}
              onChange={setMode}
              compact
            />
            <p className="mt-2 px-1 text-[11px] leading-snug text-zinc-600">
              {mode === 'equal'
                ? 'Сумма чека с учётом сбора, скидки и чаевых делится на всех.'
                : 'Каждый платит за свои позиции плюс пропорциональные сбор, скидку и чаевые.'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="px-1 text-[11px] text-zinc-500">Округление:</span>
            {ROUNDING_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setRounding(option.value)
                  triggerHaptic('selection')
                }}
                className={cn(
                  'h-8 rounded-full px-3 text-[12px] font-medium transition-colors',
                  rounding === option.value
                    ? 'bg-white text-black'
                    : 'bg-zinc-900 text-zinc-400',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className={mode === 'equal' ? 'block' : 'hidden'}>
          <EqualSplitPanel
            key={`equal-${receiptKey}`}
            receipt={receipt}
            rounding={rounding}
            onShowQr={onShowQr}
          />
        </div>

        <div className={mode === 'itemized' ? 'block' : 'hidden'}>
          <ItemizedSplitPanel
            key={`itemized-${receiptKey}`}
            receipt={receipt}
            rounding={rounding}
            onShowQr={onShowQr}
          />
        </div>
      </div>
    )
  }

  if (manual) {
    return (
      <ManualReceiptForm
        onCancel={() => setManual(false)}
        onCreate={handleManualCreate}
      />
    )
  }

  return (
    <section className="rounded-3xl bg-zinc-900 p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-white">
          <Sparkles size={20} />
        </div>
        <div className="min-w-0">
          <h2 className="text-[19px] font-bold tracking-tight">AI-сплит чека</h2>
          <p className="mt-1 text-[12px] leading-snug text-zinc-500">
            Сфотографируйте чек — AI найдёт позиции и сервисный сбор. Дальше
            разделите счёт поровну или по блюдам.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          disabled={busy !== null}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-semibold text-black transition-transform duration-150 active:scale-[0.98] disabled:opacity-40"
        >
          <Camera size={18} />
          Сфотографировать чек
        </button>
        <button
          type="button"
          onClick={() => galleryInputRef.current?.click()}
          disabled={busy !== null}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800 text-[15px] font-semibold text-white transition-transform duration-150 active:scale-[0.98] disabled:opacity-40"
        >
          <ImagePlus size={18} />
          Загрузить из галереи
        </button>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleInputChange}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleInputChange}
      />

      {busy ? (
        <div className="mt-3 flex items-center gap-3 rounded-2xl bg-zinc-800/70 p-3">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Превью чека"
              className="h-12 w-12 shrink-0 rounded-xl object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-400">
              <Loader2 size={20} className="animate-spin" />
            </div>
          )}
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[14px] font-medium text-white">
              {busy === 'compressing' ? (
                <Loader2 size={15} className="shrink-0 animate-spin" />
              ) : null}
              {busy === 'compressing' ? 'Сжимаем фото…' : 'AI читает чек…'}
            </p>
            <p className="text-[11px] text-zinc-500">
              {busy === 'compressing'
                ? 'Уменьшаем размер, чтобы отправить быстрее'
                : 'Обычно занимает 5–15 секунд'}
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-2xl bg-red-500/10 px-3 py-2 text-[12px] leading-snug text-red-300">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => {
          setError(null)
          setManual(true)
        }}
        disabled={busy !== null}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-800/70 text-[13px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.98] disabled:opacity-40"
      >
        <Pencil size={15} />
        Ввести позиции вручную
      </button>

      {demoMode ? (
        <p className="mt-3 rounded-2xl bg-amber-400/10 px-3 py-2 text-[11px] leading-snug text-amber-300">
          Демо-режим: AI-распознавание станет доступно после подключения Supabase.
          Сейчас можно добавить позиции вручную.
        </p>
      ) : null}

      <p className="mt-3 text-center text-[11px] leading-snug text-zinc-600">
        Фото используется только для распознавания чека.
      </p>
    </section>
  )
}

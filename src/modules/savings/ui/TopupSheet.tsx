/**
 * Карта файла:
 * - SavingsTopupSheet — пополнение копилки: сумма, выбор банка-источника
 *   (без банка копилки), QR-ссылка, «Сохранить QR» (PNG/Web Share/iOS),
 *   «Открыть в приложении банка», «Зачислить в прогресс»
 */

import { Download, ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildSavingsTopupPayload } from '@/lib/elqr'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'
import { BANK_DISPLAY_ORDER, BANK_SHORT_LABELS } from '@/shared/model/banks'
import type { DbBankId, DbSavingsGoal } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { savingsService } from '../api/savingsService'
import {
  buildSavingsQrFile,
  downloadQrFile,
  isIosDevice,
  tryShareQrFile,
} from '../lib/qrImage'
import { SavingsQr } from './SavingsQr'

function parseAmountText(value: string): number {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  const parsed = Number(normalized)
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0
}

function resolveSourceBank(goal: DbSavingsGoal, primaryBank: DbBankId): DbBankId {
  if (goal.topup_bank !== goal.storage_bank) {
    return goal.topup_bank
  }
  if (primaryBank !== goal.storage_bank) {
    return primaryBank
  }
  return (
    BANK_DISPLAY_ORDER.find((bank) => bank !== goal.storage_bank) ?? 'mbank'
  )
}

interface SavingsTopupSheetProps {
  goal: DbSavingsGoal | null
  primaryBank: DbBankId
  onClose: () => void
  onUpdated?: (goal: DbSavingsGoal) => void
}

export function SavingsTopupSheet({
  goal,
  primaryBank,
  onClose,
  onUpdated,
}: SavingsTopupSheetProps) {
  const [shownGoal, setShownGoal] = useState<DbSavingsGoal | null>(goal)
  const [amountText, setAmountText] = useState('')
  const [sourceBank, setSourceBank] = useState<DbBankId>('mbank')
  const [qrState, setQrState] = useState<{
    key: string
    link: string
    error: string
  } | null>(null)
  const [error, setError] = useState('')
  const [applying, setApplying] = useState(false)
  const [qrBusy, setQrBusy] = useState(false)
  const [qrNotice, setQrNotice] = useState('')
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null)
  const qrPreviewUrlRef = useRef<string | null>(null)

  const clearQrPreview = () => {
    if (qrPreviewUrlRef.current) {
      URL.revokeObjectURL(qrPreviewUrlRef.current)
      qrPreviewUrlRef.current = null
    }
    setQrPreviewUrl(null)
  }

  useEffect(
    () => () => {
      if (qrPreviewUrlRef.current) {
        URL.revokeObjectURL(qrPreviewUrlRef.current)
        qrPreviewUrlRef.current = null
      }
    },
    [],
  )

  const [prevGoalKey, setPrevGoalKey] = useState<string | null>(null)
  const goalKey = goal ? `${goal.id}:${primaryBank}` : null
  if (goalKey !== prevGoalKey) {
    setPrevGoalKey(goalKey)
    if (goal) {
      setShownGoal(goal)
      setAmountText('')
      setSourceBank(resolveSourceBank(goal, primaryBank))
      setQrState(null)
      setError('')
      setApplying(false)
      setQrBusy(false)
      setQrNotice('')
      setQrPreviewUrl(null)
    }
  }

  const active = goal ?? shownGoal
  const amount = useMemo(() => parseAmountText(amountText), [amountText])

  const registerTopupIntent = () => {
    if (!active) {
      return
    }
    try {
      void savingsService
        .createTopupIntent(active.id, sourceBank, amount > 0 ? amount : null)
        .catch(() => undefined)
    } catch {
      // Намерение вспомогательное: ошибка не должна мешать открытию банка или сохранению QR.
    }
  }

  const sourceOptions = useMemo(
    () =>
      BANK_DISPLAY_ORDER.filter(
        (bank) => !active || bank !== active.storage_bank,
      ),
    [active],
  )

  const qrRequestKey =
    active && amount > 0 && sourceBank !== active.storage_bank
      ? `${active.storage_bank}:${sourceBank}:${active.account_number}:${active.recipient_name}:${amount}`
      : null

  useEffect(() => {
    if (!active || !qrRequestKey) {
      return
    }
    let cancelled = false
    void buildSavingsTopupPayload({
      storageBank: active.storage_bank,
      topupBank: sourceBank,
      accountNumber: active.account_number,
      recipientName: active.recipient_name,
      amount,
    })
      .then((result) => {
        if (!cancelled) {
          setQrState({ key: qrRequestKey, link: result, error: '' })
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setQrState({
            key: qrRequestKey,
            link: '',
            error:
              caught instanceof Error
                ? caught.message
                : 'Не удалось собрать QR для пополнения',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [active, amount, qrRequestKey, sourceBank])

  const link = qrRequestKey && qrState?.key === qrRequestKey ? qrState.link : ''
  const qrError = qrRequestKey && qrState?.key === qrRequestKey ? qrState.error : ''
  const building = Boolean(qrRequestKey && qrState?.key !== qrRequestKey)

  const [prevLink, setPrevLink] = useState('')
  if (link !== prevLink) {
    setPrevLink(link)
    setQrNotice('')
    setQrPreviewUrl(null)
  }

  useEffect(() => {
    return () => {
      if (qrPreviewUrlRef.current) {
        URL.revokeObjectURL(qrPreviewUrlRef.current)
        qrPreviewUrlRef.current = null
      }
    }
  }, [link])

  const applyDeposit = async () => {
    if (!active || amount <= 0 || applying) {
      return
    }
    setApplying(true)
    setError('')
    try {
      const result = await savingsService.applyTransaction(active.id, 'deposit', amount)
      onUpdated?.(result.goal)
      triggerHaptic('success')
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось зачислить пополнение')
    } finally {
      setApplying(false)
    }
  }

  const saveQr = async () => {
    if (!active || !link || qrBusy) {
      return
    }
    setQrBusy(true)
    setQrNotice('')
    setError('')
    registerTopupIntent()
    try {
      const file = await buildSavingsQrFile({
        link,
        title: active.title,
        amount,
      })
      const shareResult = await tryShareQrFile(file, `QR · ${active.title}`)
      if (shareResult === 'shared') {
        triggerHaptic('success')
        setQrNotice('QR готов — сохраните его в Фото или отправьте')
        return
      }
      if (shareResult === 'cancelled') {
        return
      }
      if (isIosDevice()) {
        clearQrPreview()
        const url = URL.createObjectURL(file)
        qrPreviewUrlRef.current = url
        setQrPreviewUrl(url)
      } else {
        downloadQrFile(file)
        triggerHaptic('success')
        setQrNotice('QR сохранён в файл qr.png')
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось сохранить QR')
    } finally {
      setQrBusy(false)
    }
  }

  if (!active) {
    return null
  }

  return (
    <BottomSheet
      open={Boolean(goal)}
      title="Пополнить копилку"
      onClose={onClose}
      fullHeight
      zIndexClassName="z-[60]"
    >
      <div className="rounded-2xl bg-zinc-800/60 px-4 py-3 text-[12px] leading-relaxed text-zinc-400">
        <p className="text-[14px] font-semibold text-zinc-100">{active.title}</p>
        <p className="mt-1">
          Копилка: {BANK_SHORT_LABELS[active.storage_bank]} ·{' '}
          <span className="tabular-nums text-zinc-300">{active.account_number}</span>
        </p>
        <p>
          Получатель: <span className="text-zinc-300">{active.recipient_name}</span>
        </p>
      </div>

      <label className="mt-4 block">
        <span className="mb-2 block text-[13px] font-medium text-zinc-500">Сумма, сом</span>
        <input
          inputMode="decimal"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          placeholder="1000"
          className="h-14 w-full rounded-2xl bg-zinc-800 px-4 text-[28px] font-bold tabular-nums text-white outline-none placeholder:text-zinc-700"
        />
      </label>

      <p className="mb-2 mt-4 text-[13px] font-medium text-zinc-500">
        Из какого банка пополняете
      </p>
      <div className="grid grid-cols-3 gap-2">
        {sourceOptions.map((bank) => {
          const selected = sourceBank === bank
          return (
            <button
              key={bank}
              type="button"
              onClick={() => setSourceBank(bank)}
              className={cn(
                'flex h-11 items-center justify-center rounded-2xl px-2 text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                selected
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/40'
                  : 'bg-zinc-800 text-zinc-300',
              )}
            >
              {BANK_SHORT_LABELS[bank]}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-zinc-500">
        Из {BANK_SHORT_LABELS[active.storage_bank]} пополнять нельзя: переводы по QR между
        своими счетами внутри одного банка не работают.
      </p>

      <div className="mt-4 rounded-3xl bg-zinc-900 p-4">
        {amount <= 0 ? (
          <p className="py-6 text-center text-[13px] text-zinc-500">
            Укажите сумму — QR-код соберётся автоматически
          </p>
        ) : qrError ? (
          <p
            role="alert"
            className="rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
          >
            {qrError}
          </p>
        ) : (
          <div className="relative">
            {link ? <SavingsQr link={link} /> : null}
            {building || !link ? (
              <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-zinc-900/70">
                <Loader2 size={22} className="animate-spin text-zinc-400" />
              </div>
            ) : null}
          </div>
        )}

        {link ? (
          <>
            <p className="mt-3 text-center text-[12px] leading-relaxed text-zinc-500">
              Отсканируйте QR в приложении другого банка или откройте ссылку на телефоне
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
              <a
                href={link}
                onClick={registerTopupIntent}
                className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97]"
              >
                <ExternalLink size={15} />
                Открыть в приложении банка
              </a>
              <button
                type="button"
                disabled={qrBusy}
                onClick={() => void saveQr()}
                className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
              >
                {qrBusy ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Download size={15} />
                )}
                {qrBusy ? 'Готовим PNG…' : 'Сохранить QR'}
              </button>
            </div>
            {qrPreviewUrl ? (
              <div className="mt-3 rounded-2xl bg-white p-3 text-center">
                <img
                  src={qrPreviewUrl}
                  alt="QR для пополнения копилки"
                  className="mx-auto block w-full max-w-[340px] rounded-xl"
                />
                <p className="mt-2 text-[12px] font-semibold text-zinc-800">
                  Зажмите QR для сохранения в Фото
                </p>
              </div>
            ) : null}
            {qrNotice && !qrPreviewUrl ? (
              <p className="mt-3 text-center text-[12px] font-medium text-emerald-400">
                {qrNotice}
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
        >
          {error}
        </p>
      ) : null}

      <Button
        className="mt-5"
        disabled={amount <= 0 || applying}
        onClick={() => void applyDeposit()}
      >
        {applying ? 'Зачисляем…' : 'Зачислить в прогресс'}
      </Button>
    </BottomSheet>
  )
}

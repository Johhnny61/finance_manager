/**
 * Карта файла:
 * - SavingsTopupSheet — пополнение копилки: сумма, выбор банка-источника
 *   (без банка копилки), QR-ссылка, «Открыть в приложении банка»,
 *   «Зачислить в прогресс»
 */

import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { buildSavingsTopupPayload } from '@/lib/elqr'
import { triggerHaptic } from '@/lib/haptics'
import { copyText } from '@/shared/lib/clipboard'
import { cn } from '@/shared/lib/cn'
import { BANK_DISPLAY_ORDER, BANK_SHORT_LABELS } from '@/shared/model/banks'
import type { DbBankId, DbSavingsGoal } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { savingsService } from '../api/savingsService'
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
  const [link, setLink] = useState('')
  const [building, setBuilding] = useState(false)
  const [qrError, setQrError] = useState('')
  const [error, setError] = useState('')
  const [applying, setApplying] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!goal) {
      return
    }
    setShownGoal(goal)
    setAmountText('')
    setSourceBank(resolveSourceBank(goal, primaryBank))
    setLink('')
    setBuilding(false)
    setQrError('')
    setError('')
    setApplying(false)
    setCopied(false)
  }, [goal, primaryBank])

  const active = goal ?? shownGoal
  const amount = useMemo(() => parseAmountText(amountText), [amountText])

  const sourceOptions = useMemo(
    () =>
      BANK_DISPLAY_ORDER.filter(
        (bank) => !active || bank !== active.storage_bank,
      ),
    [active],
  )

  useEffect(() => {
    if (!active || amount <= 0 || sourceBank === active.storage_bank) {
      setLink('')
      setBuilding(false)
      setQrError('')
      return
    }
    let cancelled = false
    setBuilding(true)
    setLink('')
    void buildSavingsTopupPayload({
      storageBank: active.storage_bank,
      topupBank: sourceBank,
      accountNumber: active.account_number,
      recipientName: active.recipient_name,
      amount,
    })
      .then((result) => {
        if (cancelled) {
          return
        }
        setLink(result)
        setQrError('')
        setBuilding(false)
      })
      .catch((caught) => {
        if (cancelled) {
          return
        }
        setLink('')
        setQrError(
          caught instanceof Error ? caught.message : 'Не удалось собрать QR для пополнения',
        )
        setBuilding(false)
      })
    return () => {
      cancelled = true
    }
  }, [active, amount, sourceBank])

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

  const copyLink = async () => {
    if (!link) {
      return
    }
    const ok = await copyText(link)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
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
                className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97]"
              >
                <ExternalLink size={15} />
                Открыть в банке
              </a>
              <button
                type="button"
                onClick={() => void copyLink()}
                className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97]"
              >
                {copied ? (
                  <Check size={15} className="text-emerald-400" />
                ) : (
                  <Copy size={15} />
                )}
                {copied ? 'Ссылка скопирована' : 'Копировать ссылку'}
              </button>
            </div>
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

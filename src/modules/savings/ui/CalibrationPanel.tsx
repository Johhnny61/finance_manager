/**
 * Карта файла:
 * - CalibrationPanel — шаг калибровки автоучёта копилки: тестовое пополнение
 *   10 сом по QR/ссылке, опрос каждые 4 сек, подтверждение в 1 тап,
 *   ручной выбор из последних 10 операций и пропуск калибровки.
 */

import { CheckCircle2, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { buildSavingsTopupPayload } from '@/lib/elqr'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import { BANK_SHORT_LABELS } from '@/shared/model/banks'
import type { DbSavingsGoal, DbTransaction } from '@/shared/model/database'
import { Button } from '@/shared/ui/Button'
import { savingsService, type CalibrationCandidate } from '../api/savingsService'
import { SavingsQr } from './SavingsQr'

const TEST_AMOUNT = 10
const POLL_INTERVAL_MS = 4000

interface CalibrationPanelProps {
  goal: DbSavingsGoal
  onGoalUpdated?: (goal: DbSavingsGoal) => void
  onDone: (goal: DbSavingsGoal) => void
  onSkip: (goal: DbSavingsGoal) => void
}

function formatShortDateTime(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) {
    return ''
  }
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function transactionMeta(transaction: DbTransaction): string {
  const parts = [BANK_SHORT_LABELS[transaction.bank ?? 'other'] ?? 'Банк']
  if (transaction.card_mask) {
    parts.push(transaction.card_mask)
  }
  const date = formatShortDateTime(transaction.occurred_at || transaction.created_at)
  if (date) {
    parts.push(date)
  }
  return parts.join(' · ')
}

export function CalibrationPanel({
  goal,
  onGoalUpdated,
  onDone,
  onSkip,
}: CalibrationPanelProps) {
  const [activeGoal, setActiveGoal] = useState(goal)
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState('')
  const [buildingLink, setBuildingLink] = useState(false)
  const [candidates, setCandidates] = useState<CalibrationCandidate[]>([])
  const [checking, setChecking] = useState(false)
  const [checkedOnce, setCheckedOnce] = useState(false)
  const [error, setError] = useState('')
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [skipping, setSkipping] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualLoading, setManualLoading] = useState(false)
  const [manualError, setManualError] = useState('')
  const [recent, setRecent] = useState<DbTransaction[]>([])
  const [selectedManualId, setSelectedManualId] = useState<string | null>(null)
  const checkingRef = useRef(false)

  const goalId = goal.id

  const [prevGoalProp, setPrevGoalProp] = useState(goal)
  if (goal !== prevGoalProp) {
    setPrevGoalProp(goal)
    setActiveGoal(goal)
  }

  useEffect(() => {
    let cancelled = false
    void savingsService
      .startCalibration(goalId, TEST_AMOUNT)
      .then((updated) => {
        if (cancelled) {
          return
        }
        setActiveGoal(updated)
        onGoalUpdated?.(updated)
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(
            caught instanceof Error ? caught.message : 'Не удалось начать калибровку',
          )
        }
      })
    return () => {
      cancelled = true
    }
    // Запускаем калибровку один раз на цель.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalId])

  useEffect(() => {
    let cancelled = false
    void buildSavingsTopupPayload({
      storageBank: activeGoal.storage_bank,
      topupBank: activeGoal.topup_bank,
      accountNumber: activeGoal.account_number,
      recipientName: activeGoal.recipient_name,
      amount: TEST_AMOUNT,
    })
      .then((result) => {
        if (cancelled) {
          return
        }
        setLink(result)
        setLinkError('')
        setBuildingLink(false)
      })
      .catch((caught) => {
        if (cancelled) {
          return
        }
        setLink('')
        setLinkError(
          caught instanceof Error ? caught.message : 'Не удалось собрать QR для пополнения',
        )
        setBuildingLink(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    activeGoal.storage_bank,
    activeGoal.topup_bank,
    activeGoal.account_number,
    activeGoal.recipient_name,
  ])

  const check = useCallback(
    async (manual = false) => {
      if (checkingRef.current) {
        return
      }
      checkingRef.current = true
      if (manual) {
        setChecking(true)
      }
      try {
        const found = await savingsService.findCalibrationCandidates(goalId)
        setCandidates(found)
        setCheckedOnce(true)
        if (manual) {
          setError('')
        }
      } catch (caught) {
        if (manual) {
          setError(
            caught instanceof Error ? caught.message : 'Не удалось проверить поступления',
          )
        }
      } finally {
        checkingRef.current = false
        if (manual) {
          setChecking(false)
        }
      }
    },
    [goalId],
  )

  useEffect(() => {
    let cancelled = false
    const poll = () => {
      if (checkingRef.current) {
        return
      }
      checkingRef.current = true
      void savingsService
        .findCalibrationCandidates(goalId)
        .then((found) => {
          if (!cancelled) {
            setCandidates(found)
            setCheckedOnce(true)
          }
        })
        .catch(() => undefined)
        .finally(() => {
          checkingRef.current = false
        })
    }
    poll()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') {
        return
      }
      poll()
    }, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [goalId])

  const confirm = async (incomingId: string, outgoingId: string | null) => {
    if (confirmingId || skipping) {
      return
    }
    setConfirmingId(incomingId)
    setError('')
    try {
      const result = await savingsService.confirmCalibration(
        goalId,
        incomingId,
        outgoingId,
      )
      onGoalUpdated?.(result.goal)
      triggerHaptic('success')
      onDone(result.goal)
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Не удалось подтвердить калибровку',
      )
    } finally {
      setConfirmingId(null)
    }
  }

  const skip = async () => {
    if (skipping || confirmingId) {
      return
    }
    setSkipping(true)
    setError('')
    try {
      const updated = await savingsService.skipCalibration(goalId)
      onGoalUpdated?.(updated)
      onSkip(updated)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось пропустить калибровку')
    } finally {
      setSkipping(false)
    }
  }

  const toggleManual = async () => {
    if (manualOpen) {
      setManualOpen(false)
      return
    }
    setManualOpen(true)
    setManualLoading(true)
    setManualError('')
    setSelectedManualId(null)
    try {
      const rows = await savingsService.listRecentTransactions(10)
      setRecent(
        rows.filter(
          (row) =>
            row.kind === 'income' &&
            row.bank === activeGoal.storage_bank &&
            !row.savings_goal_id,
        ),
      )
    } catch (caught) {
      setManualError(
        caught instanceof Error ? caught.message : 'Не удалось загрузить последние операции',
      )
      setRecent([])
    } finally {
      setManualLoading(false)
    }
  }

  return (
    <div>
      <p className="rounded-2xl bg-amber-400/10 px-3.5 py-3 text-[12px] leading-relaxed text-amber-200">
        Пополните копилку тестовой суммой <span className="font-semibold">10 сом</span> из{' '}
        {BANK_SHORT_LABELS[activeGoal.topup_bank]}. Мы найдём входящую операцию и привяжем
        автоучёт — дальше пополнения будут засчитываться сами.
      </p>

      <div className="mt-4 rounded-3xl bg-zinc-900 p-4">
        <p className="mb-3 text-center text-[13px] font-semibold text-zinc-200">
          Тестовое пополнение · 10 сом
        </p>
        {linkError ? (
          <p
            role="alert"
            className="rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
          >
            {linkError}
          </p>
        ) : (
          <div className="relative">
            {link ? <SavingsQr link={link} /> : null}
            {buildingLink || !link ? (
              <div className="flex h-[220px] items-center justify-center">
                <Loader2 size={22} className="animate-spin text-zinc-500" />
              </div>
            ) : null}
          </div>
        )}
        {link ? (
          <a
            href={link}
            className="mt-3 flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97]"
          >
            <ExternalLink size={15} />
            Открыть в {BANK_SHORT_LABELS[activeGoal.topup_bank]}
          </a>
        ) : null}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void check(true)}
          disabled={checking}
          className={cn(
            'flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-3 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97] disabled:opacity-60',
          )}
        >
          <RefreshCw size={15} className={checking ? 'animate-spin' : undefined} />
          {checking ? 'Проверяем…' : 'Проверить'}
        </button>
      </div>

      {candidates.length > 0 ? (
        <div className="mt-4 space-y-2">
          <p className="px-1 text-[13px] font-medium text-emerald-400">
            Нашли пополнение — подтвердите в 1 тап
          </p>
          {candidates.map((candidate) => {
            const busy = confirmingId === candidate.incoming.id
            return (
              <div
                key={candidate.incoming.id}
                className="rounded-2xl border border-emerald-400/25 bg-emerald-500/8 p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    size={19}
                    className="mt-0.5 shrink-0 text-emerald-400"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold tabular-nums text-zinc-100">
                      +{formatKgsPlain(candidate.incoming.amount)}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                      {transactionMeta(candidate.incoming)}
                    </p>
                    {candidate.pairedOutgoing ? (
                      <p className="mt-1.5 text-[12px] leading-snug text-zinc-400">
                        Списание из {BANK_SHORT_LABELS[activeGoal.topup_bank]}:{' '}
                        <span className="tabular-nums text-zinc-200">
                          −{formatKgsPlain(candidate.pairedOutgoing.amount)}
                        </span>{' '}
                        · {transactionMeta(candidate.pairedOutgoing)}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[11px] leading-snug text-zinc-500">
                        Парное списание не найдено — можно подтвердить только входящую.
                      </p>
                    )}
                  </div>
                </div>
                <Button
                  className="mt-3 h-11 text-[15px]"
                  disabled={Boolean(confirmingId) || skipping}
                  onClick={() =>
                    void confirm(
                      candidate.incoming.id,
                      candidate.pairedOutgoing?.id ?? null,
                    )
                  }
                >
                  {busy ? 'Подтверждаем…' : 'Подтвердить'}
                </Button>
              </div>
            )
          })}
        </div>
      ) : checkedOnce ? (
        <p className="mt-3 px-1 text-[12px] leading-relaxed text-zinc-500">
          Пока не видим входящую операцию в {BANK_SHORT_LABELS[activeGoal.storage_bank]}.
          Если перевод уже прошёл, подождите несколько секунд — проверяем автоматически
          каждые 4 секунды.
        </p>
      ) : null}

      <button
        type="button"
        onClick={() => void toggleManual()}
        className="mt-4 w-full text-center text-[12px] font-medium text-zinc-400 underline decoration-zinc-700 underline-offset-4"
      >
        {manualOpen ? 'Скрыть ручной выбор' : 'Выбрать вручную из последних 10 операций'}
      </button>

      {manualOpen ? (
        <div className="mt-3 rounded-2xl bg-zinc-900 p-3">
          {manualLoading ? (
            <div className="flex items-center justify-center py-4">
              <Loader2 size={20} className="animate-spin text-zinc-500" />
            </div>
          ) : manualError ? (
            <p className="text-[12px] text-red-400">{manualError}</p>
          ) : recent.length === 0 ? (
            <p className="px-1 py-2 text-[12px] leading-relaxed text-zinc-500">
              Среди последних 10 операций нет входящих в{' '}
              {BANK_SHORT_LABELS[activeGoal.storage_bank]} без привязки к копилке.
            </p>
          ) : (
            <div className="space-y-1.5">
              {recent.map((transaction) => {
                const selected = selectedManualId === transaction.id
                return (
                  <button
                    key={transaction.id}
                    type="button"
                    onClick={() => setSelectedManualId(transaction.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                      selected
                        ? 'bg-emerald-500/15 ring-1 ring-emerald-400/40'
                        : 'bg-zinc-800/70',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold tabular-nums text-zinc-100">
                        +{formatKgsPlain(transaction.amount)}
                      </span>
                      <span className="block truncate text-[11px] text-zinc-500">
                        {transactionMeta(transaction)}
                      </span>
                    </span>
                    {selected ? (
                      <CheckCircle2 size={17} className="shrink-0 text-emerald-400" />
                    ) : null}
                  </button>
                )
              })}
              <Button
                className="mt-2 h-11 text-[15px]"
                disabled={!selectedManualId || Boolean(confirmingId) || skipping}
                onClick={() => {
                  if (selectedManualId) {
                    void confirm(selectedManualId, null)
                  }
                }}
              >
                {confirmingId ? 'Подтверждаем…' : 'Подтвердить выбранную'}
              </Button>
            </div>
          )}
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
        >
          {error}
        </p>
      ) : null}

      <Button
        variant="ghost"
        className="mt-3 h-11 text-[14px]"
        disabled={skipping || Boolean(confirmingId)}
        onClick={() => void skip()}
      >
        {skipping ? 'Пропускаем…' : 'Пропустить, привяжу позже'}
      </Button>
    </div>
  )
}

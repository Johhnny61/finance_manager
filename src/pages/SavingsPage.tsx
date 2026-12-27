/**
 * Карта файла:
 * - SavingsPage — экран «Копилка»: цели, прогресс, прогноз по темпу,
 *   пополнение по QR-ссылке и снятие через атомарные RPC
 */

import {
  ArrowDownToLine,
  CalendarClock,
  Plus,
  PiggyBank,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { cn } from '@/shared/lib/cn'
import { formatDateLabel, formatKgsPlain } from '@/shared/lib/formatters'
import { CategoryIconGlyph } from '@/modules/categories'
import { BANK_SHORT_LABELS } from '@/shared/model/banks'
import type { DbBankId, DbProfile, DbSavingsGoal } from '@/shared/model/database'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { PageShell } from '@/shared/ui/PageShell'
import {
  CreateGoalSheet,
  forecastGoalDate,
  formatForecastDate,
  savingsService,
  SavingsTopupSheet,
  SavingsWithdrawSheet,
} from '@/modules/savings'

function GoalCard({
  goal,
  onOpen,
  onTopup,
  onWithdraw,
  onDelete,
}: {
  goal: DbSavingsGoal
  onOpen: (goal: DbSavingsGoal) => void
  onTopup: (goal: DbSavingsGoal) => void
  onWithdraw: (goal: DbSavingsGoal) => void
  onDelete: (goal: DbSavingsGoal) => void
}) {
  const target = goal.target_amount > 0 ? goal.target_amount : 1
  const progress = Math.min(100, Math.max(0, (goal.current_amount / target) * 100))
  const completed = goal.current_amount >= goal.target_amount
  const forecastKey = useMemo(() => forecastGoalDate(goal), [goal])

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen(goal)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          return
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(goal)
        }
      }}
      className="cursor-pointer rounded-3xl bg-zinc-900 p-4 transition-transform duration-150 active:scale-[0.99]"
    >
      <div className="flex items-start gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: `${goal.color}22`,
            color: goal.color,
          }}
        >
          <CategoryIconGlyph name={goal.icon} size={21} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-[16px] font-semibold text-zinc-100">
              {goal.title}
            </h2>
            {completed ? (
              <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Цель достигнута
              </span>
            ) : null}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500">
            <span>
              {BANK_SHORT_LABELS[goal.storage_bank]} ·{' '}
              <span className="tabular-nums">{goal.account_number}</span>
            </span>
            {goal.deadline ? (
              <span className="inline-flex items-center gap-1 text-zinc-400">
                <CalendarClock size={11} />
                до {formatDateLabel(goal.deadline)}
              </span>
            ) : null}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Удалить копилку ${goal.title}`}
          onClick={(event) => {
            event.stopPropagation()
            onDelete(goal)
          }}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-400 transition-transform duration-150 active:scale-[0.97]"
        >
          <Trash2 size={15} />
        </button>
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 truncate text-[17px] font-bold tabular-nums text-zinc-100">
            {formatKgsPlain(goal.current_amount)}
            <span className="ml-1 text-[12px] font-medium text-zinc-500">
              из {formatKgsPlain(target)} · {Math.round(progress)}%
            </span>
          </p>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full transition-[width] duration-500 ease-out"
            style={{
              width: `${Math.min(100, Math.max(progress, progress > 0 ? 3 : 0))}%`,
              backgroundColor: goal.color || '#10b981',
            }}
          />
        </div>
      </div>

      <p className="mt-2.5 text-[12px] leading-snug text-zinc-500">
        {completed
          ? 'Копилка заполнена — можно перевести накопления в цель'
          : forecastKey
            ? `По текущему темпу цель закроется ~${formatForecastDate(forecastKey)}`
            : 'Пополните копилку — покажем прогноз даты достижения'}
      </p>

      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onTopup(goal)
          }}
          className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 px-4 text-[15px] font-semibold text-emerald-950 transition-transform duration-150 active:scale-[0.97]"
        >
          <Plus size={17} />
          Пополнить
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onWithdraw(goal)
          }}
          disabled={goal.current_amount <= 0}
          className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 px-4 text-[14px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
        >
          <ArrowDownToLine size={15} />
          Снять
        </button>
      </div>
    </article>
  )
}

export function SavingsPage() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState<DbProfile | null>(null)
  const [goals, setGoals] = useState<DbSavingsGoal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [topupGoal, setTopupGoal] = useState<DbSavingsGoal | null>(null)
  const [withdrawGoal, setWithdrawGoal] = useState<DbSavingsGoal | null>(null)
  const [deleting, setDeleting] = useState<DbSavingsGoal | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const reload = useCallback(async () => {
    try {
      const rows = await savingsService.listGoals()
      setGoals(rows)
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось загрузить копилку')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getFinanceAdapter()
      .getProfile()
      .then((next) => {
        if (active) {
          setProfile(next)
        }
      })
      .catch(() => undefined)
    const loadGoals = () => {
      void savingsService
        .listGoals()
        .then((rows) => {
          if (active) {
            setGoals(rows)
            setError('')
          }
        })
        .catch((caught) => {
          if (active) {
            setError(caught instanceof Error ? caught.message : 'Не удалось загрузить копилку')
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false)
          }
        })
    }
    loadGoals()
    const unsubscribe = subscribeFinanceChanges(loadGoals)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const primaryBank: DbBankId = profile?.primary_bank ?? 'mbank'

  const totals = useMemo(() => {
    let saved = 0
    let target = 0
    for (const goal of goals) {
      saved += goal.current_amount
      target += goal.target_amount
    }
    return {
      saved,
      target,
      progress: target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0,
    }
  }, [goals])

  const applyGoalUpdate = (updated: DbSavingsGoal) => {
    setGoals((current) =>
      current.map((goal) => (goal.id === updated.id ? updated : goal)),
    )
  }

  const confirmDelete = async () => {
    if (!deleting || deleteBusy) {
      return
    }
    setDeleteBusy(true)
    setError('')
    try {
      await savingsService.deleteGoal(deleting.id)
      setGoals((current) => current.filter((goal) => goal.id !== deleting.id))
      setDeleting(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось удалить копилку')
      setDeleting(null)
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <>
      <PageShell>
        <header className="mb-5 pr-24">
          <h1 className="text-[28px] font-bold tracking-tight">Копилка</h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Цели, прогресс и пополнение по QR из другого банка
          </p>
        </header>

        {error ? (
          <p
            role="alert"
            className="mb-4 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
          >
            {error}
          </p>
        ) : null}

        {goals.length > 0 ? (
          <section className="relative overflow-hidden rounded-3xl border border-white/5 bg-zinc-900 p-5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-emerald-500/15 blur-3xl"
            />
            <p className="relative text-[13px] font-medium text-zinc-500">
              Накоплено во всех копилках
            </p>
            <span className="relative mt-1.5 block text-emerald-400">
              <RollingNumber
                value={totals.saved}
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className="text-[32px] font-bold leading-none"
              />
            </span>
            <div className="relative mt-3 flex items-center justify-between gap-3 text-[12px] text-zinc-500">
              <span>Цель: {formatKgsPlain(totals.target)}</span>
              <span>{totals.progress}%</span>
            </div>
            <div className="relative mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-400 transition-[width] duration-500 ease-out"
                style={{ width: `${totals.progress}%` }}
              />
            </div>
          </section>
        ) : null}

        <div className="mb-2 mt-5 flex items-center justify-between gap-3 px-1">
          <h2 className="text-[16px] font-semibold">Мои цели</h2>
          {goals.length > 0 ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black transition-transform duration-150 active:scale-[0.97]"
            >
              <Plus size={15} />
              Новая копилка
            </button>
          ) : null}
        </div>

        {loading ? (
          <div className="space-y-3" role="status" aria-label="Загрузка копилки">
            {[0, 1].map((index) => (
              <div key={index} className="h-52 rounded-3xl bg-zinc-900" />
            ))}
          </div>
        ) : goals.length === 0 ? (
          <section className="rounded-3xl border border-white/5 bg-zinc-900 px-5 py-8 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/15 text-emerald-400">
              <PiggyBank size={30} strokeWidth={1.7} />
            </span>
            <h2 className="mt-4 text-[18px] font-semibold">Копилка пока пустая</h2>
            <p className="mx-auto mt-2 max-w-[19rem] text-[13px] leading-relaxed text-zinc-500">
              Создайте цель в Bakai или MBANK, вставьте ссылку из банка и пополняйте
              копилку по QR из другого банка.
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mx-auto mt-5 flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-white px-5 text-[15px] font-semibold text-black transition-transform duration-150 active:scale-[0.97]"
            >
              <Plus size={17} />
              Создать первую копилку
            </button>
          </section>
        ) : (
          <div className="space-y-3">
            {goals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                onOpen={(item) => navigate(`/savings/${item.id}`)}
                onTopup={setTopupGoal}
                onWithdraw={setWithdrawGoal}
                onDelete={setDeleting}
              />
            ))}
          </div>
        )}

        <p
          className={cn(
            'mt-5 rounded-2xl bg-zinc-900/60 px-4 py-3 text-[11px] leading-relaxed text-zinc-500',
            goals.length === 0 && 'mt-4',
          )}
        >
          В основном банке копилку создать нельзя: переводы между своими счетами внутри
          одного банка по QR не работают. Для копилки выберите банк, отличный от
          основного, и пополняйте из другого банка.
        </p>

        <CreateGoalSheet
          open={createOpen}
          primaryBank={primaryBank}
          onClose={() => setCreateOpen(false)}
          onCreated={(goal) => {
            setGoals((current) => [goal, ...current])
            void reload()
          }}
          onUpdated={applyGoalUpdate}
        />

        <SavingsTopupSheet
          goal={topupGoal}
          primaryBank={primaryBank}
          onClose={() => setTopupGoal(null)}
          onUpdated={applyGoalUpdate}
        />

        <SavingsWithdrawSheet
          goal={withdrawGoal}
          onClose={() => setWithdrawGoal(null)}
          onUpdated={applyGoalUpdate}
        />

        <ConfirmDialog
          open={Boolean(deleting)}
          title={deleting ? `Удалить копилку «${deleting.title}»?` : 'Удалить копилку?'}
          description="История пополнений удалится из приложения. Деньги на счёте в банке останутся."
          confirmLabel="Удалить"
          destructive
          busy={deleteBusy}
          zIndexClassName="z-[70]"
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            if (!deleteBusy) {
              setDeleting(null)
            }
          }}
        />
      </PageShell>
    </>
  )
}

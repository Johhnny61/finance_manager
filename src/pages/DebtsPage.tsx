/**
 * Карта файла:
 * - DebtsPage — экран «Долги и расчёты»: сводка по людям, погашение,
 *   удаление, ручное добавление и подтверждение возврата долга из уведомления
 */

import {
  CheckCircle2,
  HandCoins,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { RollingNumber } from '@/components/ui/RollingNumber'
import {
  DebtFormSheet,
  DebtRepaySheet,
  debtService,
  normalizePersonName,
} from '@/modules/debts'
import { notificationService } from '@/modules/notifications'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import { cn } from '@/shared/lib/cn'
import { formatDateLabel, formatKgsPlain, toDateKey } from '@/shared/lib/formatters'
import type { DbDebt } from '@/shared/model/database'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { PageShell } from '@/shared/ui/PageShell'
import { SkeletonBlock } from '@/shared/ui/Skeleton'

interface PersonSummary {
  key: string
  name: string
  owedToMe: number
  iOwe: number
}

function DebtCard({
  debt,
  onRepay,
  onDelete,
}: {
  debt: DbDebt
  onRepay: (debt: DbDebt) => void
  onDelete: (debt: DbDebt) => void
}) {
  const open = debt.status === 'open'
  const progress =
    debt.amount > 0
      ? Math.min(100, Math.max(0, (debt.remaining_amount / debt.amount) * 100))
      : 0
  const owedToMe = debt.direction === 'owed_to_me'

  return (
    <article
      className={cn(
        'rounded-3xl bg-zinc-900 p-4',
        !open && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl',
            owedToMe
              ? 'bg-emerald-500/15 text-emerald-400'
              : 'bg-amber-400/15 text-amber-300',
          )}
        >
          <UserRound size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold text-zinc-100">
                {debt.person_name}
              </h3>
              <p className="mt-0.5 text-[11px] font-medium text-zinc-500">
                {owedToMe ? 'Мне должны' : 'Я должен'}
                {open ? '' : ' · закрыт'}
              </p>
            </div>
            <p
              className={cn(
                'shrink-0 text-right text-[16px] font-bold tabular-nums',
                owedToMe ? 'text-emerald-400' : 'text-amber-300',
              )}
            >
              {formatKgsPlain(debt.remaining_amount)}
            </p>
          </div>

          {debt.remaining_amount !== debt.amount ? (
            <div className="mt-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-500 ease-out',
                    owedToMe ? 'bg-emerald-400' : 'bg-amber-300',
                  )}
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] text-zinc-500">
                Остаток из {formatKgsPlain(debt.amount)}
              </p>
            </div>
          ) : null}

          {debt.note ? (
            <p className="mt-2 line-clamp-2 text-[12px] leading-snug text-zinc-400">
              {debt.note}
            </p>
          ) : null}
          <p className="mt-1.5 text-[11px] text-zinc-600">
            {formatDateLabel(toDateKey(debt.created_at))}
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {open ? (
          <button
            type="button"
            onClick={() => onRepay(debt)}
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-zinc-800 text-[13px] font-semibold text-zinc-100 transition-transform duration-150 active:scale-[0.97]"
          >
            <CheckCircle2 size={15} />
            Погасить
          </button>
        ) : (
          <span className="flex h-10 flex-1 items-center justify-center rounded-2xl bg-zinc-800/50 text-[12px] font-medium text-zinc-500">
            Долг закрыт
          </span>
        )}
        <button
          type="button"
          aria-label={`Удалить долг ${debt.person_name}`}
          onClick={() => onDelete(debt)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 transition-transform duration-150 active:scale-[0.97]"
        >
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  )
}

export function DebtsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [debts, setDebts] = useState<DbDebt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [repayDebt, setRepayDebt] = useState<DbDebt | null>(null)
  const [deleting, setDeleting] = useState<DbDebt | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [settling, setSettling] = useState(false)

  const confirmId = searchParams.get('confirm')
  const confirmTxId = searchParams.get('tx')

  const reload = useCallback(async () => {
    try {
      const rows = await debtService.list()
      setDebts(rows)
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось загрузить долги')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const load = () => {
      void debtService
        .list()
        .then((rows) => {
          if (active) {
            setDebts(rows)
            setError('')
          }
        })
        .catch((caught) => {
          if (active) {
            setError(caught instanceof Error ? caught.message : 'Не удалось загрузить долги')
          }
        })
        .finally(() => {
          if (active) {
            setLoading(false)
          }
        })
    }
    load()
    const unsubscribe = subscribeFinanceChanges(load)
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const openDebts = useMemo(
    () => debts.filter((debt) => debt.status === 'open'),
    [debts],
  )
  const settledDebts = useMemo(
    () => debts.filter((debt) => debt.status === 'settled'),
    [debts],
  )

  const totalOwedToMe = useMemo(
    () =>
      openDebts
        .filter((debt) => debt.direction === 'owed_to_me')
        .reduce((sum, debt) => sum + debt.remaining_amount, 0),
    [openDebts],
  )
  const totalIOwe = useMemo(
    () =>
      openDebts
        .filter((debt) => debt.direction === 'i_owe')
        .reduce((sum, debt) => sum + debt.remaining_amount, 0),
    [openDebts],
  )

  const personSummaries = useMemo(() => {
    const map = new Map<string, PersonSummary>()
    for (const debt of openDebts) {
      const key =
        normalizePersonName(debt.person_name) ||
        debt.person_name.trim().toLowerCase() ||
        debt.id
      const existing = map.get(key) ?? {
        key,
        name: debt.person_name,
        owedToMe: 0,
        iOwe: 0,
      }
      if (debt.direction === 'owed_to_me') {
        existing.owedToMe += debt.remaining_amount
      } else {
        existing.iOwe += debt.remaining_amount
      }
      map.set(key, existing)
    }
    return [...map.values()].toSorted(
      (a, b) => b.owedToMe - b.iOwe - (a.owedToMe - a.iOwe),
    )
  }, [openDebts])

  const confirmDebt = useMemo(
    () =>
      confirmId
        ? (debts.find((debt) => debt.id === confirmId && debt.status === 'open') ?? null)
        : null,
    [confirmId, debts],
  )

  const clearConfirmParams = useCallback(() => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('confirm')
        next.delete('tx')
        return next
      },
      { replace: true },
    )
  }, [setSearchParams])

  useEffect(() => {
    if (!loading && confirmId && !confirmDebt) {
      clearConfirmParams()
    }
  }, [clearConfirmParams, confirmDebt, confirmId, loading])

  const applyDebtUpdate = (updated: DbDebt) => {
    setDebts((current) =>
      current.map((debt) => (debt.id === updated.id ? updated : debt)),
    )
  }

  const settleConfirmed = async () => {
    if (!confirmDebt || settling) {
      return
    }
    setSettling(true)
    setError('')
    try {
      const updated = await debtService.settle(confirmDebt.id)
      applyDebtUpdate(updated)
      if (confirmTxId) {
        await notificationService.markReadByTransaction(confirmTxId).catch(() => undefined)
      }
      clearConfirmParams()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось закрыть долг')
      clearConfirmParams()
    } finally {
      setSettling(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleting || deleteBusy) {
      return
    }
    setDeleteBusy(true)
    setError('')
    try {
      await debtService.remove(deleting.id)
      setDebts((current) => current.filter((debt) => debt.id !== deleting.id))
      setDeleting(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось удалить долг')
      setDeleting(null)
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <>
      <PageShell>
        <header className="mb-5 pr-24">
          <h1 className="text-[28px] font-bold tracking-tight">Долги и расчёты</h1>
          <p className="mt-1 text-[13px] text-zinc-500">
            Кто кому должен и что уже вернули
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

        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-3xl bg-zinc-900 p-4">
            <p className="text-[12px] font-medium text-zinc-500">Мне должны</p>
            <span className="mt-1.5 block text-emerald-400">
              <RollingNumber
                value={totalOwedToMe}
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className="text-[22px] font-bold leading-none"
              />
            </span>
          </div>
          <div className="rounded-3xl bg-zinc-900 p-4">
            <p className="text-[12px] font-medium text-zinc-500">Я должен</p>
            <span className="mt-1.5 block text-amber-300">
              <RollingNumber
                value={totalIOwe}
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className="text-[22px] font-bold leading-none"
              />
            </span>
          </div>
        </section>

        {personSummaries.length > 0 ? (
          <section className="mt-4 rounded-3xl bg-zinc-900 p-4">
            <h2 className="text-[15px] font-semibold">По людям</h2>
            <div className="mt-2 divide-y divide-white/5">
              {personSummaries.map((person) => (
                <div
                  key={person.key}
                  className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[13px] font-semibold text-zinc-300">
                    {person.name.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium text-zinc-100">
                      {person.name}
                    </p>
                    <p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                      {person.owedToMe > 0
                        ? `Мне должен ${formatKgsPlain(person.owedToMe)}`
                        : ''}
                      {person.owedToMe > 0 && person.iOwe > 0 ? ' · ' : ''}
                      {person.iOwe > 0
                        ? `Я должен ${formatKgsPlain(person.iOwe)}`
                        : ''}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="mb-2 mt-5 flex items-center justify-between gap-3 px-1">
          <h2 className="text-[16px] font-semibold">Открытые долги</h2>
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black transition-transform duration-150 active:scale-[0.97]"
          >
            <Plus size={15} />
            Добавить
          </button>
        </div>

        {loading ? (
          <div className="space-y-3" role="status" aria-label="Загрузка долгов">
            {[0, 1].map((index) => (
              <div key={index} className="rounded-3xl bg-zinc-900 p-4">
                <div className="flex items-center gap-3">
                  <SkeletonBlock className="h-10 w-10 shrink-0 rounded-2xl" />
                  <div className="flex-1 space-y-2">
                    <SkeletonBlock className="h-4 w-1/2" />
                    <SkeletonBlock className="h-3 w-1/3" />
                  </div>
                </div>
                <SkeletonBlock className="mt-3 h-10 w-full rounded-2xl" />
              </div>
            ))}
          </div>
        ) : openDebts.length === 0 ? (
          <section className="rounded-3xl border border-white/5 bg-zinc-900 px-5 py-8 text-center">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-amber-400/15 text-amber-300">
              <HandCoins size={30} strokeWidth={1.7} />
            </span>
            <h3 className="mt-4 text-[18px] font-semibold">Открытых долгов нет</h3>
            <p className="mx-auto mt-2 max-w-[19rem] text-[13px] leading-relaxed text-zinc-500">
              Добавьте долг вручную или отметьте операцию как «Это в долг / скинулись» в
              карточке операции.
            </p>
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="mx-auto mt-5 flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-white px-5 text-[15px] font-semibold text-black transition-transform duration-150 active:scale-[0.97]"
            >
              <Plus size={17} />
              Добавить долг
            </button>
          </section>
        ) : (
          <div className="space-y-3">
            {openDebts.map((debt) => (
              <DebtCard
                key={debt.id}
                debt={debt}
                onRepay={setRepayDebt}
                onDelete={setDeleting}
              />
            ))}
          </div>
        )}

        {settledDebts.length > 0 ? (
          <>
            <h2 className="mb-2 mt-6 px-1 text-[16px] font-semibold">Закрытые</h2>
            <div className="space-y-3">
              {settledDebts.map((debt) => (
                <DebtCard
                  key={debt.id}
                  debt={debt}
                  onRepay={setRepayDebt}
                  onDelete={setDeleting}
                />
              ))}
            </div>
          </>
        ) : null}

        <DebtFormSheet
          open={formOpen}
          onClose={() => setFormOpen(false)}
          onCreated={() => void reload()}
        />

        <DebtRepaySheet
          debt={repayDebt}
          onClose={() => setRepayDebt(null)}
          onRepaid={applyDebtUpdate}
        />

        <ConfirmDialog
          open={Boolean(confirmDebt)}
          title={confirmDebt ? `Закрыть долг ${confirmDebt.person_name}?` : 'Закрыть долг?'}
          description={
            confirmDebt
              ? `Похоже, ${confirmDebt.person_name} вернул долг ${formatKgsPlain(confirmDebt.remaining_amount)} — закрыть?`
              : undefined
          }
          confirmLabel="Закрыть долг"
          cancelLabel="Не сейчас"
          busy={settling}
          zIndexClassName="z-[70]"
          onConfirm={() => void settleConfirmed()}
          onCancel={() => {
            if (!settling) {
              clearConfirmParams()
            }
          }}
        />

        <ConfirmDialog
          open={Boolean(deleting)}
          title={deleting ? `Удалить долг ${deleting.person_name}?` : 'Удалить долг?'}
          description="Запись исчезнет из «Долгов и расчётов». Операции в истории останутся."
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

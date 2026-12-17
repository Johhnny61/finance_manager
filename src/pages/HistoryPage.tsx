/**
 * Карта файла:
 * - HistoryPage — журнал операций: месяц/диапазон дат, фильтры, поиск, группировка по дням
 */

import { CalendarDays, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { RollingNumber } from '@/components/ui/RollingNumber'
import { MonthSwitcher } from '@/modules/analytics'
import { useCategories } from '@/modules/categories'
import { HistoryRangeSheet, type DateRange } from '@/modules/history'
import {
  BankFilters,
  TransactionEditSheet,
  TransactionFilters,
  TransactionList,
  TransactionListSkeleton,
  useTransactionJournal,
  type Transaction,
  type TransactionFilter,
} from '@/modules/transactions'
import { cn } from '@/shared/lib/cn'
import { countsInExpense, countsInIncome } from '@/shared/lib/transactionRules'
import {
  formatPeriodRangeLabel,
  inMonth,
  localDateKeyToDate,
  toDateKey,
} from '@/shared/lib/formatters'
import { useTrackedBanks } from '@/shared/lib/useTrackedBanks'
import { bankShortLabel, buildBankOptions } from '@/shared/model/banks'
import type { DbBankId } from '@/shared/model/database'
import { FadeIn } from '@/shared/ui/FadeIn'
import { PageShell } from '@/shared/ui/PageShell'
import { SkeletonText } from '@/shared/ui/Skeleton'

export function HistoryPage() {
  const today = useMemo(() => new Date(), [])
  const [year, setYear] = useState(today.getFullYear())
  const [month, setMonth] = useState(today.getMonth() + 1)
  const [filter, setFilter] = useState<TransactionFilter>('all')
  const [bankFilter, setBankFilter] = useState<DbBankId | 'all'>('all')
  const [search, setSearch] = useState('')
  const [rangeOpen, setRangeOpen] = useState(false)
  const [activeRange, setActiveRange] = useState<DateRange | null>(null)
  const [selected, setSelected] = useState<Transaction | null>(null)
  const [editFocus, setEditFocus] = useState<'note' | 'category' | null>(null)

  const { categories, addCategory } = useCategories()
  const { transactions, loading } = useTransactionJournal()
  const trackedBanks = useTrackedBanks()

  useEffect(() => {
    if (!selected) {
      return
    }
    const fresh = transactions.find((transaction) => transaction.id === selected.id)
    if (
      fresh &&
      (fresh.category_id !== selected.category_id ||
        fresh.category_name !== selected.category_name)
    ) {
      setSelected(fresh)
    }
  }, [selected, transactions])

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )

  const changeMonth = (nextYear: number, nextMonth: number) => {
    setYear(nextYear)
    setMonth(nextMonth)
    setActiveRange(null)
  }

  const applyRange = (next: DateRange) => {
    setActiveRange(next)
    const endDate = localDateKeyToDate(next.to)
    if (endDate) {
      setYear(endDate.getFullYear())
      setMonth(endDate.getMonth() + 1)
    }
    setRangeOpen(false)
  }

  const scopedTransactions = useMemo(() => {
    if (activeRange) {
      return transactions.filter((transaction) => {
        const key = toDateKey(transaction.occurred_at)
        return key >= activeRange.from && key <= activeRange.to
      })
    }
    return transactions.filter((transaction) => inMonth(transaction.occurred_at, year, month))
  }, [activeRange, month, transactions, year])

  const bankOptions = useMemo(
    () => buildBankOptions(trackedBanks, scopedTransactions),
    [scopedTransactions, trackedBanks],
  )
  const activeBankFilter: DbBankId | 'all' =
    bankFilter !== 'all' && !bankOptions.includes(bankFilter)
      ? 'all'
      : bankFilter

  const bankScopedTransactions = useMemo(
    () =>
      activeBankFilter === 'all'
        ? scopedTransactions
        : scopedTransactions.filter(
            (transaction) => transaction.bank === activeBankFilter,
          ),
    [activeBankFilter, scopedTransactions],
  )

  const periodTotals = useMemo(() => {
    let income = 0
    let expense = 0
    for (const transaction of bankScopedTransactions) {
      if (countsInIncome(transaction)) {
        income += transaction.amount
      } else if (countsInExpense(transaction)) {
        expense += transaction.amount
      }
    }
    return { income, expense, net: income - expense }
  }, [bankScopedTransactions])

  const filteredTransactions = useMemo(() => {
    const query = search.trim().toLowerCase()

    return bankScopedTransactions.filter((transaction) => {
      if ((filter === 'income' || filter === 'expense') && transaction.kind !== filter) {
        return false
      }
      if (!query) {
        return true
      }

      const categoryName =
        (transaction.category_id ? categoryById.get(transaction.category_id)?.name : undefined) ??
        transaction.category_name ??
        ''

      return (
        transaction.comment.toLowerCase().includes(query) ||
        categoryName.toLowerCase().includes(query)
      )
    })
  }, [bankScopedTransactions, categoryById, filter, search])

  const selectTransaction = (transaction: Transaction) => {
    setEditFocus(null)
    setSelected(transaction)
  }

  const selectCategory = (transaction: Transaction) => {
    setEditFocus('category')
    setSelected(transaction)
  }

  const emptyMessage =
    search.trim() || filter !== 'all'
      ? 'По запросу ничего не найдено'
      : activeBankFilter !== 'all'
        ? 'У этого банка операций нет'
        : activeRange
          ? 'За выбранный период операций нет'
          : 'Операций за этот месяц нет'

  return (
    <>
      <PageShell>
        <header className="mb-4 pr-24">
          <h1 className="text-[28px] font-bold tracking-tight">История</h1>
        </header>

      <MonthSwitcher
        year={year}
        month={month}
        onChange={changeMonth}
        action={
          <button
            type="button"
            aria-label="Выбрать дату или период"
            aria-expanded={rangeOpen}
            onClick={() => setRangeOpen(true)}
            className={cn(
              'flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
              activeRange ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-200',
            )}
          >
            <CalendarDays
              size={14}
              className={activeRange ? 'text-black/70' : 'text-zinc-400'}
            />
            Дата
          </button>
        }
      />

      {activeRange ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-zinc-900 px-3.5 py-2.5">
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-zinc-300">
            <CalendarDays size={15} className="shrink-0 text-zinc-500" />
            <span className="truncate">
              {formatPeriodRangeLabel(activeRange.from, activeRange.to)}
            </span>
          </span>
          <button
            type="button"
            aria-label="Сбросить период"
            onClick={() => setActiveRange(null)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300 transition-transform duration-150 active:scale-[0.97]"
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <section className="mt-3 rounded-3xl bg-zinc-900 p-4" aria-label="Итоги периода">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-medium text-zinc-500">Итог за период</p>
          <span className="truncate text-[12px] font-medium text-zinc-500">
            {activeBankFilter === 'all' ? 'Все банки' : bankShortLabel(activeBankFilter)}
          </span>
        </div>
        {loading ? (
          <>
            <span className="mt-1.5 block text-[26px] font-bold leading-none">
              <SkeletonText sample="+12 345 сом" />
            </span>
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-3">
              <div className="min-w-0">
                <p className="text-[12px] text-zinc-500">Приходы</p>
                <span className="mt-0.5 block text-[15px] font-semibold">
                  <SkeletonText sample="+99 999 сом" />
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-[12px] text-zinc-500">Расходы</p>
                <span className="mt-0.5 block text-[15px] font-semibold">
                  <SkeletonText sample="−99 999 сом" />
                </span>
              </div>
            </div>
          </>
        ) : (
          <>
            <span className="mt-1.5 block">
              <RollingNumber
                value={periodTotals.net}
                showSign
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className={cn(
                  'text-[26px] font-bold leading-none',
                  periodTotals.net > 0
                    ? 'text-emerald-400'
                    : periodTotals.net < 0
                      ? 'text-red-400'
                      : 'text-white',
                )}
              />
            </span>
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-zinc-800 pt-3">
              <div className="min-w-0">
                <p className="text-[12px] text-zinc-500">Приходы</p>
                <span className="mt-0.5 block">
                  <RollingNumber
                    value={periodTotals.income}
                    decimals={2}
                    trimZeroDecimals
                    suffix=" сом"
                    className="text-[15px] font-semibold text-emerald-400"
                  />
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-[12px] text-zinc-500">Расходы</p>
                <span className="mt-0.5 block">
                  <RollingNumber
                    value={periodTotals.expense}
                    decimals={2}
                    trimZeroDecimals
                    suffix=" сом"
                    className="text-[15px] font-semibold text-red-400"
                  />
                </span>
              </div>
            </div>
          </>
        )}
      </section>

      <div className="mt-4">
        <TransactionFilters value={filter} onChange={setFilter} />
      </div>

      <div className="mt-2.5">
        <BankFilters
          value={activeBankFilter}
          onChange={setBankFilter}
          banks={bankOptions}
        />
      </div>

      <div className="relative mt-3">
        <Search
          size={16}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
        />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Поиск по комментарию или категории"
          className="h-11 w-full rounded-2xl bg-zinc-900 pl-10 pr-10 text-[16px] text-white outline-none placeholder:text-zinc-600"
        />
        {search ? (
          <button
            type="button"
            aria-label="Очистить поиск"
            onClick={() => setSearch('')}
            className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-zinc-800 text-zinc-400 transition-transform duration-150 active:scale-[0.97]"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      <div className="mt-5">
        {loading ? (
          <TransactionListSkeleton />
        ) : (
          <FadeIn
            key={`${year}-${month}-${filter}-${activeBankFilter}-${activeRange?.from ?? ''}-${activeRange?.to ?? ''}`}
          >
            <TransactionList
              transactions={filteredTransactions}
              categories={categories}
              onSelect={selectTransaction}
              onSelectCategory={selectCategory}
              emptyMessage={emptyMessage}
            />
          </FadeIn>
        )}
      </div>

      </PageShell>

      <HistoryRangeSheet
        open={rangeOpen}
        activeRange={activeRange}
        onApply={applyRange}
        onReset={() => {
          setActiveRange(null)
          setRangeOpen(false)
        }}
        onClose={() => setRangeOpen(false)}
      />

      <TransactionEditSheet
        transaction={selected}
        categories={categories}
        onClose={() => {
          setSelected(null)
          setEditFocus(null)
        }}
        onCategoryCreated={addCategory}
        focusField={editFocus}
      />
    </>
  )
}

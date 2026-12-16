/**
 * Карта файла:
 * - HomePage — главный экран: текущий баланс, банки, выбор периода, сводка приходов/расходов,
 *   интерактивный разбор расходов по категориям и лента последних операций.
 */

import { ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  CategoryBreakdown,
  CategoryBreakdownSkeleton,
  PeriodTransactionsSheet,
  usePeriodSummary,
  type CategoryShare,
} from '@/modules/analytics'
import { CategoriesSheet, useCategories } from '@/modules/categories'
import { BalanceSheet } from '@/modules/profile'
import {
  AddTransactionSheet,
  BankCards,
  QuickAddFab,
  QuickInputSheet,
  TransactionEditSheet,
  TransactionList,
  transactionService,
  useTransactionJournal,
  type Transaction,
} from '@/modules/transactions'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { cn } from '@/shared/lib/cn'
import {
  formatPeriodRangeLabel,
  shiftDateKey,
  toDateKey,
  toLocalDateKey,
} from '@/shared/lib/formatters'
import { useBalanceVisibility } from '@/shared/lib/useBalanceVisibility'
import { sortBanks } from '@/shared/model/banks'
import type { DbBankId, MoneyKind } from '@/shared/model/database'
import { Amount } from '@/shared/ui/Amount'
import { BalanceEyeButton, balanceMaskClass } from '@/shared/ui/BalanceEyeButton'
import { FadeIn } from '@/shared/ui/FadeIn'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { SkeletonText } from '@/shared/ui/Skeleton'

type PeriodMode = 'month' | 'week' | 'range'

interface PeriodRange {
  from: string
  to: string
}

type Drilldown =
  | { kind: 'category'; key: string; name: string }
  | { kind: 'flow'; flow: MoneyKind }

const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodMode; label: string }> = [
  { value: 'month', label: 'Текущий месяц' },
  { value: 'week', label: 'Неделя' },
  { value: 'range', label: 'Произвольный диапазон' },
]

function categoryShareKey(item: CategoryShare): string {
  if (item.category_id) {
    return item.category_id
  }
  return `name:${item.category_name.trim() || 'Без категории'}`
}

function transactionCategoryKey(transaction: Transaction): string {
  if (transaction.category_id) {
    return transaction.category_id
  }
  return `name:${(transaction.category_name ?? '').trim() || 'Без категории'}`
}

function PeriodTotalsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3" role="status" aria-label="Загрузка сводки за период">
      {[0, 1].map((index) => (
        <div key={index} className="rounded-3xl bg-zinc-900 p-4">
          <p className="text-[13px] font-medium text-zinc-500">
            <SkeletonText sample={index === 0 ? 'Приходы' : 'Расходы'} />
          </p>
          <span className="mt-2 block text-[22px] font-semibold text-zinc-100">
            <SkeletonText sample="99 999 сом" />
          </span>
        </div>
      ))}
    </div>
  )
}

export function HomePage() {
  const { hidden, toggle } = useBalanceVisibility()
  const todayKey = useMemo(() => toLocalDateKey(new Date()), [])
  const monthStartKey = useMemo(() => `${todayKey.slice(0, 8)}01`, [todayKey])
  const weekStartKey = useMemo(() => shiftDateKey(todayKey, -6), [todayKey])

  const [periodMode, setPeriodMode] = useState<PeriodMode>('month')
  const [customFrom, setCustomFrom] = useState(monthStartKey)
  const [customTo, setCustomTo] = useState(todayKey)
  const [selected, setSelected] = useState<Transaction | null>(null)
  const [reviewFocus, setReviewFocus] = useState<'note' | 'category' | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [drilldown, setDrilldown] = useState<Drilldown | null>(null)
  const [drilldownOpen, setDrilldownOpen] = useState(false)
  const [balance, setBalance] = useState<number | null>(null)
  const [bankFilter, setBankFilter] = useState<DbBankId | 'all'>('all')
  const [trackedBanks, setTrackedBanks] = useState<DbBankId[]>([])

  const range = useMemo<PeriodRange>(() => {
    if (periodMode === 'week') {
      return { from: weekStartKey, to: todayKey }
    }
    if (periodMode === 'range') {
      return { from: customFrom, to: customTo }
    }
    return { from: monthStartKey, to: todayKey }
  }, [customFrom, customTo, monthStartKey, periodMode, todayKey, weekStartKey])

  const { summary, loading: summaryLoading } = usePeriodSummary(
    range.from,
    range.to,
    bankFilter,
  )
  const { categories, addCategory } = useCategories()
  const { transactions, loading: transactionsLoading } = useTransactionJournal()
  const remote = isSupabaseConfigured()
  const demo = !remote

  const reviewTxId = searchParams.get('review_tx')
  const txId = searchParams.get('tx')
  const focusParam = searchParams.get('focus')

  useEffect(() => {
    const targetId = txId ?? reviewTxId
    if (!targetId || transactionsLoading) {
      return
    }

    let cancelled = false

    const openTarget = (target: Transaction) => {
      setSelected(target)
      if (txId) {
        setReviewFocus(target.category_id ? null : 'category')
      } else {
        setReviewFocus(
          focusParam === 'note' || focusParam === 'category' ? focusParam : null,
        )
      }
      setSearchParams({}, { replace: true })
    }

    const localTarget = transactions.find(
      (transaction) => transaction.id === targetId,
    )
    if (localTarget) {
      openTarget(localTarget)
      return
    }

    // Операция могла ещё не попасть в локальный журнал (например, сразу после push) —
    // пробуем загрузить её напрямую, прежде чем потерять deep-link.
    void (async () => {
      try {
        const rows = await transactionService.list()
        if (cancelled) {
          return
        }
        const freshTarget = rows.find((transaction) => transaction.id === targetId)
        if (freshTarget) {
          openTarget(freshTarget)
          notifyFinanceChanges()
          return
        }
        setSearchParams({}, { replace: true })
      } catch {
        if (!cancelled) {
          setSearchParams({}, { replace: true })
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [
    focusParam,
    reviewTxId,
    setSearchParams,
    transactions,
    transactionsLoading,
    txId,
  ])

  useEffect(() => {
    if (summary) {
      setBalance(summary.balance)
    }
  }, [summary])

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

  useEffect(() => {
    let active = true

    void (async () => {
      try {
        const [rows, profile] = await Promise.all([
          transactionService.list(),
          getFinanceAdapter()
            .getProfile()
            .catch(() => null),
        ])

        if (!active) {
          return
        }

        if (profile) {
          setTrackedBanks(
            profile.tracked_banks.length > 0
              ? profile.tracked_banks
              : [profile.primary_bank],
          )
        }

        const needsInitialBalance =
          profile !== null && !profile.initial_balance_set && rows.length === 0

        if (needsInitialBalance) {
          setWelcomeOpen(true)
        }
      } catch {
        // При ошибке загрузки не блокируем главный экран
      }
    })()

    return () => {
      active = false
    }
  }, [])

  const closeWelcome = () => {
    setWelcomeOpen(false)
  }

  const closeEditSheet = () => {
    setSelected(null)
    setReviewFocus(null)
  }

  const rangeTransactions = useMemo(() => {
    const { from, to } = range
    return transactions.filter((transaction) => {
      const key = toDateKey(transaction.occurred_at)
      if (key < from || key > to) {
        return false
      }
      return bankFilter === 'all' || transaction.bank === bankFilter
    })
  }, [bankFilter, range, transactions])

  const bankOptions = useMemo(() => {
    if (trackedBanks.length > 0) {
      return sortBanks(trackedBanks)
    }
    const fromTransactions = transactions
      .map((transaction) => transaction.bank)
      .filter((bank): bank is DbBankId => Boolean(bank))
    return sortBanks(Array.from(new Set(fromTransactions)))
  }, [trackedBanks, transactions])

  const bankBalances = useMemo(() => {
    const result = new Map<DbBankId, number | null>()
    for (const transaction of transactions) {
      if (!transaction.bank || result.has(transaction.bank)) {
        continue
      }
      if (
        typeof transaction.balance === 'number' &&
        Number.isFinite(transaction.balance)
      ) {
        result.set(transaction.bank, transaction.balance)
      }
    }
    return result
  }, [transactions])

  const recentTransactions = useMemo(
    () => rangeTransactions.slice(0, 10),
    [rangeTransactions],
  )

  const handleBankSelect = (nextBank: DbBankId | 'all') => {
    setBankFilter((current) =>
      nextBank !== 'all' && current === nextBank ? 'all' : nextBank,
    )
  }

  const selectTransaction = (transaction: Transaction) => {
    setReviewFocus(null)
    setSelected(transaction)
  }

  const selectCategory = (transaction: Transaction) => {
    setReviewFocus('category')
    setSelected(transaction)
  }

  const drilldownTransactions = useMemo(() => {
    if (!drilldown) {
      return []
    }
    if (drilldown.kind === 'flow') {
      return rangeTransactions.filter((transaction) => transaction.kind === drilldown.flow)
    }
    return rangeTransactions.filter(
      (transaction) =>
        transaction.kind === 'expense' &&
        transactionCategoryKey(transaction) === drilldown.key,
    )
  }, [drilldown, rangeTransactions])

  const openCategory = (item: CategoryShare) => {
    if (item.amount <= 0) {
      return
    }
    setDrilldown({
      kind: 'category',
      key: categoryShareKey(item),
      name: item.category_name,
    })
    setDrilldownOpen(true)
  }

  const openFlow = (flow: MoneyKind) => {
    setDrilldown({ kind: 'flow', flow })
    setDrilldownOpen(true)
  }

  const closeDrilldown = () => {
    setDrilldownOpen(false)
  }

  const selectFromDrilldown = (transaction: Transaction) => {
    setDrilldownOpen(false)
    setReviewFocus(null)
    setSelected(transaction)
  }

  const drilldownTitle = drilldown
    ? drilldown.kind === 'category'
      ? drilldown.name
      : drilldown.flow === 'income'
        ? 'Приходы'
        : 'Расходы'
    : ''

  const changeCustomFrom = (value: string) => {
    if (!value) {
      return
    }
    setCustomFrom(value)
    setCustomTo((current) => (value > current ? value : current))
  }

  const changeCustomTo = (value: string) => {
    if (!value) {
      return
    }
    setCustomTo(value)
    setCustomFrom((current) => (value < current ? value : current))
  }

  return (
    <div className="mx-auto min-h-dvh max-w-lg overflow-x-hidden bg-black px-5 pb-36 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-5 flex items-end justify-between gap-3 pr-12">
        <div className="min-w-0">
          <h1 className="truncate whitespace-nowrap text-[26px] font-bold tracking-tight min-[380px]:text-[32px]">
            Мои финансы
          </h1>
        </div>
        {demo ? (
          <span className="shrink-0 rounded-full bg-zinc-900 px-3 py-1 text-[12px] font-semibold text-zinc-400">
            Demo
          </span>
        ) : null}
      </header>

      <section className="rounded-3xl bg-zinc-900 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-zinc-500">Текущий баланс</p>
            {balance === null && summaryLoading ? (
              <span className="mt-2 block text-[34px] font-bold leading-none">
                <SkeletonText sample="999 999 сом" />
              </span>
            ) : (
              <span className={cn('mt-2 block', balanceMaskClass(hidden))}>
                <Amount
                  value={balance ?? 0}
                  kind={(balance ?? 0) >= 0 ? 'income' : 'expense'}
                  size="xl"
                />
              </span>
            )}
          </div>
          <BalanceEyeButton hidden={hidden} onToggle={toggle} />
        </div>
      </section>

      {bankOptions.length > 0 ? (
        <BankCards
          banks={bankOptions}
          active={bankFilter}
          totalBalance={balance}
          balances={bankBalances}
          hidden={hidden}
          onSelect={handleBankSelect}
        />
      ) : null}

      <section className="mt-5">
        <SegmentedControl
          value={periodMode}
          options={PERIOD_OPTIONS}
          onChange={setPeriodMode}
          compact
        />

        {periodMode === 'range' ? (
          <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-3xl bg-zinc-900 p-3">
            <label className="block min-w-0">
              <span className="mb-1.5 block px-1 text-[12px] font-medium text-zinc-500">С</span>
              <span className="block min-w-0 overflow-hidden rounded-2xl bg-zinc-800">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(event) => changeCustomFrom(event.target.value)}
                  aria-label="Дата с"
                  className="box-border h-11 w-full min-w-0 max-w-full appearance-none bg-transparent px-3 text-[14px] tabular-nums text-white outline-none"
                  style={{ colorScheme: 'dark' }}
                />
              </span>
            </label>
            <label className="block min-w-0">
              <span className="mb-1.5 block px-1 text-[12px] font-medium text-zinc-500">По</span>
              <span className="block min-w-0 overflow-hidden rounded-2xl bg-zinc-800">
                <input
                  type="date"
                  value={customTo}
                  onChange={(event) => changeCustomTo(event.target.value)}
                  aria-label="Дата по"
                  className="box-border h-11 w-full min-w-0 max-w-full appearance-none bg-transparent px-3 text-[14px] tabular-nums text-white outline-none"
                  style={{ colorScheme: 'dark' }}
                />
              </span>
            </label>
          </div>
        ) : null}

        <div className="mt-2 flex items-center gap-1.5 px-1 text-[12px] text-zinc-500">
          <CalendarDays size={13} className="shrink-0" />
          <span className="truncate">{formatPeriodRangeLabel(range.from, range.to)}</span>
        </div>
      </section>

      <div className="mt-4 space-y-3">
        {summaryLoading ? (
          <>
            <PeriodTotalsSkeleton />
            <CategoryBreakdownSkeleton />
          </>
        ) : summary ? (
          <FadeIn key={`${range.from}..${range.to}..${bankFilter}`} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => openFlow('income')}
                className="rounded-3xl bg-zinc-900 p-4 text-left transition-transform duration-150 active:scale-[0.97]"
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-500">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-400">
                    <ArrowDownLeft size={14} />
                  </span>
                  Приходы
                </span>
                <span className={cn('mt-2 block', balanceMaskClass(hidden))}>
                  <Amount value={summary.income} kind="income" size="md" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => openFlow('expense')}
                className="rounded-3xl bg-zinc-900 p-4 text-left transition-transform duration-150 active:scale-[0.97]"
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-500">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-400/15 text-red-400">
                    <ArrowUpRight size={14} />
                  </span>
                  Расходы
                </span>
                <span className={cn('mt-2 block', balanceMaskClass(hidden))}>
                  <Amount value={summary.expense} kind="expense" size="md" />
                </span>
              </button>
            </div>

            <CategoryBreakdown
              items={summary.byCategory}
              total={summary.expense}
              onSelectCategory={openCategory}
              onManage={() => setCategoriesOpen(true)}
              periodLabel={formatPeriodRangeLabel(range.from, range.to)}
            />
          </FadeIn>
        ) : (
          <div className="rounded-3xl bg-zinc-900 px-5 py-8 text-center text-[14px] text-zinc-500">
            Не удалось загрузить сводку за период
          </div>
        )}
      </div>

      <section className="mt-5">
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <h2 className="text-[16px] font-semibold">Операции</h2>
          <Link
            to="/history"
            className="flex items-center gap-0.5 text-[13px] font-medium text-zinc-500 transition-colors duration-150 hover:text-zinc-300"
          >
            Вся история
            <ChevronRight size={14} />
          </Link>
        </div>
        {transactionsLoading ? (
          <div className="h-40 rounded-3xl bg-zinc-900" />
        ) : (
          <TransactionList
            transactions={recentTransactions}
            categories={categories}
            onSelect={selectTransaction}
            onSelectCategory={selectCategory}
            emptyMessage={
              bankFilter === 'all'
                ? 'За этот период операций нет'
                : 'У этого банка операций за период нет'
            }
          />
        )}
      </section>

      <QuickAddFab onManual={() => setAdding(true)} onVoice={() => setQuickOpen(true)} />

      <PeriodTransactionsSheet
        open={drilldownOpen}
        title={drilldownTitle}
        subtitle={formatPeriodRangeLabel(range.from, range.to)}
        transactions={drilldownTransactions}
        categories={categories}
        onClose={closeDrilldown}
        onSelectTransaction={selectFromDrilldown}
        onSelectCategory={selectCategory}
      />
      <TransactionEditSheet
        transaction={selected}
        categories={categories}
        onClose={closeEditSheet}
        onCategoryCreated={addCategory}
        focusField={reviewFocus}
      />
      <AddTransactionSheet
        open={adding}
        categories={categories}
        onClose={() => setAdding(false)}
        onCategoryCreated={addCategory}
      />
      <QuickInputSheet
        open={quickOpen}
        categories={categories}
        onClose={() => setQuickOpen(false)}
      />
      <CategoriesSheet
        open={categoriesOpen}
        onClose={() => setCategoriesOpen(false)}
      />
      <BalanceSheet open={welcomeOpen} mode="welcome" onClose={closeWelcome} />
    </div>
  )
}

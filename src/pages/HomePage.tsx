/**
 * Карта файла:
 * - HomePage — главный экран: текущий баланс, банки, выбор периода, сводка приходов/расходов,
 *   интерактивный разбор расходов по категориям и лента последних операций.
 */

import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Coins,
  HandCoins,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  CategoryBreakdown,
  CategoryBreakdownSkeleton,
  PeriodTransactionsSheet,
  usePeriodSummary,
  type CategoryBudgetHint,
  type CategoryShare,
} from '@/modules/analytics'
import {
  CategoriesSheet,
  useCategories,
  useCategoryBudgets,
  type Category,
} from '@/modules/categories'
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
import { RollingNumber } from '@/components/ui/RollingNumber'
import { calculateDailyAllowance } from '@/lib/burnRate'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { notifyFinanceChanges } from '@/shared/api/financeEvents'
import { cn } from '@/shared/lib/cn'
import {
  formatKgsPlain,
  formatPeriodRangeLabel,
  shiftDateKey,
  toDateKey,
  toLocalDateKey,
} from '@/shared/lib/formatters'
import { categoryIdentityKey } from '@/shared/lib/categoryIdentity'
import { useBalanceVisibility } from '@/shared/lib/useBalanceVisibility'
import { useTrackedBanks } from '@/shared/lib/useTrackedBanks'
import { buildBankOptions } from '@/shared/model/banks'
import type { DbBankId, MoneyKind } from '@/shared/model/database'
import { BalanceEyeButton, balanceMaskClass } from '@/shared/ui/BalanceEyeButton'
import { FadeIn } from '@/shared/ui/FadeIn'
import { PageShell } from '@/shared/ui/PageShell'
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
  return categoryIdentityKey(item.category_id, item.category_name)
}

const UNREVIEWED_CATEGORY_NAMES = new Set(['не разобрано', 'без категории'])

function isUnreviewedTransaction(transaction: Transaction): boolean {
  if (transaction.is_reviewed === false) {
    return true
  }
  const name = (transaction.category_name ?? '').trim().toLowerCase()
  if (UNREVIEWED_CATEGORY_NAMES.has(name)) {
    return true
  }
  return !transaction.category_id && !name
}

function transactionCategoryKey(
  transaction: Transaction,
  categoryById: ReadonlyMap<string, Category>,
  categoryByName: ReadonlyMap<string, Category>,
): string {
  const rawName = transaction.category_name?.trim() ?? ''
  const resolved =
    (transaction.category_id
      ? categoryById.get(transaction.category_id)
      : undefined) ??
    (rawName ? categoryByName.get(rawName.toLowerCase()) : undefined)
  return categoryIdentityKey(
    resolved?.id ?? transaction.category_id,
    resolved?.name ?? transaction.category_name,
  )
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
  const trackedBanks = useTrackedBanks()

  const range = useMemo<PeriodRange>(() => {
    if (periodMode === 'week') {
      return { from: weekStartKey, to: todayKey }
    }
    if (periodMode === 'range') {
      return { from: customFrom, to: customTo }
    }
    return { from: monthStartKey, to: todayKey }
  }, [customFrom, customTo, monthStartKey, periodMode, todayKey, weekStartKey])

  const { categories, addCategory } = useCategories()
  const { byCategoryId: categoryBudgets } = useCategoryBudgets()
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const categoryByName = useMemo(
    () =>
      new Map(
        categories.map((category) => [
          category.name.trim().toLowerCase(),
          category,
        ]),
      ),
    [categories],
  )
  const { transactions, loading: transactionsLoading } = useTransactionJournal()
  const bankOptions = useMemo(
    () => buildBankOptions(trackedBanks, transactions),
    [trackedBanks, transactions],
  )
  const activeBankFilter: DbBankId | 'all' =
    bankFilter !== 'all' && !bankOptions.includes(bankFilter)
      ? 'all'
      : bankFilter
  const { summary, loading: summaryLoading } = usePeriodSummary(
    range.from,
    range.to,
    activeBankFilter,
  )
  const budgetHints = useMemo(() => {
    const hints = new Map<string, CategoryBudgetHint>()
    if (!summary) {
      return hints
    }
    for (const item of summary.byCategory) {
      const resolvedId =
        item.category_id ??
        categoryByName.get((item.category_name ?? '').trim().toLowerCase())?.id ??
        ''
      const state = resolvedId ? categoryBudgets.get(resolvedId) : undefined
      if (!state) {
        continue
      }
      hints.set(categoryShareKey(item), {
        monthly_limit: state.budget.monthly_limit,
        spent: state.spent,
        willExhaust: state.burnRate.willExhaust,
        level: state.burnRate.level,
        exhaustionDate: state.burnRate.exhaustionDate,
        shortfallDays: state.burnRate.shortfallDays,
      })
    }
    return hints
  }, [categoryBudgets, categoryByName, summary])
  const dailyAllowance = useMemo(
    () => calculateDailyAllowance({ balance: balance ?? 0, plannedPayments: 0 }),
    [balance],
  )
  const remote = isSupabaseConfigured()
  const demo = !remote

  const reviewTxId = searchParams.get('review_tx')
  const txId = searchParams.get('tx')
  const focusParam = searchParams.get('focus')
  const reviewNext = searchParams.get('review_next') === '1'

  useEffect(() => {
    if (!reviewNext || transactionsLoading) {
      return
    }
    const nextUnreviewed = transactions.find(isUnreviewedTransaction)
    if (nextUnreviewed) {
      setReviewFocus('category')
      setSelected(nextUnreviewed)
    }
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('review_next')
        return next
      },
      { replace: true },
    )
  }, [reviewNext, setSearchParams, transactions, transactionsLoading])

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
      return activeBankFilter === 'all' || transaction.bank === activeBankFilter
    })
  }, [activeBankFilter, range, transactions])

  const bankBalances = useMemo(() => {
    const latest = new Map<DbBankId, { balance: number; time: number }>()
    for (const transaction of transactions) {
      if (
        !transaction.bank ||
        typeof transaction.balance !== 'number' ||
        !Number.isFinite(transaction.balance)
      ) {
        continue
      }
      const time = new Date(transaction.occurred_at).getTime()
      const current = latest.get(transaction.bank)
      if (!current || (Number.isFinite(time) && time > current.time)) {
        latest.set(transaction.bank, {
          balance: transaction.balance,
          time: Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY,
        })
      }
    }
    const result = new Map<DbBankId, number | null>()
    for (const bank of bankOptions) {
      result.set(bank, latest.get(bank)?.balance ?? null)
    }
    return result
  }, [bankOptions, transactions])

  const recentTransactions = useMemo(
    () => rangeTransactions.slice(0, 10),
    [rangeTransactions],
  )

  const handleBankSelect = (nextBank: DbBankId | 'all') => {
    setBankFilter(
      nextBank !== 'all' && activeBankFilter === nextBank ? 'all' : nextBank,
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
        transactionCategoryKey(
          transaction,
          categoryById,
          categoryByName,
        ) === drilldown.key,
    )
  }, [categoryById, categoryByName, drilldown, rangeTransactions])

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
    <>
      <PageShell>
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
                <RollingNumber
                  value={balance ?? 0}
                  decimals={2}
                  trimZeroDecimals
                  suffix=" сом"
                  className={cn(
                    'text-[34px] font-bold leading-none',
                    (balance ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400',
                  )}
                />
              </span>
            )}
          </div>
          <BalanceEyeButton hidden={hidden} onToggle={toggle} />
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/5 pt-3">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-500">
            <Coins size={13} />
            Можно тратить сегодня
          </span>
          {balance === null && summaryLoading ? (
            <SkeletonText sample="9 999 сом" />
          ) : (
            <span
              className={cn(
                'text-[14px] font-semibold tabular-nums text-zinc-200',
                balanceMaskClass(hidden),
              )}
            >
              {formatKgsPlain(Math.max(0, dailyAllowance.dailyAllowance))}
            </span>
          )}
        </div>
      </section>

      {bankOptions.length > 0 ? (
        <BankCards
          banks={bankOptions}
          active={activeBankFilter}
          totalBalance={balance}
          balances={bankBalances}
          hidden={hidden}
          onSelect={handleBankSelect}
        />
      ) : null}

      <Link
        to="/debts"
        className="mt-3 flex items-center gap-3 rounded-3xl bg-zinc-900 px-4 py-3.5 transition-transform duration-150 active:scale-[0.98]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
          <HandCoins size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-zinc-100">
            Долги и расчёты
          </span>
          <span className="mt-0.5 block text-[11px] text-zinc-500">
            Кто кому должен и возвраты
          </span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-zinc-600" />
      </Link>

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
                  className="box-border h-11 w-full min-w-0 max-w-full appearance-none bg-transparent px-3 text-[16px] tabular-nums text-white outline-none"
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
                  className="box-border h-11 w-full min-w-0 max-w-full appearance-none bg-transparent px-3 text-[16px] tabular-nums text-white outline-none"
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
        {summaryLoading && !summary ? (
          <>
            <PeriodTotalsSkeleton />
            <CategoryBreakdownSkeleton />
          </>
        ) : summary ? (
          <FadeIn className="space-y-3">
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
                  <RollingNumber
                    value={summary.income}
                    decimals={2}
                    trimZeroDecimals
                    suffix=" сом"
                    className="text-[22px] font-semibold text-emerald-400"
                  />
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
                  <RollingNumber
                    value={summary.expense}
                    decimals={2}
                    trimZeroDecimals
                    suffix=" сом"
                    className="text-[22px] font-semibold text-red-400"
                  />
                </span>
              </button>
            </div>

            <CategoryBreakdown
              items={summary.byCategory}
              total={summary.expense}
              onSelectCategory={openCategory}
              onManage={() => setCategoriesOpen(true)}
              periodLabel={formatPeriodRangeLabel(range.from, range.to)}
              budgetHints={budgetHints}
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
              activeBankFilter === 'all'
                ? 'За этот период операций нет'
                : 'У этого банка операций за период нет'
            }
          />
        )}
      </section>
      </PageShell>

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
    </>
  )
}

/**
 * Карта файла:
 * - HomePage — сводка месяца, выписка за период, детализация по типу, лента операций
 */

import { CalendarRange, Search, Smartphone, User, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CategoryBars,
  CategoryBarsSkeleton,
  MonthSwitcher,
  StatementSheet,
  SummaryCards,
  SummaryCardsSkeleton,
  TypeBreakdownSheet,
  useMonthlySummary,
} from '@/modules/analytics'
import { useCategories } from '@/modules/categories'
import { MbankOnboardingSheet } from '@/modules/mbank'
import { BalanceSheet } from '@/modules/profile'
import {
  AddTransactionSheet,
  QuickAddFab,
  TransactionEditSheet,
  TransactionFilters,
  TransactionList,
  TransactionListSkeleton,
  transactionService,
  useTransactions,
  type Transaction,
  type TransactionFilter,
} from '@/modules/transactions'
import { isSupabaseConfigured } from '@/shared/api/env'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { useAuthSession } from '@/shared/api/useAuthSession'
import type { MoneyKind } from '@/shared/model/database'
import { FadeIn } from '@/shared/ui/FadeIn'
import { IconButton } from '@/shared/ui/IconButton'

function mbankSeenKey(userId: string): string {
  return `finance.mbank-onboarding-seen:${userId}`
}

function isMbankOnboardingSeen(userId: string): boolean {
  try {
    return localStorage.getItem(mbankSeenKey(userId)) === '1'
  } catch {
    return true
  }
}

function markMbankOnboardingSeen(userId: string): void {
  try {
    localStorage.setItem(mbankSeenKey(userId), '1')
  } catch {
  }
}

export function HomePage() {
  const navigate = useNavigate()
  const { session } = useAuthSession()
  const today = useMemo(() => new Date(), [])
  const [year, setYear] = useState(today.getFullYear())
  const [month, setMonth] = useState(today.getMonth() + 1)
  const [filter, setFilter] = useState<TransactionFilter>('all')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Transaction | null>(null)
  const [adding, setAdding] = useState(false)
  const [addingMode, setAddingMode] = useState<'manual' | 'quick'>('manual')
  const [autoDictation, setAutoDictation] = useState(false)
  const [mbankOpen, setMbankOpen] = useState(false)
  const [statementOpen, setStatementOpen] = useState(false)
  const [breakdownType, setBreakdownType] = useState<MoneyKind | null>(null)
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [pendingMbank, setPendingMbank] = useState(false)

  const { summary, loading: summaryLoading } = useMonthlySummary(year, month)
  const { categories, addCategory } = useCategories()
  const { transactions, loading } = useTransactions({ year, month, filter })
  const { transactions: unreviewedTransactions } = useTransactions({
    year,
    month,
    filter: 'unreviewed',
  })
  const remote = isSupabaseConfigured()
  const demo = !remote
  const userId = session?.user.id ?? null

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
          if (remote && userId && !isMbankOnboardingSeen(userId)) {
            setPendingMbank(true)
          }
          return
        }

        if (remote && userId && !isMbankOnboardingSeen(userId)) {
          markMbankOnboardingSeen(userId)
          if (rows.length === 0) {
            setMbankOpen(true)
          }
        }
      } catch {
        // При ошибке загрузки не блокируем главный экран
      }
    })()

    return () => {
      active = false
    }
  }, [remote, userId])

  const openMbank = () => {
    if (userId) {
      markMbankOnboardingSeen(userId)
    }
    setMbankOpen(true)
  }

  const closeWelcome = () => {
    setWelcomeOpen(false)
    if (!pendingMbank) {
      return
    }
    setPendingMbank(false)
    if (remote && userId) {
      markMbankOnboardingSeen(userId)
    }
    setMbankOpen(true)
  }

  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name])),
    [categories],
  )

  const filteredTransactions = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) {
      return transactions
    }

    return transactions.filter((transaction) => {
      const categoryName =
        (transaction.category_id ? categoryNames.get(transaction.category_id) : undefined) ??
        transaction.category_name ??
        ''

      return (
        transaction.comment.toLowerCase().includes(query) ||
        categoryName.toLowerCase().includes(query)
      )
    })
  }, [categoryNames, search, transactions])

  const nextUnreviewed = useMemo(
    () => unreviewedTransactions.filter((transaction) => transaction.id !== selected?.id),
    [selected?.id, unreviewedTransactions],
  )

  const goToNextUnreviewed = () => {
    const next = nextUnreviewed[0] ?? null
    setSelected(next)
  }

  const openAddManually = () => {
    setAddingMode('manual')
    setAutoDictation(false)
    setAdding(true)
  }

  const openAddByVoice = () => {
    setAddingMode('quick')
    setAutoDictation(true)
    setAdding(true)
  }

  const closeAdd = () => {
    setAdding(false)
    setAutoDictation(false)
  }

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-black px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-6 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-zinc-500">Личный бюджет</p>
          <h1 className="truncate whitespace-nowrap text-[26px] font-bold tracking-tight min-[380px]:text-[32px]">
            Мои финансы
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {demo ? (
            <span className="rounded-full bg-zinc-900 px-3 py-1 text-[12px] font-semibold text-zinc-400">
              Demo
            </span>
          ) : null}
          {remote ? (
            <IconButton aria-label="Автозапись из банка" onClick={openMbank}>
              <Smartphone size={18} />
            </IconButton>
          ) : null}
          <IconButton aria-label="Профиль" onClick={() => navigate('/profile')}>
            <User size={18} />
          </IconButton>
        </div>
      </header>

      <MonthSwitcher
        year={year}
        month={month}
        onChange={(nextYear, nextMonth) => {
          setYear(nextYear)
          setMonth(nextMonth)
        }}
        action={
          <button
            type="button"
            aria-label="Выписка за период"
            onClick={() => setStatementOpen(true)}
            className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-zinc-900 px-2.5 text-[13px] font-semibold text-zinc-200 transition-transform duration-150 active:scale-[0.97]"
          >
            <CalendarRange size={14} className="text-zinc-400" />
            Период
          </button>
        }
      />

      <div className="mt-5 space-y-3">
        {summaryLoading || !summary ? (
          <>
            <SummaryCardsSkeleton />
            <CategoryBarsSkeleton />
          </>
        ) : (
          <FadeIn key={`${year}-${month}`} className="space-y-3">
            <SummaryCards summary={summary} onSelectType={setBreakdownType} />
            <CategoryBars summary={summary} />
          </FadeIn>
        )}
      </div>

      <div className="mt-8 mb-4">
        <h2 className="mb-3 text-[20px] font-semibold">Операции</h2>
        <TransactionFilters value={filter} onChange={setFilter} />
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
      </div>

      <div className="pb-28">
        {loading ? (
          <TransactionListSkeleton />
        ) : (
          <FadeIn key={`${year}-${month}-${filter}`}>
            <TransactionList
              transactions={filteredTransactions}
              categories={categories}
              onSelect={setSelected}
              emptyMessage={search.trim() ? 'По запросу ничего не найдено' : undefined}
            />
          </FadeIn>
        )}
      </div>

      <QuickAddFab onManual={openAddManually} onVoice={openAddByVoice} />

      <TypeBreakdownSheet
        type={breakdownType}
        year={year}
        month={month}
        summary={summary}
        categories={categories}
        onClose={() => setBreakdownType(null)}
        onSelectTransaction={setSelected}
      />
      <StatementSheet
        open={statementOpen}
        initialYear={year}
        initialMonth={month}
        categories={categories}
        onClose={() => setStatementOpen(false)}
        onSelectTransaction={setSelected}
      />
      <AddTransactionSheet
        open={adding}
        categories={categories}
        initialMode={addingMode}
        autoStartDictation={autoDictation}
        onClose={closeAdd}
        onCategoryCreated={addCategory}
      />
      {remote ? (
        <MbankOnboardingSheet
          open={mbankOpen}
          onClose={() => setMbankOpen(false)}
          onGoToBalance={() => {
            setMbankOpen(false)
            navigate('/')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        />
      ) : null}
      <BalanceSheet open={welcomeOpen} mode="welcome" onClose={closeWelcome} />
      <TransactionEditSheet
        transaction={selected}
        categories={categories}
        nextUnreviewedCount={selected && !selected.is_reviewed ? nextUnreviewed.length : 0}
        onClose={() => setSelected(null)}
        onNext={goToNextUnreviewed}
        onCategoryCreated={addCategory}
      />
    </div>
  )
}

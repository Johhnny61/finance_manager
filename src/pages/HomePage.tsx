/**
 * Карта файла:
 * - HomePage — сводка месяца, лента операций, поиск, переход в профиль
 */

import { Plus, Search, Smartphone, User, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CategoryBars, MonthSwitcher, SummaryCards, useMonthlySummary } from '@/modules/analytics'
import { useCategories } from '@/modules/categories'
import { MbankOnboardingSheet } from '@/modules/mbank'
import {
  AddTransactionSheet,
  TransactionEditSheet,
  TransactionFilters,
  TransactionList,
  transactionService,
  useTransactions,
  type Transaction,
  type TransactionFilter,
} from '@/modules/transactions'
import { isSupabaseConfigured } from '@/shared/api/env'
import { useAuthSession } from '@/shared/api/useAuthSession'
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
  const [mbankOpen, setMbankOpen] = useState(false)

  const { summary } = useMonthlySummary(year, month)
  const { categories } = useCategories()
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
    if (!remote || !userId) {
      return
    }

    if (isMbankOnboardingSeen(userId)) {
      return
    }

    let active = true

    void transactionService
      .list()
      .then((rows) => {
        if (!active) {
          return
        }

        markMbankOnboardingSeen(userId)

        if (rows.length === 0) {
          setMbankOpen(true)
        }
      })
      .catch(() => {})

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

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-black px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="mb-6 flex items-end justify-between">
        <div>
          <p className="text-[13px] font-medium text-zinc-500">Личные финансы</p>
          <h1 className="text-[34px] font-bold tracking-tight">Сомы</h1>
        </div>
        <div className="flex items-center gap-2">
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
      />

      <div className="mt-5 space-y-3">
        {summary ? (
          <SummaryCards summary={summary} />
        ) : (
          <div className="h-40 rounded-3xl bg-zinc-900" />
        )}
        {summary ? <CategoryBars summary={summary} /> : null}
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
          <div className="h-40 rounded-3xl bg-zinc-900" />
        ) : (
          <TransactionList
            transactions={filteredTransactions}
            categories={categories}
            onSelect={setSelected}
            emptyMessage={search.trim() ? 'По запросу ничего не найдено' : undefined}
          />
        )}
      </div>

      <button
        type="button"
        aria-label="Добавить операцию"
        onClick={() => setAdding(true)}
        className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-5 flex h-14 w-14 items-center justify-center rounded-full bg-white text-black shadow-xl transition-transform duration-150 active:scale-[0.97]"
      >
        <Plus size={28} strokeWidth={2.4} />
      </button>

      <TransactionEditSheet
        transaction={selected}
        categories={categories}
        nextUnreviewedCount={selected && !selected.is_reviewed ? nextUnreviewed.length : 0}
        onClose={() => setSelected(null)}
        onNext={goToNextUnreviewed}
      />
      <AddTransactionSheet open={adding} categories={categories} onClose={() => setAdding(false)} />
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
    </div>
  )
}

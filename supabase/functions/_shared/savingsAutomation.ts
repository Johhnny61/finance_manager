/**
 * Карта файла:
 * - Чистые правила автоучёта копилки для Edge Function ingest-transaction:
 *   сопоставление маски карты/шаблона перевода, план патча операции и депозита,
 *   расчёт балансов и KPI с изоляцией виртуального счёта копилки.
 * - Не использует Deno API, поэтому проверяется обычным Node.
 */

export type AutomationTxType = 'income' | 'expense'

export interface AutomationTransaction {
  id?: string
  kind?: AutomationTxType
  type?: AutomationTxType
  amount: number
  bank?: string | null
  card_mask?: string | null
  status?: string | null
  category_id?: string | null
  category_name?: string | null
  comment?: string | null
  merchant_name?: string | null
  raw_text?: string | null
  is_reviewed?: boolean | null
  ai_suggested_category?: boolean | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean | null
  balance?: number | null
  occurred_at?: string | null
  created_at?: string | null
  source?: string | null
}

export interface AutomationGoal {
  id: string
  title: string
  storage_bank: string
  topup_bank: string
  match_card_mask?: string | null
  match_outflow_pattern?: string | null
  calibration_status?: string | null
}

export type SavingsMatchRole = 'storage' | 'topup'

export interface SavingsMatch {
  goal: AutomationGoal
  role: SavingsMatchRole
}

export interface SavingsEffectPlan {
  role: SavingsMatchRole
  goalId: string
  title: string
  patch: {
    savings_goal_id: string
    exclude_from_bank_balance: boolean
    category_name: string
    comment: string
    is_reviewed: boolean
    ai_suggested_category: boolean
  }
  /** Нужно создать автопополнение в истории копилки (дедуп по transaction_id). */
  createDeposit: boolean
  depositAmount: number
  depositTransactionId: string | null
  depositNote: string
  /** Не сохранять available_balance из пуша в снимок банка. */
  clearBalance: boolean
  /** Неразобранная парная исходящая операция в topup_bank (если найдена). */
  pairedOutgoingId: string | null
}

const PAIR_WINDOW_MS = 3 * 60 * 1000

export function getTransactionKind(
  transaction: Pick<AutomationTransaction, 'kind' | 'type'>,
): AutomationTxType {
  return (transaction.kind ?? transaction.type) === 'income' ? 'income' : 'expense'
}

export function isDeclinedStatus(transaction: Pick<AutomationTransaction, 'status'>): boolean {
  return transaction.status === 'declined'
}

export function normalizeCardMask(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .replace(/[•xX]/g, '*')
    .replace(/\s+/g, '')
}

function lastFourDigits(mask: string): string {
  const digits = mask.replace(/\D/g, '')
  return digits.length >= 4 ? digits.slice(-4) : digits
}

function isShortCardMask(mask: string): boolean {
  return /^\*{1,4}\d{4}$/.test(mask)
}

/** Сравнивает маску карты из пуша с маской, сохранённой при калибровке. */
export function cardMaskMatches(
  transactionMask: string | null | undefined,
  goalMask: string | null | undefined,
): boolean {
  const left = normalizeCardMask(transactionMask)
  const right = normalizeCardMask(goalMask)
  if (!left || !right) {
    return false
  }
  if (left === right) {
    return true
  }
  const leftLast4 = lastFourDigits(left)
  const rightLast4 = lastFourDigits(right)
  if (leftLast4.length !== 4 || leftLast4 !== rightLast4) {
    return false
  }
  return (
    (isShortCardMask(left) && right.endsWith(leftLast4)) ||
    (isShortCardMask(right) && left.endsWith(rightLast4))
  )
}

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
}

export function outflowPatternMatches(
  pattern: string | null | undefined,
  transaction: Pick<AutomationTransaction, 'merchant_name' | 'comment' | 'raw_text'>,
): boolean {
  const rawPattern = (pattern ?? '').trim()
  if (!rawPattern) {
    return false
  }
  const haystack = normalizeSearchText(
    [transaction.merchant_name ?? '', transaction.comment ?? '', transaction.raw_text ?? ''].join(' '),
  )
  if (!haystack) {
    return false
  }
  const needle = normalizeSearchText(rawPattern)
  if (needle && haystack.includes(needle)) {
    return true
  }
  try {
    return new RegExp(rawPattern, 'iu').test(haystack)
  } catch {
    return false
  }
}

function transactionTime(transaction: AutomationTransaction): number {
  const raw = transaction.occurred_at ?? transaction.created_at
  const time = raw ? new Date(raw).getTime() : Number.NaN
  return Number.isFinite(time) ? time : Number.NaN
}

export function isWithinMinutes(
  left: AutomationTransaction,
  right: AutomationTransaction,
  minutes: number,
  fallbackNow?: number,
): boolean {
  const leftTime = Number.isFinite(transactionTime(left))
    ? transactionTime(left)
    : (fallbackNow ?? Number.NaN)
  const rightTime = Number.isFinite(transactionTime(right))
    ? transactionTime(right)
    : (fallbackNow ?? Number.NaN)
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) {
    return false
  }
  return Math.abs(leftTime - rightTime) <= minutes * 60 * 1000
}

function sameAmount(left: number, right: number): boolean {
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) < 0.01
}

function isActiveGoal(goal: AutomationGoal): boolean {
  return goal.calibration_status === 'active'
}

function isUnsortedOrUnreviewed(transaction: AutomationTransaction): boolean {
  if (transaction.is_reviewed !== true) {
    return true
  }
  const name = (transaction.category_name ?? '').trim().toLowerCase()
  return name === '' || name === 'не разобрано' || name === 'без категории'
}

/**
 * Находит активную цель копилки для операции:
 * - 'storage' — входящая/расходная операция по карте виртуального счёта копилки;
 * - 'topup' — исходящий перевод из банка-источника в банк копилки.
 */
export function findSavingsMatch(
  transaction: AutomationTransaction,
  goals: readonly AutomationGoal[],
  nearbyTransactions: readonly AutomationTransaction[] = [],
): SavingsMatch | null {
  if (isDeclinedStatus(transaction)) {
    return null
  }
  const kind = getTransactionKind(transaction)

  if (transaction.bank && transaction.card_mask) {
    const storageGoal = goals.find(
      (goal) =>
        isActiveGoal(goal) &&
        goal.storage_bank === transaction.bank &&
        cardMaskMatches(transaction.card_mask, goal.match_card_mask),
    )
    if (storageGoal) {
      return { goal: storageGoal, role: 'storage' }
    }
  }

  if (kind !== 'expense' || !transaction.bank) {
    return null
  }

  for (const goal of goals) {
    if (!isActiveGoal(goal) || goal.topup_bank !== transaction.bank) {
      continue
    }
    if (
      transaction.card_mask &&
      goal.match_card_mask &&
      cardMaskMatches(transaction.card_mask, goal.match_card_mask)
    ) {
      continue
    }

    if (outflowPatternMatches(goal.match_outflow_pattern, transaction)) {
      return { goal, role: 'topup' }
    }

    const hasPairedIncoming = nearbyTransactions.some((candidate) => {
      if (isDeclinedStatus(candidate)) {
        return false
      }
      if (getTransactionKind(candidate) !== 'income') {
        return false
      }
      if (candidate.bank !== goal.storage_bank) {
        return false
      }
      if (!sameAmount(candidate.amount, transaction.amount)) {
        return false
      }
      if (!isWithinMinutes(candidate, transaction, 3)) {
        return false
      }
      const category = (candidate.category_name ?? '').trim().toLowerCase()
      return (
        category === 'копилка' ||
        candidate.savings_goal_id === goal.id ||
        cardMaskMatches(candidate.card_mask, goal.match_card_mask)
      )
    })
    if (hasPairedIncoming) {
      return { goal, role: 'topup' }
    }
  }

  return null
}

export function planSavingsAutomation(input: {
  transaction: AutomationTransaction
  goals: readonly AutomationGoal[]
  nearbyTransactions?: readonly AutomationTransaction[]
}): SavingsEffectPlan | null {
  const { transaction, goals, nearbyTransactions = [] } = input
  const match = findSavingsMatch(transaction, goals, nearbyTransactions)
  if (!match) {
    return null
  }
  const { goal, role } = match
  const kind = getTransactionKind(transaction)

  if (role === 'storage') {
    let pairedOutgoingId: string | null = null
    if (kind === 'income') {
      const paired = nearbyTransactions.find((candidate) => {
        if (!candidate.id || isDeclinedStatus(candidate)) {
          return false
        }
        if (getTransactionKind(candidate) !== 'expense') {
          return false
        }
        if (candidate.bank !== goal.topup_bank) {
          return false
        }
        if (!sameAmount(candidate.amount, transaction.amount)) {
          return false
        }
        if (!isWithinMinutes(candidate, transaction, 3)) {
          return false
        }
        if (candidate.savings_goal_id) {
          return false
        }
        if (
          candidate.card_mask &&
          goal.match_card_mask &&
          cardMaskMatches(candidate.card_mask, goal.match_card_mask)
        ) {
          return false
        }
        return isUnsortedOrUnreviewed(candidate)
      })
      pairedOutgoingId = paired?.id ?? null
    }

    return {
      role,
      goalId: goal.id,
      title: goal.title,
      patch: {
        savings_goal_id: goal.id,
        exclude_from_bank_balance: true,
        category_name: 'Копилка',
        comment: goal.title,
        is_reviewed: true,
        ai_suggested_category: false,
      },
      createDeposit: kind === 'income',
      depositAmount: transaction.amount,
      depositTransactionId: transaction.id ?? null,
      depositNote: goal.title,
      clearBalance: true,
      pairedOutgoingId,
    }
  }

  return {
    role,
    goalId: goal.id,
    title: goal.title,
    patch: {
      savings_goal_id: goal.id,
      exclude_from_bank_balance: false,
      category_name: 'Копилка',
      comment: goal.title,
      is_reviewed: true,
      ai_suggested_category: false,
    },
    createDeposit: false,
    depositAmount: 0,
    depositTransactionId: null,
    depositNote: goal.title,
    clearBalance: false,
    pairedOutgoingId: null,
  }
}

/** Последний баланс банка с учётом изоляции копилки и отклонённых операций. */
export function computeLatestBankBalance(
  transactions: readonly AutomationTransaction[],
  bank?: string,
): number | null {
  let bestTime = Number.NEGATIVE_INFINITY
  let balance: number | null = null
  for (const transaction of transactions) {
    if (bank && transaction.bank !== bank) {
      continue
    }
    if (isDeclinedStatus(transaction) || transaction.exclude_from_bank_balance === true) {
      continue
    }
    if (typeof transaction.balance !== 'number' || !Number.isFinite(transaction.balance)) {
      continue
    }
    const time = transactionTime(transaction)
    const comparable = Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY
    if (comparable >= bestTime) {
      bestTime = comparable
      balance = transaction.balance
    }
  }
  return balance
}

/** Доступный баланс по операциям: входящие на копилку не увеличивают его. */
export function computeAvailableBalance(
  transactions: readonly AutomationTransaction[],
  initialBalance = 0,
): number {
  let balance = initialBalance
  for (const transaction of transactions) {
    if (isDeclinedStatus(transaction) || transaction.exclude_from_bank_balance === true) {
      continue
    }
    if (getTransactionKind(transaction) === 'income') {
      balance += transaction.amount
    } else {
      balance -= transaction.amount
    }
  }
  return Math.round(balance * 100) / 100
}

/** KPI «Приходы»: без отклонённых и без входящих на копилку. */
export function computeIncomeTotal(transactions: readonly AutomationTransaction[]): number {
  return transactions.reduce((sum, transaction) => {
    if (isDeclinedStatus(transaction) || transaction.exclude_from_bank_balance === true) {
      return sum
    }
    if (transaction.savings_goal_id) {
      return sum
    }
    return getTransactionKind(transaction) === 'income' ? sum + transaction.amount : sum
  }, 0)
}

/** Расходы для бюджета/Burn Rate: без отклонённых и переводов в копилку. */
export function computeExpenseTotal(transactions: readonly AutomationTransaction[]): number {
  return transactions.reduce((sum, transaction) => {
    if (isDeclinedStatus(transaction) || transaction.exclude_from_bank_balance === true) {
      return sum
    }
    if (transaction.savings_goal_id) {
      return sum
    }
    return getTransactionKind(transaction) === 'expense' ? sum + transaction.amount : sum
  }, 0)
}

export const SAVINGS_PAIR_WINDOW_MS = PAIR_WINDOW_MS

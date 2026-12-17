/**
 * Карта файла:
 * - Правила учёта операций: отклонённые, переводы копилки и изоляция баланса.
 * - Чистые функции без импортов, чтобы их можно было проверять обычным Node.
 */

export interface TransactionFlags {
  kind: 'income' | 'expense'
  status?: 'posted' | 'declined' | null
  savings_goal_id?: string | null
  exclude_from_bank_balance?: boolean | null
}

export function isDeclinedTransaction(transaction: TransactionFlags): boolean {
  return transaction.status === 'declined'
}

export function isSavingsLinkedTransaction(transaction: TransactionFlags): boolean {
  return Boolean(transaction.savings_goal_id)
}

export function isSavingsIncomeTransaction(transaction: TransactionFlags): boolean {
  return transaction.kind === 'income' && Boolean(transaction.savings_goal_id)
}

/** Входящие на копилку не должны попадать в KPI «Приходы» и доходы дайджеста. */
export function countsInIncome(transaction: TransactionFlags): boolean {
  return (
    transaction.kind === 'income' &&
    !isDeclinedTransaction(transaction) &&
    !transaction.savings_goal_id &&
    transaction.exclude_from_bank_balance !== true
  )
}

/** Расходы на переводы в копилку — внутренние переводы, не траты и не Burn Rate. */
export function countsInExpense(transaction: TransactionFlags): boolean {
  return (
    transaction.kind === 'expense' &&
    !isDeclinedTransaction(transaction) &&
    !transaction.savings_goal_id &&
    transaction.exclude_from_bank_balance !== true
  )
}

/** Влияние на доступный баланс: входящие на копилку исключены, исходящие — уменьшают. */
export function countsInAvailableBalance(transaction: TransactionFlags): boolean {
  return !isDeclinedTransaction(transaction) && transaction.exclude_from_bank_balance !== true
}

/** Кандидат на снимок available_balance банка. */
export function isBankBalanceSnapshotCandidate(transaction: TransactionFlags): boolean {
  return !isDeclinedTransaction(transaction) && transaction.exclude_from_bank_balance !== true
}

export interface BalanceTransaction extends TransactionFlags {
  id?: string | null
  amount: number
  bank?: string | null
  balance?: number | null
  occurred_at?: string | null
  created_at?: string | null
}

function compareNumbers(left: number, right: number): number {
  return left === right ? 0 : left < right ? -1 : 1
}

function balanceTimestamp(value?: string | null): number {
  if (!value) {
    return Number.NEGATIVE_INFINITY
  }
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY
}

/** Сравнение по (occurred_at, created_at, id) по возрастанию. */
function compareBalanceOrder(
  left: BalanceTransaction,
  right: BalanceTransaction,
): number {
  const occurred = compareNumbers(
    balanceTimestamp(left.occurred_at),
    balanceTimestamp(right.occurred_at),
  )
  if (occurred !== 0) {
    return occurred
  }
  const created = compareNumbers(
    balanceTimestamp(left.created_at),
    balanceTimestamp(right.created_at),
  )
  if (created !== 0) {
    return created
  }
  const leftId = left.id ?? ''
  const rightId = right.id ?? ''
  return leftId === rightId ? 0 : leftId < rightId ? -1 : 1
}

function isBalanceEligible(transaction: BalanceTransaction): boolean {
  return (
    transaction.status === 'posted' &&
    transaction.exclude_from_bank_balance !== true
  )
}

function isFiniteBalance(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function applySignedAmount(
  total: number,
  transaction: BalanceTransaction,
): number {
  return transaction.kind === 'income'
    ? total + transaction.amount
    : total - transaction.amount
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

/**
 * Единый расчёт баланса банка: последний снимок balance + более поздние
 * операции без снимка. Если снимков нет — сумма операций банка.
 */
export function computeLatestBankBalance(
  transactions: readonly BalanceTransaction[],
  bank?: string | null,
): number | null {
  const eligible = transactions.filter(
    (transaction) =>
      isBalanceEligible(transaction) &&
      (!bank || transaction.bank === bank),
  )
  if (eligible.length === 0) {
    return null
  }

  let snapshot: BalanceTransaction | null = null
  for (const transaction of eligible) {
    if (!isFiniteBalance(transaction.balance)) {
      continue
    }
    if (!snapshot || compareBalanceOrder(transaction, snapshot) > 0) {
      snapshot = transaction
    }
  }

  if (!snapshot) {
    let sum = 0
    for (const transaction of eligible) {
      sum = applySignedAmount(sum, transaction)
    }
    return roundMoney(sum)
  }

  let balance = snapshot.balance as number
  for (const transaction of eligible) {
    if (isFiniteBalance(transaction.balance)) {
      continue
    }
    if (compareBalanceOrder(transaction, snapshot) <= 0) {
      continue
    }
    balance = applySignedAmount(balance, transaction)
  }
  return roundMoney(balance)
}

/** Общий баланс: сумма расчётов по каждому банку (и операциям без банка). */
export function computeTotalBalance(
  transactions: readonly BalanceTransaction[],
): number | null {
  const groups = new Map<string | null, BalanceTransaction[]>()
  for (const transaction of transactions) {
    if (!isBalanceEligible(transaction)) {
      continue
    }
    const key = transaction.bank ?? null
    const group = groups.get(key)
    if (group) {
      group.push(transaction)
    } else {
      groups.set(key, [transaction])
    }
  }
  if (groups.size === 0) {
    return null
  }

  let total = 0
  for (const group of groups.values()) {
    const value = computeLatestBankBalance(group)
    if (value !== null) {
      total += value
    }
  }
  return roundMoney(total)
}

/** Служебная категория копилки, в которую автоматически попадают операции. */
export const SAVINGS_CATEGORY_NAME = 'Копилка'
export const SAVINGS_CATEGORY_ICON = 'piggy-bank'
export const SAVINGS_CATEGORY_COLOR = '#10b981'

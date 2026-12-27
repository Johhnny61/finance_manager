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

/** Проведённая операция: отсутствие статуса трактуется как posted для совместимости. */
export function isPostedTransaction(transaction: TransactionFlags): boolean {
  return transaction.status !== 'declined'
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
    isPostedTransaction(transaction) &&
    !transaction.savings_goal_id &&
    transaction.exclude_from_bank_balance !== true
  )
}

/** Расходы на переводы в копилку — внутренние переводы, не траты и не Burn Rate. */
export function countsInExpense(transaction: TransactionFlags): boolean {
  return (
    transaction.kind === 'expense' &&
    isPostedTransaction(transaction) &&
    !transaction.savings_goal_id &&
    transaction.exclude_from_bank_balance !== true
  )
}

/** Влияние на доступный баланс: входящие на копилку исключены, исходящие — уменьшают. */
export function countsInAvailableBalance(transaction: TransactionFlags): boolean {
  return isPostedTransaction(transaction) && transaction.exclude_from_bank_balance !== true
}

/** Кандидат на снимок available_balance банка. */
export function isBankBalanceSnapshotCandidate(transaction: TransactionFlags): boolean {
  return isPostedTransaction(transaction) && transaction.exclude_from_bank_balance !== true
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
    isPostedTransaction(transaction) &&
    transaction.exclude_from_bank_balance !== true
  )
}

function isBankIdentifier(bank?: string | null): bank is string {
  return typeof bank === 'string' && bank.trim().length > 0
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

/** Есть ли хотя бы у одного банка (bank != null) снимок balance. */
export function hasBankBalanceSnapshot(
  transactions: readonly BalanceTransaction[],
): boolean {
  return transactions.some(
    (transaction) =>
      isBalanceEligible(transaction) &&
      isBankIdentifier(transaction.bank) &&
      isFiniteBalance(transaction.balance),
  )
}

/**
 * Единый расчёт баланса банка: последний снимок balance + более поздние
 * операции без снимка. Если снимков нет — сумма операций банка.
 */
export function computeLatestBankBalance(
  transactions: readonly BalanceTransaction[],
  bank?: string | null,
): number | null {
  if (!isBankIdentifier(bank)) {
    return null
  }
  const eligible = transactions.filter(
    (transaction) =>
      isBalanceEligible(transaction) && transaction.bank === bank,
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

/**
 * Баланс «ВСЕ БАНКИ»: при наличии хотя бы одного снимка у банка — строго
 * сумма балансов всех банков (bank != null), без строк bank=null.
 * Без снимков — fallback initial_balance + income - expense.
 */
export function computeTotalBalance(
  transactions: readonly BalanceTransaction[],
  initialBalance = 0,
): number | null {
  const eligible = transactions.filter(isBalanceEligible)
  if (eligible.length === 0) {
    return initialBalance === 0 ? null : roundMoney(initialBalance)
  }

  const banks = new Set<string>()
  for (const transaction of eligible) {
    if (isBankIdentifier(transaction.bank)) {
      banks.add(transaction.bank)
    }
  }

  if (hasBankBalanceSnapshot(eligible)) {
    let total = 0
    for (const bank of banks) {
      const value = computeLatestBankBalance(eligible, bank)
      if (value !== null) {
        total += value
      }
    }
    return roundMoney(total)
  }

  let total = initialBalance
  for (const transaction of eligible) {
    total = applySignedAmount(total, transaction)
  }
  return roundMoney(total)
}

/** Служебная категория копилки, в которую автоматически попадают операции. */
export const SAVINGS_CATEGORY_NAME = 'Копилка'
export const SAVINGS_CATEGORY_ICON = 'piggy-bank'
export const SAVINGS_CATEGORY_COLOR = '#10b981'

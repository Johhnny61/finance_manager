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

/** Служебная категория копилки, в которую автоматически попадают операции. */
export const SAVINGS_CATEGORY_NAME = 'Копилка'
export const SAVINGS_CATEGORY_ICON = 'piggy-bank'
export const SAVINGS_CATEGORY_COLOR = '#10b981'

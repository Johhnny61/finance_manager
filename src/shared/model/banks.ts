import type { DbBankId } from './database'

/** Короткие подписи для фильтров и карточек банков. */
export const BANK_SHORT_LABELS: Record<DbBankId, string> = {
  mbank: 'MBANK',
  bakai: 'BakAi',
  optima: 'Optima',
  simbank: 'Simbank',
  demir: 'DemirBank',
  kicb: 'KICB',
  other: 'Другой',
}

/** Порядок банков в интерфейсе: основные банки идут первыми. */
export const BANK_DISPLAY_ORDER: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'simbank',
  'optima',
  'demir',
  'kicb',
  'other',
]

export function bankShortLabel(bank: DbBankId): string {
  return BANK_SHORT_LABELS[bank]
}

export function sortBanks(banks: readonly DbBankId[]): DbBankId[] {
  return [...banks].toSorted(
    (a, b) => BANK_DISPLAY_ORDER.indexOf(a) - BANK_DISPLAY_ORDER.indexOf(b),
  )
}

/**
 * Список банков для фильтра: только выбранные пользователем в профиле,
 * а если профиль ещё не загружен — банки из имеющихся операций.
 */
export function buildBankOptions(
  trackedBanks: readonly DbBankId[],
  transactions: readonly { bank?: DbBankId | null }[],
): DbBankId[] {
  if (trackedBanks.length > 0) {
    return sortBanks(Array.from(new Set(trackedBanks)))
  }

  const fromTransactions = transactions
    .map((transaction) => transaction.bank)
    .filter((bank): bank is DbBankId => Boolean(bank))
  return sortBanks(Array.from(new Set(fromTransactions)))
}

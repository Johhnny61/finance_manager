import type { DbBankId } from '@/shared/model/database'

export const SAVINGS_STORAGE_BANKS: readonly DbBankId[] = ['bakai', 'mbank']

export function recommendStorageBank(primaryBank: DbBankId): DbBankId {
  return primaryBank === 'bakai' ? 'mbank' : 'bakai'
}

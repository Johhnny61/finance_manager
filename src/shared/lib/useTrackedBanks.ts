import { useEffect, useState } from 'react'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { subscribeFinanceChanges } from '@/shared/api/financeEvents'
import type { DbBankId } from '@/shared/model/database'

/** Банки, выбранные пользователем в онбординге/профиле. */
export function useTrackedBanks(): DbBankId[] {
  const [trackedBanks, setTrackedBanks] = useState<DbBankId[]>([])

  useEffect(() => {
    let active = true

    const load = async () => {
      try {
        const profile = await getFinanceAdapter().getProfile()
        if (!active || !profile) {
          return
        }
        setTrackedBanks(
          profile.tracked_banks.length > 0
            ? profile.tracked_banks
            : [profile.primary_bank],
        )
      } catch {
        // Профиль недоступен — ниже сработает fallback по операциям.
      }
    }

    void load()
    const unsubscribe = subscribeFinanceChanges(() => {
      void load()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return trackedBanks
}

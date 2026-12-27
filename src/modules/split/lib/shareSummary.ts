/**
 * Карта файла:
 * - buildQuickElqrLink — собирает ELQR-ссылку с учётом сохранённых настроек пользователя
 * - shareQuickElqrCard — шарит PNG-карточку QR прямо из сплита с учётом своего логотипа
 * - shareSplitSummary — формирует текст с долями и ссылками для отправки в чат
 */

import { buildElqrLink } from '@/lib/elqr'
import { shareElqrCard } from '@/modules/qr/lib/cardImage'
import { copyToClipboard } from '@/modules/qr/lib/clipboard'
import { readStoredCustomLogo } from '@/modules/qr/lib/logo'
import { getFinanceAdapter } from '@/shared/api/financeAdapter'
import { formatKgsPlain } from '@/shared/lib/formatters'

const PHONE_STORAGE_KEY = 'myfinance.elqr.phone'
const HIDE_NAME_STORAGE_KEY = 'myfinance.elqr.hideMerchantName'

function readQrPreferences(): { phone?: string; hideName: boolean } {
  try {
    const phone = window.localStorage.getItem(PHONE_STORAGE_KEY)?.trim()
    const hideName = window.localStorage.getItem(HIDE_NAME_STORAGE_KEY) === '1'
    return { phone: phone || undefined, hideName }
  } catch {
    return { hideName: false }
  }
}

export async function buildQuickElqrLink(amount: number): Promise<string> {
  const { phone, hideName } = readQrPreferences()
  return buildElqrLink({
    amount,
    merchantPhone: phone,
    stripMerchantName: hideName,
  })
}

export async function shareQuickElqrCard(amount: number): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const [link, profile] = await Promise.all([
    buildQuickElqrLink(amount),
    getFinanceAdapter().getProfile().catch(() => null),
  ])
  const customLogo = profile?.qr_logo_data_url ?? readStoredCustomLogo(profile?.id)
  return shareElqrCard({ link, customLogo })
}

export interface SplitSummaryEntry {
  name: string
  amount: number
  paid?: boolean
}

export async function shareSplitSummary(options: {
  restaurant: string
  total: number
  entries: SplitSummaryEntry[]
}): Promise<'shared' | 'copied' | 'failed'> {
  const valid = options.entries.filter((entry) => entry.amount > 0)
  const links = await Promise.all(
    valid.map((entry) => buildQuickElqrLink(entry.amount).catch(() => '')),
  )

  const lines = [
    `Чек: ${options.restaurant || 'обед'}`,
    `Итого: ${formatKgsPlain(options.total)}`,
    '',
    ...valid.map((entry, index) => {
      const status = entry.paid ? ' ✅ оплачено' : ''
      const link = links[index] ? `\n${links[index]}` : ''
      return `— ${entry.name}: ${formatKgsPlain(entry.amount)}${status}${link}`
    }),
  ]
  const text = lines.join('\n')

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: `Сплит: ${options.restaurant || 'чек'}`, text })
      return 'shared'
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        (error as { name?: unknown }).name === 'AbortError'
      ) {
        return 'copied'
      }
    }
  }

  const copied = await copyToClipboard(text)
  return copied ? 'copied' : 'failed'
}

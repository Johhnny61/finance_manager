import { CategoryIcon } from '@/modules/categories'
import type { Category } from '@/modules/categories'
import { Amount } from '@/shared/ui/Amount'
import type { Transaction } from '../model/types'

interface TransactionRowProps {
  transaction: Transaction
  category: Category | undefined
  onClick: () => void
  onSelectCategory?: () => void
}

const UNSORTED_NAMES = new Set(['не разобрано', 'без категории'])

function extractCardMask(rawText: string): string | null {
  const full = rawText.match(/(?<!\d)\d{4}\s*[*•xX]{2,6}\s*\d{4}(?!\d)/u)
  if (full?.[0]) {
    return full[0].replace(/\s+/g, '')
  }
  const match = rawText.match(/(?:\*|•{2,}|x{2,}|X{2,}|№)\s*(\d{3,4})(?!\d)/u)
  if (!match?.[1]) {
    return null
  }
  return `*${match[1].slice(-4)}`
}

/**
 * Нейтральная подпись вместо merchant_name для служебных банковских push-ов:
 * «Пополнение» для дохода, «Оплата» для расхода, плюс маска карты из raw_text.
 */
function neutralFallbackLabel(transaction: Transaction): string | null {
  const raw = transaction.raw_text?.trim() ?? ''
  // Нейтральная банковская подпись уместна только у банковских уведомлений:
  // если нет ни raw_text, ни банка — не подменяем пустую ручную операцию.
  if (!raw && !transaction.bank) {
    return null
  }
  const normalized = raw.toLowerCase().replace(/ё/g, 'е')
  const mask = transaction.card_mask?.trim() || extractCardMask(raw)

  const looksServiceTopUp =
    /успешн[а-я]*\s+пополнени/iu.test(normalized) ||
    /пополнени[^.!?\n]{0,60}(?:qr|телефон|номер|megacom|beeline|билайн|мобильн|интернет|коммунал|\+996)/iu.test(
      normalized,
    ) ||
    /(?:телефон|номер|megacom|beeline|билайн|мобильн|интернет|коммунал|\+996)[^.!?\n]{0,60}пополнени/iu.test(
      normalized,
    )
  const looksTopUp =
    !looksServiceTopUp &&
    (/(?<![\p{L}\p{N}])(?:top[-\s]?up|topup|cash[-\s]?in|cashin)(?![\p{L}\p{N}])/iu.test(
      normalized,
    ) ||
      /пополнени|зачислени|поступлени|получен|возврат|к[эе]шб[эе]к|вам\s+перевели/iu.test(
        normalized,
      ) ||
      /перевод[^.!?\n]{0,80}(?<![\p{L}\p{N}])от(?![\p{L}\p{N}])/iu.test(normalized))
  const looksPayment =
    looksServiceTopUp ||
    /(?<![\p{L}\p{N}])(?:purchase|payment|paid|spend|withdrawal|cash[-\s]?out|debit|outgoing|transfer\s+to|pos|atm)(?![\p{L}\p{N}])/iu.test(
      normalized,
    ) ||
    /оплат|покупк|списан|платеж|платёж|сняти|перевод/iu.test(normalized)

  let label: string
  if (looksTopUp && !looksServiceTopUp) {
    label = 'Пополнение'
  } else if (looksPayment) {
    label = 'Оплата'
  } else if (transaction.kind === 'income') {
    label = 'Пополнение'
  } else {
    label = 'Оплата'
  }

  return mask ? `${label} · ${mask}` : label
}

function hasCategory(transaction: Transaction, category: Category | undefined): boolean {
  if (category) {
    return true
  }
  const name = transaction.category_name?.trim()
  return Boolean(name && !UNSORTED_NAMES.has(name.toLowerCase()))
}

export function TransactionRow({
  transaction,
  category,
  onClick,
  onSelectCategory,
}: TransactionRowProps) {
  if (transaction.status === 'declined') {
    return (
      <div className="px-1 py-3">
        <div className="flex w-full items-center gap-3 opacity-60 saturate-50">
          <CategoryIcon name="circle-ellipsis" color="#a1a1aa" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-medium text-zinc-400">
              Отклонённая операция
            </span>
            <span className="block truncate text-[13px] text-zinc-600">
              {timeLabel(transaction.occurred_at)}
            </span>
          </span>
          <Amount value={transaction.amount} kind={transaction.kind} signed size="sm" />
        </div>
        <div className="mt-1.5 pl-[52px]">
          <span className="inline-flex rounded-full bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300/80">
            Отклонено
          </span>
        </div>
      </div>
    )
  }

  const categorized = hasCategory(transaction, category)
  const categoryName = category?.name ?? transaction.category_name?.trim()
  const comment = transaction.comment?.trim() ?? ''
  const rawText = transaction.raw_text?.trim() ?? ''
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim()
  const visibleComment =
    comment && (!rawText || normalize(comment) !== normalize(rawText))
      ? comment
      : ''
  const merchant = transaction.merchant_name?.trim() ?? ''
  const fallbackLabel = merchant ? null : neutralFallbackLabel(transaction)
  const title =
    categorized && categoryName
      ? categoryName
      : merchant || visibleComment || fallbackLabel || 'Операция'
  const subtitle = categorized
    ? visibleComment || timeLabel(transaction.occurred_at)
    : merchant && visibleComment
      ? visibleComment
      : timeLabel(transaction.occurred_at)

  return (
    <div className="px-1 py-3">
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 text-left transition-transform duration-150 active:scale-[0.97]"
      >
        <CategoryIcon
          name={category?.icon ?? 'circle-ellipsis'}
          color={category?.color ?? '#71717a'}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium">{title}</span>
          <span className="block truncate text-[13px] text-zinc-500">{subtitle}</span>
        </span>
        <Amount value={transaction.amount} kind={transaction.kind} signed size="sm" />
      </button>
      {!categorized ? (
        <div className="mt-1.5 pl-[52px]">
          {onSelectCategory ? (
            <button
              type="button"
              onClick={onSelectCategory}
              className="rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition-transform duration-150 active:scale-[0.97]"
            >
              Без категории
            </button>
          ) : (
            <span className="inline-flex rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
              Без категории
            </span>
          )}
        </div>
      ) : null}
    </div>
  )
}

function timeLabel(occurredAt: string): string {
  return new Date(occurredAt).toLocaleTimeString('ru-KG', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Карта файла:
 * - QuickInputPanel — вкладка «Быстро текстом / голосом»
 * - Web Speech API, Gemini-разбор и редактируемые карточки операций
 */

import { Loader2, Mic, MicOff, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Category } from '@/modules/categories'
import { toDatetimeLocalValue } from '@/shared/lib/formatters'
import { cn } from '@/shared/lib/cn'
import { Button } from '@/shared/ui/Button'
import type { ParsedTransaction } from '../model/parsedTransaction'
import type { TransactionKind } from '../model/types'
import { parseTransactions, parseTransactionsLocally } from '../api/parseTransactions'
import { saveCategoryRule } from '../api/categoryRules'
import { transactionService } from '../api/transactionService'

interface QuickInputPanelProps {
  categories: Category[]
  onDone: () => void
  /** Сразу запустить диктовку (или поставить фокус в поле ввода). */
  autoStart?: boolean
  /** Вызывается один раз, когда автостарт был использован. */
  onAutoStart?: () => void
}

interface EditableOperation {
  key: string
  type: TransactionKind
  amount: string
  categoryId: string
  comment: string
  occurredAt: string
}

function toEditable(operation: ParsedTransaction): EditableOperation {
  return {
    key: crypto.randomUUID(),
    type: operation.type,
    amount: String(operation.amount),
    categoryId: operation.category_id,
    comment: operation.comment,
    occurredAt: toDatetimeLocalValue(operation.occurred_at),
  }
}

function parseAmount(raw: string): number {
  const parsed = Number(raw.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

function toIsoOrNow(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

export function QuickInputPanel({
  categories,
  onDone,
  autoStart = false,
  onAutoStart,
}: QuickInputPanelProps) {
  const [text, setText] = useState('')
  const [operations, setOperations] = useState<EditableOperation[]>([])
  const [recognizing, setRecognizing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const baseTextRef = useRef('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const speechSupported = useMemo(
    () => Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition),
    [],
  )

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort()
    }
  }, [])

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop()
      return
    }

    const SpeechRecognitionCtor =
      window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!SpeechRecognitionCtor) {
      setError('Голосовой ввод не поддерживается этим браузером')
      return
    }

    const recognition = new SpeechRecognitionCtor()
    recognition.lang = 'ru-RU'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1
    baseTextRef.current = text

    recognition.onstart = () => {
      setListening(true)
      setError(null)
    }

    recognition.onresult = (event) => {
      let transcript = ''
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index]
        const alternative = result?.[0]
        if (alternative?.transcript) {
          transcript += ` ${alternative.transcript}`
        }
      }
      setText(`${baseTextRef.current} ${transcript}`.trim())
    }

    recognition.onerror = (event) => {
      const messages: Record<string, string> = {
        'not-allowed': 'Разрешите доступ к микрофону в настройках браузера',
        'service-not-allowed': 'Голосовой ввод недоступен в этом браузере',
        'no-speech': 'Речь не распознана — попробуйте ещё раз',
        network: 'Нет связи с сервисом распознавания речи',
      }
      setError(messages[event.error] ?? 'Не удалось распознать речь')
      setListening(false)
    }

    recognition.onend = () => {
      setListening(false)
      recognitionRef.current = null
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch {
      setError('Не удалось запустить микрофон')
      setListening(false)
    }
  }

  // Автостарт из Speed Dial: сразу диктуем или ставим фокус в поле ввода.
  // Действие обновляем после каждого рендера, а таймер запускаем один раз.
  const autoStartActionRef = useRef<() => void>(() => {})

  useEffect(() => {
    autoStartActionRef.current = () => {
      if (speechSupported) {
        toggleListening()
      } else {
        textareaRef.current?.focus()
      }
      onAutoStart?.()
    }
  })

  useEffect(() => {
    if (!autoStart) {
      return
    }

    const timer = window.setTimeout(() => {
      autoStartActionRef.current()
    }, 320)

    return () => {
      window.clearTimeout(timer)
    }
  }, [autoStart])

  const recognize = async () => {
    if (!text.trim()) {
      setError('Введите фразу с тратами или продиктуйте её')
      return
    }

    recognitionRef.current?.stop()
    setRecognizing(true)
    setError(null)
    setNotice(null)

    try {
      const parsed = await parseTransactions(text, categories)
      if (parsed.length > 0) {
        setOperations(parsed.map(toEditable))
        return
      }

      // Gemini не нашёл операций — пробуем локальный разбор, он не зависит от сети.
      const fallback = parseTransactionsLocally(text, categories)
      if (fallback.length === 0) {
        setOperations([])
        setError('Не удалось найти операции. Укажите сумму и описание, например: «Обед 450».')
        return
      }
      setOperations(fallback.map(toEditable))
      setNotice('Gemini не нашёл операции — разобрали локально. Проверьте карточки.')
    } catch {
      // Edge Function/Gemini недоступны — пробуем простой локальный разбор.
      const fallback = parseTransactionsLocally(text, categories)
      if (fallback.length === 0) {
        setOperations([])
        setError('Не удалось распознать операции. Попробуйте сформулировать короче.')
        return
      }
      setOperations(fallback.map(toEditable))
      setNotice('Gemini недоступен — разобрали локально. Проверьте карточки перед добавлением.')
    } finally {
      setRecognizing(false)
    }
  }

  const updateOperation = (key: string, patch: Partial<EditableOperation>) => {
    setOperations((current) =>
      current.map((operation) =>
        operation.key === key ? { ...operation, ...patch } : operation,
      ),
    )
  }

  const changeOperationType = (operation: EditableOperation, type: TransactionKind) => {
    const available = categories.filter(
      (category) => category.kind === type || category.kind === 'both',
    )
    const currentAllowed = available.some((category) => category.id === operation.categoryId)
    updateOperation(operation.key, {
      type,
      categoryId: currentAllowed ? operation.categoryId : (available[0]?.id ?? ''),
    })
  }

  const removeOperation = (key: string) => {
    setOperations((current) => current.filter((operation) => operation.key !== key))
  }

  const saveAll = async () => {
    const valid = operations
      .map((operation) => ({ ...operation, parsedAmount: parseAmount(operation.amount) }))
      .filter(
        (operation) =>
          Number.isFinite(operation.parsedAmount) &&
          operation.parsedAmount > 0 &&
          Boolean(operation.categoryId),
      )

    if (valid.length === 0) {
      setError('У всех операций должны быть сумма и категория')
      return
    }

    setSaving(true)
    setError(null)

    const savedKeys = new Set<string>()

    try {
      for (const operation of valid) {
        const category = categories.find((item) => item.id === operation.categoryId)
        await transactionService.create({
          amount: operation.parsedAmount,
          kind: operation.type,
          category_id: operation.categoryId,
          category_name: category?.name ?? 'Прочее',
          comment: operation.comment,
          occurred_at: toIsoOrNow(operation.occurredAt),
          is_reviewed: true,
        })
        savedKeys.add(operation.key)
        await saveCategoryRule({
          kind: operation.type,
          comment: operation.comment,
          categoryId: operation.categoryId,
        }).catch(() => undefined)
      }
      onDone()
    } catch {
      if (savedKeys.size > 0) {
        // Убираем уже сохранённые карточки, чтобы повторное нажатие не создало дубли.
        setOperations((current) =>
          current.filter((operation) => !savedKeys.has(operation.key)),
        )
        setError(
          `Добавлено ${savedKeys.size} из ${valid.length}. Остальные не сохранились — попробуйте ещё раз.`,
        )
      } else {
        setError('Не удалось добавить операции. Проверьте подключение и попробуйте ещё раз.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-4">
      <div className="rounded-3xl bg-black/25 p-3">
        <div className="flex items-start gap-2">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            placeholder="Например: Обед 450, такси 220, зарплата 50000"
            className="min-h-20 flex-1 resize-none rounded-2xl bg-zinc-800 px-4 py-3 text-[16px] leading-snug text-white outline-none placeholder:text-zinc-600"
          />
          <button
            type="button"
            aria-label={listening ? 'Остановить запись' : 'Голосовой ввод'}
            aria-pressed={listening}
            onClick={toggleListening}
            disabled={!speechSupported}
            title={speechSupported ? 'Голосовой ввод' : 'Браузер не поддерживает голосовой ввод'}
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition-transform duration-150 active:scale-[0.97] disabled:opacity-40',
              listening ? 'bg-red-500 text-white' : 'bg-zinc-800 text-zinc-300',
            )}
          >
            {listening ? <MicOff size={20} /> : <Mic size={20} />}
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between gap-3 px-1">
          <p className="text-[12px] text-zinc-500">
            {listening ? 'Слушаю… Говорите траты подряд' : 'Можно перечислить несколько трат'}
          </p>
          <button
            type="button"
            onClick={() => void recognize()}
            disabled={recognizing || text.trim().length === 0}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-semibold text-black transition-transform duration-150 active:scale-[0.97] disabled:opacity-40"
          >
            {recognizing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            {recognizing ? 'Распознаём…' : 'Распознать'}
          </button>
        </div>
      </div>

      {notice ? (
        <p className="mt-3 rounded-2xl bg-amber-400/10 px-3 py-2 text-[12px] text-amber-300">
          {notice}
        </p>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-2xl bg-red-500/10 px-3 py-2 text-[12px] text-red-300">{error}</p>
      ) : null}

      {operations.length > 0 ? (
        <div className="mt-4">
          <div className="mb-2 flex items-baseline justify-between px-1">
            <h3 className="text-[15px] font-semibold">Распознано: {operations.length}</h3>
            <span className="text-[12px] text-zinc-500">Проверьте и поправьте</span>
          </div>
          <div className="space-y-2">
            {operations.map((operation) => {
              const available = categories.filter(
                (category) =>
                  category.kind === operation.type || category.kind === 'both',
              )
              return (
                <div key={operation.key} className="rounded-2xl bg-zinc-900 p-3">
                  <div className="flex items-center gap-2">
                    <div className="flex shrink-0 rounded-xl bg-black/30 p-0.5">
                      {(['expense', 'income'] as const).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => changeOperationType(operation, type)}
                          className={cn(
                            'h-8 rounded-lg px-2.5 text-[12px] font-semibold transition-colors',
                            operation.type === type
                              ? 'bg-zinc-700 text-white'
                              : 'text-zinc-400',
                          )}
                        >
                          {type === 'expense' ? 'Расход' : 'Приход'}
                        </button>
                      ))}
                    </div>
                    <input
                      inputMode="decimal"
                      value={operation.amount}
                      onChange={(event) =>
                        updateOperation(operation.key, { amount: event.target.value })
                      }
                      aria-label="Сумма"
                      className="h-9 min-w-0 flex-1 rounded-xl bg-zinc-800 px-3 text-right text-[16px] font-semibold tabular-nums text-white outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Убрать операцию"
                      onClick={() => removeOperation(operation.key)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-zinc-400 transition-transform duration-150 active:scale-[0.97]"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <div className="mt-2 flex gap-2">
                    <select
                      value={operation.categoryId}
                      onChange={(event) =>
                        updateOperation(operation.key, { categoryId: event.target.value })
                      }
                      aria-label="Категория"
                      className="h-9 min-w-0 flex-1 rounded-xl bg-zinc-800 px-2 text-[13px] text-zinc-200 outline-none [&>option]:bg-zinc-900"
                    >
                      {available.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="datetime-local"
                      value={operation.occurredAt}
                      onChange={(event) =>
                        updateOperation(operation.key, { occurredAt: event.target.value })
                      }
                      aria-label="Дата операции"
                      className="box-border h-9 min-w-0 max-w-full flex-1 appearance-none rounded-xl bg-zinc-800 px-2 text-[12px] text-zinc-200 outline-none"
                    />
                  </div>

                  <input
                    value={operation.comment}
                    onChange={(event) =>
                      updateOperation(operation.key, { comment: event.target.value })
                    }
                    placeholder="Комментарий"
                    className="mt-2 h-9 w-full rounded-xl bg-zinc-800 px-3 text-[14px] text-white outline-none placeholder:text-zinc-600"
                  />
                </div>
              )
            })}
          </div>

          <Button className="mt-3" onClick={() => void saveAll()} disabled={saving}>
            {saving ? 'Добавляем…' : `Добавить все (${operations.length})`}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

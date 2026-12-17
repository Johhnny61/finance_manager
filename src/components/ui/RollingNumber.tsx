/**
 * Карта файла:
 * - RollingNumber — число с плавной вертикальной прокруткой цифр (Rolling Number / Odometer)
 *   без сторонних библиотек: CSS-трансформации лент 0–9, стабильные ключи разрядов справа налево,
 *   плавное появление/сворачивание новых разрядов и доступная текстовая копия для скринридеров.
 */

import {
  useEffect,
  useState,
  type AnimationEvent,
  type CSSProperties,
} from 'react'
import { cn } from '@/shared/lib/cn'

export interface RollingNumberProps {
  /** Числовое значение. */
  value: number
  /** Знаков после запятой (по умолчанию 0). */
  decimals?: number
  /** Не показывать дробные нули (например, «12,00» → «12»). */
  trimZeroDecimals?: boolean
  /** Статичный префикс, например «$». */
  prefix?: string
  /** Статичный суффикс, например « сом». */
  suffix?: string
  /** Показывать «+» для положительных значений; «−» для отрицательных остаётся всегда. */
  showSign?: boolean
  /** Длительность прокрутки одного разряда, мс. */
  durationMs?: number
  /** Микрозадержка между соседними разрядами справа налево, мс. */
  staggerMs?: number
  /** Проигрывать прокрутку от нуля при первом монтировании. */
  animateOnMount?: boolean
  className?: string
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const
const NBSP = '\u00A0'
const DECIMAL_SEPARATOR = ','

interface ParsedNumber {
  intDigits: string
  fracDigits: string
  negative: boolean
  positive: boolean
}

function clampDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) {
    return 0
  }
  return Math.max(0, Math.min(20, Math.trunc(decimals)))
}

function parseNumber(
  value: number,
  decimals: number,
  trimZeroDecimals: boolean,
): ParsedNumber {
  const safe = Number.isFinite(value) ? value : 0
  const abs = Math.abs(safe)
  const dp = clampDecimals(decimals)
  const [rawInt = '0', rawFrac = ''] = abs.toFixed(dp).split('.')
  const fracDigits = trimZeroDecimals ? rawFrac.replace(/0+$/, '') : rawFrac
  const intDigits = rawInt.replace(/^0+(?=\d)/, '') || '0'
  const isZero = /^0+$/.test(intDigits) && !/[1-9]/.test(fracDigits)

  return {
    intDigits,
    fracDigits,
    negative: safe < 0 && !isZero,
    positive: safe > 0 && !isZero,
  }
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
}

function buildAccessibleText(
  parsed: ParsedNumber,
  sign: string,
  prefix: string,
  suffix: string,
): string {
  const grouped = groupThousands(parsed.intDigits)
  const fraction = parsed.fracDigits ? `${DECIMAL_SEPARATOR}${parsed.fracDigits}` : ''
  return `${sign}${prefix}${grouped}${fraction}${suffix}`
}

type Token =
  | {
      kind: 'digit'
      key: string
      order: number
      digit: number
      delayMs: number
    }
  | {
      kind: 'sep'
      key: string
      order: number
      char: string
    }

type TokenPhase = 'stable' | 'entering' | 'exiting'
type TrackedToken = Token & { phase: TokenPhase }

function buildTokens(
  intDigits: string,
  fracDigits: string,
  staggerMs: number,
): Token[] {
  const tokens: Token[] = []

  // Целая часть: ключи считаем справа налево, чтобы при росте/уменьшении числа
  // существующие разряды сохраняли идентичность и только прокручивались.
  for (let pos = 0; pos < intDigits.length; pos += 1) {
    const indexFromRight = intDigits.length - 1 - pos
    tokens.push({
      kind: 'digit',
      key: `int-${indexFromRight}`,
      order: -indexFromRight * 2,
      digit: Number(intDigits[pos]),
      delayMs: 0,
    })
    if (indexFromRight > 0 && indexFromRight % 3 === 0) {
      tokens.push({
        kind: 'sep',
        key: `sep-int-${indexFromRight}`,
        order: -indexFromRight * 2 + 1,
        char: NBSP,
      })
    }
  }

  if (fracDigits.length > 0) {
    tokens.push({
      kind: 'sep',
      key: 'sep-dec',
      order: 1,
      char: DECIMAL_SEPARATOR,
    })
    for (let index = 0; index < fracDigits.length; index += 1) {
      tokens.push({
        kind: 'digit',
        key: `dec-${index}`,
        order: 2 + index,
        digit: Number(fracDigits[index]),
        delayMs: 0,
      })
    }
  }

  const digitCount = tokens.reduce(
    (count, token) => count + (token.kind === 'digit' ? 1 : 0),
    0,
  )
  const stagger = Number.isFinite(staggerMs) ? Math.max(0, staggerMs) : 0
  let digitOrdinal = 0

  // Волна идёт справа налево: самый младший разряд стартует первым.
  return tokens.map((token) => {
    if (token.kind !== 'digit') {
      return token
    }
    const delayMs = Math.round((digitCount - 1 - digitOrdinal) * stagger)
    digitOrdinal += 1
    return { ...token, delayMs }
  })
}

function tokenSignature(tokens: readonly Token[]): string {
  return tokens
    .map((token) =>
      token.kind === 'digit'
        ? `${token.key}:${token.digit}:${token.delayMs}`
        : `${token.key}:${token.char}`,
    )
    .join('|')
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function mergeTrackedTokens(prev: readonly TrackedToken[], next: readonly Token[]): TrackedToken[] {
  const reduceMotion = prefersReducedMotion()
  const nextKeys = new Set(next.map((token) => token.key))
  const prevByKey = new Map(prev.map((token) => [token.key, token]))

  const merged: TrackedToken[] = next.map((token) => {
    if (reduceMotion) {
      return { ...token, phase: 'stable' }
    }
    const old = prevByKey.get(token.key)
    const phase: TokenPhase = !old
      ? 'entering'
      : old.phase === 'exiting'
        ? 'stable'
        : old.phase
    return { ...token, phase }
  })

  if (!reduceMotion) {
    // Удалённые разряды оставляем в DOM до конца анимации сворачивания ширины.
    for (const old of prev) {
      if (nextKeys.has(old.key)) {
        continue
      }
      merged.push(
        old.phase === 'exiting' ? old : { ...old, phase: 'exiting' },
      )
    }
  }

  return merged.toSorted((a, b) => a.order - b.order)
}

function tokenStyle(token: Token, durationMs: number): CSSProperties {
  return {
    '--odometer-duration': `${Math.max(0, durationMs)}ms`,
    '--odometer-delay': `${token.kind === 'digit' ? token.delayMs : 0}ms`,
  } as CSSProperties
}

export function RollingNumber({
  value,
  decimals = 0,
  trimZeroDecimals = false,
  prefix = '',
  suffix = '',
  showSign = false,
  durationMs = 550,
  staggerMs = 25,
  animateOnMount = false,
  className,
}: RollingNumberProps) {
  const parsed = parseNumber(value, decimals, trimZeroDecimals)
  const sign = parsed.negative ? '−' : parsed.positive && showSign ? '+' : ''
  const accessibleText = buildAccessibleText(parsed, sign, prefix, suffix)
  const tokens = buildTokens(parsed.intDigits, parsed.fracDigits, staggerMs)
  const signature = tokenSignature(tokens)

  const [tracked, setTracked] = useState<TrackedToken[]>(() =>
    tokens.map((token) => ({ ...token, phase: 'stable' })),
  )
  const [prevSignature, setPrevSignature] = useState(signature)

  if (signature !== prevSignature) {
    setPrevSignature(signature)
    setTracked((prev) => mergeTrackedTokens(prev, tokens))
  }

  const [ready, setReady] = useState(
    () => !animateOnMount || prefersReducedMotion(),
  )

  useEffect(() => {
    if (!animateOnMount || prefersReducedMotion()) {
      return
    }
    const frame = window.requestAnimationFrame(() => {
      setReady(true)
    })
    return () => {
      window.cancelAnimationFrame(frame)
    }
  }, [animateOnMount])

  const handleTokenAnimationEnd = (
    key: string,
    event: AnimationEvent<HTMLSpanElement>,
  ) => {
    if (event.target !== event.currentTarget) {
      return
    }
    setTracked((prev) => {
      const current = prev.find((token) => token.key === key)
      if (!current) {
        return prev
      }
      if (current.phase === 'entering') {
        return prev.map((token) =>
          token.key === key ? { ...token, phase: 'stable' } : token,
        )
      }
      if (current.phase === 'exiting') {
        return prev.filter(
          (token) => !(token.key === key && token.phase === 'exiting'),
        )
      }
      return prev
    })
  }

  const hasSignSlot = showSign || parsed.negative
  const showPlus = parsed.positive && showSign
  const showMinus = parsed.negative

  return (
    <span
      className={cn('rolling-number transition-colors duration-300', className)}
    >
      <span className="sr-only">{accessibleText}</span>
      <span className="rolling-number__visual" aria-hidden="true">
        {hasSignSlot ? (
          <span className="rolling-number__sign">
            <span
              className={cn(
                'rolling-number__sign-glyph',
                showPlus ? 'opacity-100' : 'opacity-0',
              )}
            >
              +
            </span>
            <span
              className={cn(
                'rolling-number__sign-glyph',
                showMinus ? 'opacity-100' : 'opacity-0',
              )}
            >
              −
            </span>
          </span>
        ) : null}

        {prefix ? <span className="rolling-number__affix">{prefix}</span> : null}

        {tracked.map((token) => (
          <span
            key={token.key}
            className={cn(
              'rolling-token',
              token.phase === 'entering' && 'rolling-token--entering',
              token.phase === 'exiting' && 'rolling-token--exiting',
            )}
            onAnimationEnd={(event) =>
              handleTokenAnimationEnd(token.key, event)
            }
          >
            <span className="rolling-token__inner">
              {token.kind === 'digit' ? (
                <span className="rolling-number__mask">
                  <span
                    className="rolling-number__reel"
                    style={{
                      ...tokenStyle(token, durationMs),
                      transform: `translate3d(0, ${-(ready ? token.digit : 0) * 10}%, 0)`,
                    }}
                  >
                    {DIGITS.map((digit) => (
                      <span key={digit} className="rolling-number__cell">
                        {digit}
                      </span>
                    ))}
                  </span>
                </span>
              ) : (
                <span className="rolling-number__static">{token.char}</span>
              )}
            </span>
          </span>
        ))}

        {suffix ? <span className="rolling-number__affix">{suffix}</span> : null}
      </span>
    </span>
  )
}

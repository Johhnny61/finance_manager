/**
 * Карта файла:
 * - RollingNumber — число с плавной вертикальной прокруткой цифр (Rolling Number / Odometer)
 *   без сторонних библиотек: CSS-трансформации лент 0–9, стабильные ключи разрядов справа налево,
 *   плавное появление/сворачивание новых разрядов и доступная текстовая копия для скринридеров.
 */

import {
  useCallback,
  useEffect,
  useRef,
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
/** Должно совпадать с --odo-h в src/index.css. */
const CELL_HEIGHT_EM = 1.2
const TOKEN_PHASE_FALLBACK_MS = 500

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

function mergeTrackedTokens(prev: readonly TrackedToken[], next: readonly Token[]): TrackedToken[] {
  const nextKeys = new Set(next.map((token) => token.key))
  const prevByKey = new Map(prev.map((token) => [token.key, token]))

  const merged: TrackedToken[] = next.map((token) => {
    const old = prevByKey.get(token.key)
    const phase: TokenPhase = !old
      ? 'entering'
      : old.phase === 'exiting'
        ? 'stable'
        : old.phase
    return { ...token, phase }
  })

  // Удалённые разряды оставляем в DOM до конца анимации сворачивания ширины.
  for (const old of prev) {
    if (nextKeys.has(old.key)) {
      continue
    }
    merged.push(
      old.phase === 'exiting' ? old : { ...old, phase: 'exiting' },
    )
  }

  return merged.toSorted((a, b) => a.order - b.order)
}

function tokenStyle(
  token: Token,
  durationMs: number,
  ready: boolean,
): CSSProperties {
  const delayMs = token.kind === 'digit' ? token.delayMs : 0
  const digit = token.kind === 'digit' && ready ? token.digit : 0
  const duration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 550
  // Явный сдвиг в em вместо calc()/var() внутри transform: Safari на iOS
  // ненадёжно анимирует transform, зависящий от CSS-переменных.
  const offsetEm = Math.round(digit * CELL_HEIGHT_EM * 10) / 10
  return {
    transform: `translate3d(0, ${offsetEm === 0 ? '0em' : `-${offsetEm}em`}, 0)`,
    transition: `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
  }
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

  const visualRef = useRef<HTMLSpanElement>(null)
  const [tracked, setTracked] = useState<TrackedToken[]>(() =>
    tokens.map((token) => ({ ...token, phase: 'stable' })),
  )
  const [prevSignature, setPrevSignature] = useState(signature)

  if (signature !== prevSignature) {
    setPrevSignature(signature)
    setTracked((prev) => mergeTrackedTokens(prev, tokens))
  }

  const [ready, setReady] = useState(() => !animateOnMount)

  useEffect(() => {
    if (!animateOnMount) {
      return
    }
    let innerFrame = 0
    const frame = window.requestAnimationFrame(() => {
      // Второй кадр гарантирует, что стартовое положение уже отрисовано
      // (важно для iOS Safari при анимации появления).
      innerFrame = window.requestAnimationFrame(() => {
        setReady(true)
      })
    })
    return () => {
      window.cancelAnimationFrame(frame)
      window.cancelAnimationFrame(innerFrame)
    }
  }, [animateOnMount])

  const settleToken = useCallback((key: string) => {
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
  }, [])

  const handleTokenAnimationEnd = (
    key: string,
    event: AnimationEvent<HTMLSpanElement>,
  ) => {
    if (event.target !== event.currentTarget) {
      return
    }
    settleToken(key)
  }

  useEffect(() => {
    const container = visualRef.current
    if (!container) {
      return
    }
    const handleAnimationCancel = (event: Event) => {
      const target = event.target
      if (!(target instanceof HTMLElement)) {
        return
      }
      const key = target.dataset.tokenKey
      if (key) {
        settleToken(key)
      }
    }
    container.addEventListener('animationcancel', handleAnimationCancel)
    return () => {
      container.removeEventListener('animationcancel', handleAnimationCancel)
    }
  }, [settleToken])

  const hasTransientTokens = tracked.some((token) => token.phase !== 'stable')

  useEffect(() => {
    if (!hasTransientTokens) {
      return
    }
    const timer = window.setTimeout(() => {
      setTracked((prev) => {
        const next: TrackedToken[] = []
        for (const token of prev) {
          if (token.phase === 'entering') {
            next.push({ ...token, phase: 'stable' })
          } else if (token.phase !== 'exiting') {
            next.push(token)
          }
        }
        return next
      })
    }, TOKEN_PHASE_FALLBACK_MS)
    return () => window.clearTimeout(timer)
  }, [hasTransientTokens, tracked])

  const hasSignSlot = showSign || parsed.negative
  const showPlus = parsed.positive && showSign
  const showMinus = parsed.negative

  return (
    <span
      className={cn('odo-number transition-colors duration-300', className)}
    >
      <span className="sr-only">{accessibleText}</span>
      <span ref={visualRef} className="odo-visual" aria-hidden="true">
        {hasSignSlot ? (
          <span className="odo-sign">
            <span
              className={cn(
                'odo-sign-glyph',
                showPlus ? 'opacity-100' : 'opacity-0',
              )}
            >
              +
            </span>
            <span
              className={cn(
                'odo-sign-glyph',
                showMinus ? 'opacity-100' : 'opacity-0',
              )}
            >
              −
            </span>
          </span>
        ) : null}

        {prefix ? <span className="odo-affix">{prefix}</span> : null}

        {tracked.map((token) => (
          <span
            key={token.key}
            data-token-key={token.key}
            className={cn(
              'odo-token',
              token.phase === 'entering' && 'odo-token--entering',
              token.phase === 'exiting' && 'odo-token--exiting',
            )}
            onAnimationEnd={(event) =>
              handleTokenAnimationEnd(token.key, event)
            }
          >
            <span className="odo-token__inner">
              {token.kind === 'digit' ? (
                <span className="odo-window">
                  <span
                    className="odo-track"
                    style={tokenStyle(token, durationMs, ready)}
                  >
                    {DIGITS.map((digit) => (
                      <span key={digit} className="odo-cell">
                        {digit}
                      </span>
                    ))}
                  </span>
                </span>
              ) : (
                <span className="odo-static">{token.char}</span>
              )}
            </span>
          </span>
        ))}

        {suffix ? <span className="odo-affix">{suffix}</span> : null}
      </span>
    </span>
  )
}

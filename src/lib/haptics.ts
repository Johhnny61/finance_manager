/**
 * Карта файла:
 * - triggerHaptic — тактильный отклик для iOS Safari PWA (WebKit switch hack)
 *   и Android/остальных браузеров (navigator.vibrate)
 */

export type HapticStyle = 'light' | 'medium' | 'selection' | 'success'

const ANDROID_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 10,
  medium: 20,
  selection: 6,
  success: [12, 32, 12],
}

const SWITCH_CLEANUP_MS = 1000

let cachedIsIOS: boolean | null = null
let pendingSwitchInput: HTMLInputElement | null = null
let pendingSwitchTimer: number | null = null

function isIOSDevice(): boolean {
  if (cachedIsIOS !== null) {
    return cachedIsIOS
  }
  if (typeof navigator === 'undefined') {
    return false
  }
  const ua = navigator.userAgent ?? ''
  const isIPhoneOrIPadOrIPod = /iPhone|iPad|iPod/i.test(ua)
  // iPadOS 13+ в десктопном режиме представляется как Macintosh с touch-экраном.
  const isIPadOSDesktop =
    /Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1
  cachedIsIOS = isIPhoneOrIPadOrIPod || isIPadOSDesktop
  return cachedIsIOS
}

/** Убирает предыдущий switch-инпут, чтобы быстрые тапы не копили DOM-узлы. */
function clearPendingSwitchInput(): void {
  if (pendingSwitchTimer !== null) {
    window.clearTimeout(pendingSwitchTimer)
    pendingSwitchTimer = null
  }
  if (pendingSwitchInput !== null) {
    pendingSwitchInput.remove()
    pendingSwitchInput = null
  }
}

function triggerWebKitSwitchHaptic(): void {
  if (typeof document === 'undefined' || !document.body) {
    return
  }

  try {
    clearPendingSwitchInput()

    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.setAttribute('aria-hidden', 'true')
    input.tabIndex = -1
    input.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;margin:0;padding:0;border:0;'
    document.body.appendChild(input)
    pendingSwitchInput = input

    // В iOS 17.4+ переключение нативного switch-инпута вызывает Taptic Engine.
    input.click()

    pendingSwitchTimer = window.setTimeout(() => {
      pendingSwitchTimer = null
      if (pendingSwitchInput === input) {
        pendingSwitchInput = null
      }
      input.remove()
    }, SWITCH_CLEANUP_MS)
  } catch {
    // Тактильный отклик не критичен для работы приложения.
    try {
      clearPendingSwitchInput()
    } catch {
      // Даже уборка DOM не должна ломать жест пользователя.
    }
  }
}

function triggerVibrate(style: HapticStyle): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return
  }
  try {
    navigator.vibrate(ANDROID_PATTERNS[style])
  } catch {
    // Некоторые браузеры запрещают vibrate без жеста пользователя.
  }
}

/** Тактильный отклик. Безопасен при SSR и в браузерах без поддержки вибрации. */
export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (typeof window === 'undefined') {
    return
  }

  if (isIOSDevice()) {
    triggerWebKitSwitchHaptic()
    return
  }

  triggerVibrate(style)
}

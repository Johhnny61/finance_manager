import { useEffect } from 'react'

function isEditableFocused(): boolean {
  const active = document.activeElement
  if (!active) {
    return false
  }
  if (active instanceof HTMLInputElement) {
    return true
  }
  if (active instanceof HTMLTextAreaElement) {
    return true
  }
  return active instanceof HTMLElement && active.isContentEditable
}

/**
 * Отслеживает visualViewport, не меняя размеры html/body/#root:
 * - ставит data-keyboard-open на html, пока открыта экранная клавиатура;
 * - публикует --vv-offset-top и --vv-height для позиционирования модалок.
 */
export function useVisualViewport(): void {
  useEffect(() => {
    const root = document.documentElement
    const viewport = window.visualViewport
    let rafId: number | null = null

    const update = () => {
      rafId = null

      if (!viewport) {
        root.style.removeProperty('--vv-height')
        root.style.removeProperty('--vv-offset-top')
        delete root.dataset.keyboardOpen
        return
      }

      const nextHeight = `${Math.round(viewport.height)}px`
      const nextOffsetTop = `${Math.round(viewport.offsetTop)}px`
      if (root.style.getPropertyValue('--vv-height') !== nextHeight) {
        root.style.setProperty('--vv-height', nextHeight)
      }
      if (root.style.getPropertyValue('--vv-offset-top') !== nextOffsetTop) {
        root.style.setProperty('--vv-offset-top', nextOffsetTop)
      }

      const keyboardOpen =
        window.innerHeight - viewport.height > 120 && isEditableFocused()

      if (keyboardOpen) {
        if (root.dataset.keyboardOpen !== 'true') {
          root.dataset.keyboardOpen = 'true'
        }
      } else if (root.dataset.keyboardOpen !== undefined) {
        delete root.dataset.keyboardOpen
      }
    }

    const scheduleUpdate = () => {
      if (rafId !== null) {
        return
      }
      rafId = window.requestAnimationFrame(update)
    }

    update()
    viewport?.addEventListener('resize', scheduleUpdate)
    viewport?.addEventListener('scroll', scheduleUpdate)
    window.addEventListener('resize', scheduleUpdate)
    document.addEventListener('focusin', scheduleUpdate)
    document.addEventListener('focusout', scheduleUpdate)

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
      viewport?.removeEventListener('resize', scheduleUpdate)
      viewport?.removeEventListener('scroll', scheduleUpdate)
      window.removeEventListener('resize', scheduleUpdate)
      document.removeEventListener('focusin', scheduleUpdate)
      document.removeEventListener('focusout', scheduleUpdate)
      root.style.removeProperty('--vv-height')
      root.style.removeProperty('--vv-offset-top')
      delete root.dataset.keyboardOpen
    }
  }, [])
}

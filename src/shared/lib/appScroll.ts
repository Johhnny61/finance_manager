/** Прокручивает документ наверх (обычный скролл окна). */
export function scrollAppToTop(behavior: ScrollBehavior = 'smooth'): void {
  window.scrollTo({ top: 0, behavior })
}

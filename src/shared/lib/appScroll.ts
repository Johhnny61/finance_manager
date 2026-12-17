/** Прокручивает активную страницу (внутренний контейнер PageShell) наверх. */
export function scrollAppToTop(behavior: ScrollBehavior = 'smooth'): void {
  const container = document.getElementById('app-scroll')
  container?.scrollTo({ top: 0, behavior })
}

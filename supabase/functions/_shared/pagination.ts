// deno-lint-ignore-file no-import-prefix

export const DEFAULT_PAGE_SIZE = 1000

export async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = []
  let from = 0

  while (true) {
    const to = from + pageSize - 1
    const { data, error } = await fetchPage(from, to)
    if (error) {
      return { data: [], error }
    }
    const batch = data ?? []
    rows.push(...batch)
    if (batch.length < pageSize) {
      return { data: rows, error: null }
    }
    from += pageSize
  }
}

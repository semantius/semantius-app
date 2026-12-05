import { useQueries } from '@tanstack/react-query'

/**
 * Resolve one stored key to its row.
 *
 * The query key is `[idUrl, id]`, the same one APISelect uses for a single
 * reference, so a grid cell, a form chip, and a single-select that share an
 * id share one PostgREST request. That is why labels are fetched per id
 * rather than as one `in.()` for the whole list: the same key on many
 * records (or on many fields) hits the cache.
 */
export async function fetchReferenceRecord<T>(
  id: string,
  opts: {
    idUrl?: string
    recordFetcher?: (id: string) => Promise<T | null>
    getRecords?: ((data: unknown) => T[]) | string
  },
): Promise<T | null> {
  if (opts.recordFetcher) return opts.recordFetcher(id)
  if (!opts.idUrl) return null
  const url = opts.idUrl.replace('${id}', encodeURIComponent(id))
  const res = await fetch(url)
  if (!res.ok) return null
  const data = await res.json()
  let records: unknown = data
  if (typeof opts.getRecords === 'string') {
    records = (data as Record<string, unknown>)?.[opts.getRecords]
  } else if (typeof opts.getRecords === 'function') {
    records = opts.getRecords(data)
  }
  if (Array.isArray(records) && records.length === 1) return records[0] as T
  return (records ?? data) as T
}

export function storedReferenceIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const ids: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (item == null || item === '') continue
    const id = String(item)
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

/**
 * Look up the row for each stored key. `loading` stays true until every id
 * has either a cached row or a settled request — the form and the grid show
 * a skeleton for that whole wait, not a mix of labels and raw ids.
 */
export function useReferenceRecords<T>(
  ids: string[],
  opts: {
    idUrl?: string
    recordFetcher?: (id: string) => Promise<T | null>
    getRecords?: ((data: unknown) => T[]) | string
    enabled?: boolean
  },
): { records: Array<T | null>; loading: boolean } {
  const enabled = opts.enabled ?? true
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: [opts.idUrl, id],
      queryFn: () => fetchReferenceRecord<T>(id, opts),
      enabled: enabled && !!id && (!!opts.idUrl || !!opts.recordFetcher),
      staleTime: Infinity,
    })),
  })

  const loading =
    ids.length > 0 &&
    enabled &&
    (!!opts.idUrl || !!opts.recordFetcher) &&
    results.some((result) => result.isPending)

  return {
    records: results.map((result) => (result.data as T | null | undefined) ?? null),
    loading,
  }
}

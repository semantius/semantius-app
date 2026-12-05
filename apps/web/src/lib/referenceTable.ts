/**
 * A reference field's `reference_table` is the target table, optionally
 * followed by a boolean filter column: `users:is_active_user`.
 *
 * The table name matches the catalog validator (`valid_table_name`: a
 * lowercase letter or underscore, then lowercase letters, digits or
 * underscores). The filter, when present, is a column identifier of the
 * same shape — typically a `ctype: 'filter'` boolean the database computes.
 *
 * Search applies `<filter>=eq.true`. Looking up an existing value's label
 * does not, so a row that later fails the filter still shows.
 */

const IDENT = /^[a-z_][a-z0-9_]*$/

export interface ReferenceTable {
  table: string
  /** Boolean column applied only to the search list, never to a stored-value lookup. */
  filter?: string
}

export function parseReferenceTable(value: unknown): ReferenceTable | null {
  if (typeof value !== 'string' || value === '') return null
  const colon = value.indexOf(':')
  if (colon === -1) return IDENT.test(value) ? { table: value } : null
  const table = value.slice(0, colon)
  const filter = value.slice(colon + 1)
  if (!IDENT.test(table) || !IDENT.test(filter)) return null
  return { table, filter }
}

/** PostgREST `col=eq.true` clause for a reference search filter, or empty. */
export function referenceSearchFilterQuery(filter: string | undefined): string {
  return filter ? `${filter}=eq.true` : ''
}

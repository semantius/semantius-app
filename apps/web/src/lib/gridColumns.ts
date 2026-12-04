import { isFilterProperty } from './schemaProperties'

/**
 * Columns the grid (and its skeleton) never draw.
 *
 * Of the four audit fields, only `updated_at` belongs in the grid. `created_at`,
 * `created_by` and `updated_by` do not. Other `*_at` timestamps stay hidden so a
 * `deleted_at` does not appear as a column; `updated_at` is the exception to
 * that `*_at` rule.
 *
 * Leading-underscore keys are internal (`_label` companions are also skipped
 * later by `ctype`, but `_pf`-style names must not become columns either).
 */
export function isSkippedGridColumn(key: string): boolean {
  if (key.startsWith('_')) return true
  if (key === 'created_by' || key === 'updated_by') return true
  if (key.endsWith('_at') && key !== 'updated_at') return true
  return false
}

export function isSkippedGridProperty(
  key: string,
  property: { ctype?: unknown },
): boolean {
  if (isSkippedGridColumn(key)) return true
  return (
    property.ctype === 'fk_label' ||
    property.ctype === '_label' ||
    isFilterProperty(property)
  )
}

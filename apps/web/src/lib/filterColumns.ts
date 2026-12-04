/**
 * Predefined filters: `ctype: 'filter'` properties are booleans the database
 * computes from the field's JsonLogic `filter` definition. They have no column
 * and cannot be written, so neither the grid nor the form draws them, and the
 * select list does not ask for them. The grid's filter menu offers them on its
 * Select tab, where choosing one is an ordinary `<field> = true` filter.
 */

export const FILTER_CTYPE = 'filter'

export function isFilterColumn(property: unknown): boolean {
  return (property as { ctype?: unknown } | null | undefined)?.ctype === FILTER_CTYPE
}

export interface PresetFilter {
  id: string
  label: string
  description?: string
}

/** The entity's predefined filters, in schema order. */
export function presetFiltersOf(
  properties: Record<string, { ctype?: string; title?: string; description?: string }> | undefined,
): PresetFilter[] {
  if (!properties) return []
  const presets: PresetFilter[] = []
  for (const [key, property] of Object.entries(properties)) {
    if (!isFilterColumn(property)) continue
    presets.push({
      id: key,
      label: property.title || key,
      ...(property.description ? { description: property.description } : {}),
    })
  }
  return presets
}

/** A schema-defined boolean filter exposed by PostgREST, not a stored field. */
export function isFilterProperty(property: unknown): boolean {
  return (
    typeof property === 'object' &&
    property !== null &&
    (property as { ctype?: unknown }).ctype === 'filter'
  )
}

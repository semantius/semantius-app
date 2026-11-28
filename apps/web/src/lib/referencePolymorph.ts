/**
 * A `reference-polymorph` value is `entity-name:id` — the target table is
 * part of the stored value, not a `reference_table` on the field.
 *
 * Entity names match the table-name rule `useTable` already enforces, so a
 * parsed name is a name the record lookup will accept.
 */
const ENTITY_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

export interface PolymorphRef {
  entity: string
  id: string
}

export function parseReferencePolymorph(value: unknown): PolymorphRef | null {
  if (typeof value !== 'string' || value === '') return null
  const colon = value.indexOf(':')
  if (colon <= 0) return null
  const entity = value.slice(0, colon)
  const id = value.slice(colon + 1)
  if (!ENTITY_NAME.test(entity) || id === '') return null
  return { entity, id }
}

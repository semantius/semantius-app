/**
 * A `reference-polymorph` value is `<table>:<key>` — the target table is
 * part of the stored value, not a `reference_table` on the field.
 *
 * The table name matches the catalog validator (`valid_table_name`: a
 * lowercase letter or underscore, then lowercase letters, digits or
 * underscores) and cannot end in `_ext`. The key is everything after the
 * first colon, with no whitespace.
 */
const REFERENCE_POLYMORPH = /^([a-z_][a-z0-9_]*):(\S+)$/

export interface PolymorphRef {
  entity: string
  id: string
}

export function parseReferencePolymorph(value: unknown): PolymorphRef | null {
  if (typeof value !== 'string' || value === '') return null
  const match = REFERENCE_POLYMORPH.exec(value)
  if (!match || match[1].endsWith('_ext')) return null
  return { entity: match[1], id: match[2] }
}

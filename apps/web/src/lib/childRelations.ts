import { parseReferenceTable } from '@/lib/referenceTable'
import type { ChildRelation } from '@/types/metadata'

function childIdTable(id: string): string {
  const dot = id.indexOf('.')
  return dot === -1 ? id : id.slice(0, dot)
}

/**
 * Tables a multi-reference field already covers on the form.
 *
 * Child buttons are keyed `{table}.{column}` (`entity_attachables.target`).
 * The junction that names that table is `reference_table`
 * (`entity_attachables:attachable`) — strip the optional `:field`.
 * `reference_table_name` is the picker target (`entities:is_attachable`) and
 * is included so a child that named the target table is dropped too.
 */
export function multiReferenceCoveredTables(
  properties: Record<string, { format?: unknown; reference_table?: unknown; reference_table_name?: unknown }> | undefined,
): Set<string> {
  const tables = new Set<string>()
  if (!properties) return tables
  for (const schema of Object.values(properties)) {
    if (!schema || schema.format !== 'multi-reference') continue
    const junction = parseReferenceTable(schema.reference_table)?.table
    const target = parseReferenceTable(schema.reference_table_name)?.table
    if (junction) tables.add(junction)
    if (target) tables.add(target)
  }
  return tables
}

/** Child relations that still need a form button because no multi-reference field covers their table. */
export function childRelationsForForm(metadata: {
  children?: ChildRelation[]
  properties?: Record<string, { format?: unknown; reference_table?: unknown; reference_table_name?: unknown }>
}): ChildRelation[] {
  const children = metadata.children ?? []
  const covered = multiReferenceCoveredTables(metadata.properties)
  if (covered.size === 0) return children
  return children.filter((child) => !covered.has(childIdTable(child.id)))
}

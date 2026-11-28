import { useRpc } from '@/hooks/useRpc'
import { useTable } from '@/hooks/useTable'
import { parseReferencePolymorph } from '@/lib/referencePolymorph'
import type { EntityMetadata } from '@/types/metadata'

export interface PolymorphLabel {
  /** The stored `entity-name:id` string, or `''` when the field is empty. */
  raw: string
  loading: boolean
  /** The referenced row's label column, once loaded. */
  label: string | null
  /** What to show: the label when found, otherwise the stored value. */
  display: string
  /** Record page of the referenced row, when the entity and the row both exist. */
  href?: string
}

/**
 * Resolve a `reference-polymorph` value to the referenced row's label.
 *
 * The target entity is in the value, so there is no `reference_table` to embed
 * at query time. Schema lookup (`get_schema`) and the row fetch are cached by
 * TanStack Query, so a grid of cells that share an entity share one schema
 * request.
 */
export function usePolymorphLabel(value: unknown): PolymorphLabel {
  const raw = value == null ? '' : String(value)
  const parsed = parseReferencePolymorph(raw)

  const schemaQuery = useRpc<EntityMetadata>('get_schema', {
    params: { p_table_name: parsed?.entity ?? '' },
    enabled: !!parsed,
  })

  const table = schemaQuery.data?.table
  const idColumn = table?.id_column
  const labelColumn = table?.label_column
  const schemaReady = !!parsed && !!idColumn && !!labelColumn && !schemaQuery.isError

  const recordQuery = useTable<Record<string, unknown>>(parsed?.entity ?? '', {
    query:
      schemaReady && parsed
        ? `select=${idColumn},${labelColumn}&${idColumn}=eq.${encodeURIComponent(parsed.id)}&limit=1`
        : undefined,
    enabled: schemaReady,
  })

  const record = recordQuery.data?.[0]
  const label =
    record && labelColumn && record[labelColumn] != null && record[labelColumn] !== ''
      ? String(record[labelColumn])
      : null

  const loading =
    !!parsed &&
    (schemaQuery.isLoading ||
      (schemaReady && recordQuery.isLoading))

  const tableName = table?.table_name || parsed?.entity
  const href =
    label && table?.module_slug && tableName && parsed
      ? `/${table.module_slug}/${tableName}/${encodeURIComponent(parsed.id)}`
      : undefined

  return {
    raw,
    loading,
    label,
    display: loading ? '' : label || raw,
    href,
  }
}

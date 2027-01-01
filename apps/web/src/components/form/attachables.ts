import type { FormMode } from './SchemaForm'
import type { Attachable } from '@/types/metadata'
import { parseReferencePolymorph } from '@/lib/referencePolymorph'

/**
 * The attachables `get_schema` listed for this form, or none.
 *
 * An add-record form never shows the panel: there is no target row to attach
 * to. A missing or empty array is the same as "this entity has none".
 */
export function attachablesForForm(
  formMode: FormMode,
  attachables: Attachable[] | undefined | null,
): Attachable[] {
  if (formMode === 'create') return []
  if (!attachables || attachables.length === 0) return []
  return attachables
}

/**
 * The record reference the attachable APIs take: `<entity_name>:<id>`.
 * Canonical spelling for an `is_a` / `has_a` family is `record_ref_canonical`.
 */
export function recordRef(entityName: string, id: string | number): string {
  return `${entityName}:${id}`
}

/**
 * PostgREST embed that keeps only rows linked to the parent record.
 * `!inner` is required: without it every row of `<t>` comes back.
 */
export function attachableLinksEmbed(entityName: string): string {
  return `${entityName}_links!inner()`
}

/**
 * Filter for that embed: everything on the record, whether it belongs to it
 * or is only shown on it. The ref is URL-encoded because it contains `:`.
 */
export function attachableAttachedToFilter(entityName: string, ref: string): string {
  return `${entityName}_links.attached_to=eq.${encodeURIComponent(ref)}`
}

/**
 * `attached_to` is injected on create only; `is_parent` is never sent.
 * Both are database-owned on write (91025 / the parent-link rule).
 */
export function isAttachableWriteGuardField(key: string): boolean {
  return key === 'attached_to' || key === 'is_parent'
}

/**
 * How the form draws a write-guarded field, or `null` when it does not.
 *
 * `attached_to` is shown read-only on an existing record: like a reference, it
 * links to the parent. A create form leaves it out. The panel injects it
 * through `createExtras`, so it is not a form value there. `is_parent` is
 * never drawn. Neither is ever sent (see `isAttachableWriteGuardField`).
 */
export function attachableWriteGuardMode(key: string, formMode: FormMode): 'readonly' | null {
  if (key === 'attached_to' && formMode !== 'create') return 'readonly'
  return null
}

/**
 * `record_ref_canonical` answers the canonical ref string, or JSON `null`
 * for an unknown entity / malformed id.
 */
export function canonicalRecordRef(data: unknown): string | null {
  if (typeof data === 'string' && data !== '') return data
  return null
}

/**
 * Where to open a record whose canonical entity is not the one in the URL.
 * `null` means stay: the RPC answered this entity (or nothing), the destination
 * schema failed, or the user cannot open the record there.
 */
export function canonicalRecordDestination(args: {
  currentEntity: string
  canonical: string | null
  destTable?: { module_slug?: string | null; view_permission?: string | null } | null
  destFailed?: boolean
  canViewDest: boolean
}): { module: string; entity: string; id: string } | null {
  if (args.destFailed) return null
  const parsed = parseReferencePolymorph(args.canonical)
  if (!parsed || parsed.entity === args.currentEntity) return null
  const module = args.destTable?.module_slug
  if (!module || !args.canViewDest) return null
  return { module, entity: parsed.entity, id: parsed.id }
}

/**
 * One GET for every attachable tab: entities that have a type prefix, which is
 * how `is_a` rows are told apart from their base. `id_refentity` is the direct
 * base; follow it upwards for nested `is_a`.
 */
export const ISA_PREFIX_CATALOG_QUERY =
  'select=table_name,id_refentity,type_prefix,id_type&type_prefix=neq.'

/** A row of {@link ISA_PREFIX_CATALOG_QUERY}. */
export interface IsaPrefixCatalogRow {
  table_name: string
  id_refentity?: string | null
  type_prefix?: string | null
  id_type?: string | null
}

function catalogByName(rows: IsaPrefixCatalogRow[]): Map<string, IsaPrefixCatalogRow> {
  const map = new Map<string, IsaPrefixCatalogRow>()
  for (const row of rows) {
    if (row.table_name) map.set(row.table_name, row)
  }
  return map
}

function parentOf(row: IsaPrefixCatalogRow | undefined): string | null {
  const parent = row?.id_refentity
  return parent ? parent : null
}

/**
 * True when `entity` is an `is_a` of `ancestor`, directly or through other
 * `is_a` entities. A `has_a` link does not count: those rows share the base
 * key and are not a second tab of the same records.
 */
function isIsaBasedOn(
  entity: string,
  ancestor: string,
  byName: Map<string, IsaPrefixCatalogRow>,
): boolean {
  let current = byName.get(entity)
  const seen = new Set<string>()
  while (current && parentOf(current) && !seen.has(current.table_name)) {
    if (current.id_type !== 'is_a') return false
    seen.add(current.table_name)
    if (parentOf(current) === ancestor) return true
    current = byName.get(parentOf(current)!)
  }
  return false
}

/**
 * `id_type` of the lowest base in the loaded catalog: typenumber (`ONT-5`) or
 * typeid (`review_01h…`). The subtype's own `id_type` is `is_a`.
 */
function rootIdType(entity: string, byName: Map<string, IsaPrefixCatalogRow>): string {
  let current = byName.get(entity)
  if (!current) return 'typenumber'
  const seen = new Set<string>()
  while (current && parentOf(current) && byName.has(parentOf(current)!) && !seen.has(current.table_name)) {
    seen.add(current.table_name)
    current = byName.get(parentOf(current)!)!
  }
  return current?.id_type === 'typeid' ? 'typeid' : 'typenumber'
}

/**
 * PostgREST `not.like` that drops one `is_a` prefix from a base-entity tab.
 * `typeid` must escape `_` (`\_` → `%5C_`); unescaped it matches any character.
 */
export function attachableIsaIdFilter(idColumn: string, prefix: string, idType: string): string {
  if (idType === 'typeid') {
    const pattern = `${prefix}_*`.replaceAll('_', '\\_')
    return `${idColumn}=not.like.${encodeURIComponent(pattern)}`
  }
  return `${idColumn}=not.like.${encodeURIComponent(`${prefix}-*`)}`
}

/**
 * Filters that leave out of tab X the records that have a tab of their own.
 *
 * For every other tab Y that is based on X (directly or nested), exclude Y's
 * prefix and the prefix of every `is_a` based on Y. No other tab based on X
 * means no filter: a lone Tasks tab still lists onboarding tasks.
 */
export function attachableIsaPrefixFilters(
  tabEntity: string,
  hostTabNames: string[],
  catalog: IsaPrefixCatalogRow[],
  idColumn = 'id',
): string[] {
  if (hostTabNames.length < 2) return []
  const byName = catalogByName(catalog)
  const ys = hostTabNames.filter((name) => name !== tabEntity && isIsaBasedOn(name, tabEntity, byName))
  if (ys.length === 0) return []

  const exclude = new Set<string>()
  for (const y of ys) {
    exclude.add(y)
    for (const row of catalog) {
      if (row.table_name && isIsaBasedOn(row.table_name, y, byName)) exclude.add(row.table_name)
    }
  }

  return [...exclude]
    .map((name) => {
      const prefix = byName.get(name)?.type_prefix
      if (!prefix) return null
      return { prefix, idType: rootIdType(name, byName) }
    })
    .filter((item): item is { prefix: string; idType: string } => item !== null)
    .sort((a, b) => a.prefix.localeCompare(b.prefix))
    .map(({ prefix, idType }) => attachableIsaIdFilter(idColumn, prefix, idType))
}

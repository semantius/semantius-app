import type { TranslateFn } from '@/i18n'

/** The platform module: comments, files and tasks live here as attachables. */
export const CORE_MODULE_NAME = '_core'

/**
 * The PostgREST query for a module's sidebar entries: its entities that are
 * not children. Attachables (comments, files, tasks) are omitted only in
 * `_core`: they are reached through the record they are attached to, in that
 * record's attachables panel. In every other module an attachable is a
 * first-class sidebar entry — a tenant can mark any entity attachable and
 * still want it listed.
 *
 * `not.is.true` rather than `eq.false`, like `is_child` (and `is_attachable`
 * in `_core`), so a null counts as "not that".
 *
 * Shared by `NavApps`, which renders the list, and the module index route,
 * which redirects to its first entry when analytics is off. Both must send the
 * SAME string, including the same `moduleName`: the react-query key includes
 * it, so the two share one cache entry, and "first entry" means first in the
 * order the sidebar shows — which is why both also sort through
 * `sortSidebarEntities`. `_core` adds `is_attachable=not.is.true`; any other
 * name does not.
 */
export function sidebarEntitiesQuery(moduleId: number, moduleName: string): string {
  const hideAttachables = moduleName === CORE_MODULE_NAME
  const attachableFilter = hideAttachables ? '&is_attachable=not.is.true' : ''
  return `module_id=eq.${moduleId}&is_child=not.is.true${attachableFilter}&select=table_name,plural_label,singular_label,name_sort,entity_type`
}

/**
 * The label an entry shows: the model's plural label, rendered as a message
 * keyed by its model path. The sidebar reads `entities` straight from the
 * model, so it never sees the localized EntityMetadata the table route builds.
 */
export function sidebarEntityLabel(
  entity: Record<string, unknown>,
  moduleSlug: string | null,
  t: TranslateFn,
): string {
  const tableName = String(entity.table_name || '')
  const fallback = String(entity.plural_label || entity.singular_label || tableName)
  return moduleSlug
    ? t({ id: ['module', moduleSlug, tableName, 'entity', 'plural_label'], defaultMessage: fallback })
    : fallback
}

/**
 * An entity's place in the sidebar: its `name_sort`, or when that is empty a
 * rank by `entity_type` (operational first, catalogs late, everything else
 * last), with the label appended as the tiebreaker.
 */
export function sidebarSortKey(entity: Record<string, unknown>, label: string): string {
  const nameSort = String(entity.name_sort ?? '')
  if (nameSort) return nameSort + label
  const type = String(entity.entity_type ?? '')
  const rank = type.startsWith('operational_') ? '10' : type === 'catalog' ? '80' : '90'
  return rank + label
}

/** The sidebar's entries in the order it shows them, each with its label. */
export function sortSidebarEntities(
  entities: Record<string, unknown>[],
  moduleSlug: string | null,
  t: TranslateFn,
  formattingLocale: string,
): { entity: Record<string, unknown>; label: string }[] {
  return entities
    .map((entity) => {
      const label = sidebarEntityLabel(entity, moduleSlug, t)
      return { entity, label, key: sidebarSortKey(entity, label) }
    })
    .sort((a, b) => a.key.localeCompare(b.key, formattingLocale))
    .map(({ entity, label }) => ({ entity, label }))
}

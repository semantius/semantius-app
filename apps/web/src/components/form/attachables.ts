import type { FormMode } from './SchemaForm'
import type { Attachable } from '@/types/metadata'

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
 * Canonical spelling for an `is_a` / `has_a` family is `dd_record_ref_canonical`.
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
 * `dd_record_ref_canonical` answers the canonical ref string, or JSON `null`
 * for an unknown entity / malformed id.
 */
export function canonicalRecordRef(data: unknown): string | null {
  if (typeof data === 'string' && data !== '') return data
  return null
}

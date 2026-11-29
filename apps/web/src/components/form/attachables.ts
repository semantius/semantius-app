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

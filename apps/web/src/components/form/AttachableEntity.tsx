import type { Attachable } from '@/types/metadata'

/**
 * One attachable entity's panel. The body is a stub: later iterations fill in
 * the list/create UI. The prop is the `get_schema` entry as-is.
 */
export function AttachableEntity({ attachable }: { attachable: Attachable }) {
  return <div data-slot="attachable-entity">{attachable.entity_name}</div>
}

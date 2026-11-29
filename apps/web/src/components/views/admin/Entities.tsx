import { type EntityViewProps } from '@/types/metadata'
import { EntityView } from '../EntityView'

/**
 * Specific override for the /admin/entities grid. A SAMPLE of an entity-specific
 * form callback: identical to the generic EntityView, except that submitting the
 * record form shows an alert first.
 *
 * The callback is module scope, so its identity never changes between renders.
 */
function alertBeforeSubmit() {
  // A demo of the callback, not a pattern: the UI rules forbid alert() in
  // product code (use a shadcn AlertDialog), and this string is not translated.
  window.alert('it works')
}

export function Entities(props: EntityViewProps) {
  return <EntityView {...props} onBeforeSubmit={alertBeforeSubmit} />
}

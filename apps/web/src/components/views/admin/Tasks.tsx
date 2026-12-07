import { type EntityViewProps } from '@/types/metadata'
import { EntityView } from '../EntityView'

/**
 * /admin/tasks is the signed-in user's inbox, not the full tasks table.
 * `my_tasks()` is the table-valued function that returns those rows; the grid
 * still uses the tasks schema for columns, filters, and the record form.
 */
export function Tasks(props: EntityViewProps) {
  return <EntityView {...props} resource="rpc/my_tasks" />
}

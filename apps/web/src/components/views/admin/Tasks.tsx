import { type EntityViewProps } from '@/types/metadata'
import { EntityView } from '../EntityView'

/**
 * The inbox is already the signed-in user's tasks, so Assigned User is the
 * same person on every row. Module-scope so the grid does not rebuild columns
 * on each render (see views/README.md).
 */
const MY_TASKS_EXCLUDE_COLUMNS = ['assigned_user']

/**
 * /admin/tasks is the signed-in user's inbox, not the full tasks table.
 * `my_tasks()` is the table-valued function that returns those rows; the grid
 * still uses the tasks schema for columns, filters, and the record form.
 */
export function Tasks(props: EntityViewProps) {
  return (
    <EntityView
      {...props}
      resource="rpc/my_tasks"
      excludeColumns={MY_TASKS_EXCLUDE_COLUMNS}
    />
  )
}

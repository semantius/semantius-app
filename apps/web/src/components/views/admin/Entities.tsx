import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { type EntityViewProps } from '@/types/metadata'
import { rpcQueryKey } from '@/hooks/useRpc'
import { EntityView } from '../EntityView'

/**
 * Specific override for the /admin/entities grid. Saving an entity changes
 * `get_schema` for every table; drop the cached responses so the next view of
 * any entity form sees the new model.
 *
 * The callback is memoized so its identity never changes between renders.
 */
export function Entities(props: EntityViewProps) {
  const queryClient = useQueryClient()
  const onAfterSubmit = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: rpcQueryKey('get_schema') })
  }, [queryClient])

  return <EntityView {...props} onAfterSubmit={onAfterSubmit} />
}

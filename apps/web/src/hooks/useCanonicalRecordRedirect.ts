import { useEffect } from 'react'
import { useRouter } from '@tanstack/react-router'
import { useRpc } from '@/hooks/useRpc'
import { useCanViewEntity } from '@/hooks/useUserPermissions'
import {
  canonicalRecordDestination,
  canonicalRecordRef,
  recordRef,
} from '@/components/form/attachables'
import { parseReferencePolymorph } from '@/lib/referencePolymorph'
import type { EntityMetadata } from '@/types/metadata'

/**
 * When a record is opened on an entity it only belongs to as an `is_a`
 * (My Tasks showing `ONT-5`), send the user to that record's own form.
 *
 * Runs for the open record, not for every list row, so a click, a title link
 * and a bookmark all go through the same path. Stay if the RPC answers this
 * entity (or nothing), the destination schema fails, or the user cannot open
 * the record there.
 */
export function useCanonicalRecordRedirect(
  currentEntity: string,
  recordId: string | null,
): { dest: { module: string; entity: string; id: string } | null; pending: boolean } {
  const router = useRouter()
  const rawRef = currentEntity && recordId ? recordRef(currentEntity, recordId) : null
  const canonicalQuery = useRpc<unknown>('record_ref_canonical', {
    params: { p_ref: rawRef ?? '' },
    enabled: !!rawRef,
  })

  const canonical =
    rawRef && !canonicalQuery.isLoading && !canonicalQuery.error
      ? canonicalRecordRef(canonicalQuery.data)
      : null
  const parsedCanonical = parseReferencePolymorph(canonical)
  const destEntity =
    parsedCanonical && parsedCanonical.entity !== currentEntity ? parsedCanonical.entity : null

  const destSchema = useRpc<EntityMetadata>('get_schema', {
    params: { p_table_name: destEntity ?? '' },
    enabled: !!destEntity,
  })
  const canViewDest = useCanViewEntity(destSchema.data?.table?.view_permission)

  const pending = !!rawRef && (canonicalQuery.isLoading || (!!destEntity && destSchema.isLoading))
  const dest = canonicalRecordDestination({
    currentEntity,
    canonical,
    destTable: destSchema.data?.table,
    destFailed: !!destSchema.error,
    canViewDest,
  })

  const destPath = dest ? `/${dest.module}/${dest.entity}/${dest.id}/view` : null

  useEffect(() => {
    if (!destPath) return
    if (router.state.location.pathname === destPath) return
    router.history.push(destPath)
  }, [destPath, router])

  return { dest, pending }
}

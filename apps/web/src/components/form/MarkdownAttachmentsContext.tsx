import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useQueries } from '@tanstack/react-query'
import { useAuth } from '@/hooks/useAuth'
import { callRpc } from '@/lib/apiClient'
import { rpcQueryKey } from '@/hooks/useRpc'
import type { Attachable, EntityMetadata } from '@/types/metadata'
import {
  pickMarkdownAttachable,
  schemaHasMarkdown,
  type MarkdownAttachableTarget,
  type PendingMarkdownFile,
} from './markdownAttachments'

export interface MarkdownAttachmentsValue {
  target: MarkdownAttachableTarget | null
  pending: PendingMarkdownFile[]
  queueFile: (file: File) => PendingMarkdownFile | null
  releasePending: (ids: string[]) => void
  clearPending: () => void
}

const MarkdownAttachmentsContext = createContext<MarkdownAttachmentsValue | null>(null)

const EMPTY: MarkdownAttachmentsValue = {
  target: null,
  pending: [],
  queueFile: () => null,
  releasePending: () => {},
  clearPending: () => {},
}

const NO_ATTACHABLES: Attachable[] = []

export function useMarkdownAttachments(): MarkdownAttachmentsValue {
  return useContext(MarkdownAttachmentsContext) ?? EMPTY
}

function revokeAll(files: PendingMarkdownFile[]) {
  for (const file of files) URL.revokeObjectURL(file.previewUrl)
}

export function MarkdownAttachmentsProvider({
  schema,
  children,
}: {
  schema: EntityMetadata
  children: ReactNode
}) {
  const hasMarkdown = schemaHasMarkdown(schema)
  const attachables = useMemo(
    () => (hasMarkdown ? (schema.attachables ?? NO_ATTACHABLES) : NO_ATTACHABLES),
    [hasMarkdown, schema.attachables],
  )
  const { token } = useAuth()
  const [pending, setPending] = useState<PendingMarkdownFile[]>([])

  const queries = useQueries({
    queries: attachables.map((item) => ({
      queryKey: rpcQueryKey('get_schema', { p_table_name: item.entity_name }),
      queryFn: () => callRpc<EntityMetadata>('get_schema', { p_table_name: item.entity_name }, token!),
      enabled: hasMarkdown && !!token && attachables.length > 0,
    })),
  })

  const target = pickMarkdownAttachable(attachables, queries.map((query) => query.data))

  const queueFile = useCallback((file: File): PendingMarkdownFile | null => {
    if (!target) return null
    const id = crypto.randomUUID()
    const item: PendingMarkdownFile = {
      id,
      file,
      name: file.name,
      previewUrl: URL.createObjectURL(file),
    }
    setPending((current) => [...current, item])
    return item
  }, [target])

  const releasePending = useCallback((ids: string[]) => {
    if (ids.length === 0) return
    const drop = new Set(ids)
    setPending((current) => {
      const keep: PendingMarkdownFile[] = []
      for (const file of current) {
        if (drop.has(file.id)) URL.revokeObjectURL(file.previewUrl)
        else keep.push(file)
      }
      return keep
    })
  }, [])

  const clearPending = useCallback(() => {
    setPending((current) => {
      revokeAll(current)
      return []
    })
  }, [])

  const value = useMemo<MarkdownAttachmentsValue>(
    () => ({ target, pending, queueFile, releasePending, clearPending }),
    [target, pending, queueFile, releasePending, clearPending],
  )

  return (
    <MarkdownAttachmentsContext.Provider value={value}>
      {children}
    </MarkdownAttachmentsContext.Provider>
  )
}

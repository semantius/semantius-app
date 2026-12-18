import { useMemo, useState, type ReactNode } from 'react'
import { ApiErrorDisplay } from '@/components/ApiErrorDisplay'
import { Button } from '@/components/ui/button'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { MarkdownEditor, MarkdownView } from '@/components/ui-ext/markdown-editor'
import { useAuth } from '@/hooks/useAuth'
import { useTable } from '@/hooks/useTable'
import { useCreateRecord } from '@/hooks/useTableMutations'
import { useFormattingLocale, useT } from '@/i18n'
import { buildPostgRESTSelect } from '@/lib/apiClient'
import { formatDateForDisplay } from '@/lib/date-format'
import type { EntityMetadata } from '@/types/metadata'
import { attachableAttachedToFilter, attachableLinksEmbed } from './attachables'
import { markdownFieldNames } from './markdownAttachments'

const COMMENT_LIMIT = 200
const NEW_COMMENT_LABEL_ID = 'new-comment-label'

type RecordType = Record<string, unknown>

/**
 * The attachable panel for `comments` only. EntityView overrides
 * (`views/{module}/{Table}.tsx`) apply to the standalone page
 * (`/admin/comments`); they never reach this panel. Keep that page on the
 * generic grid.
 */
export function CommentsThread({
  schema,
  parentRef,
  canEdit,
  emptyIcon,
  emptyMessage,
}: {
  schema: EntityMetadata
  parentRef: string
  canEdit: boolean
  emptyIcon: ReactNode
  emptyMessage: string
}) {
  const t = useT()
  const locale = useFormattingLocale()
  const { userInfo, rpcUserInfo } = useAuth()
  const [draft, setDraft] = useState('')

  const tableName = schema.table?.table_name || 'comments'
  const idColumn = schema.table?.id_column || 'id'
  const bodyField = markdownFieldNames(schema)[0] || 'body'

  const query = useMemo(() => {
    const select = [buildPostgRESTSelect(schema), attachableLinksEmbed(tableName)].join(',')
    return [
      `select=${select}`,
      attachableAttachedToFilter(tableName, parentRef),
      `order=created_at.asc,${idColumn}.asc`,
      `limit=${COMMENT_LIMIT}`,
    ].join('&')
  }, [schema, tableName, parentRef, idColumn])

  const { data, isLoading, error, refetch } = useTable<RecordType>(tableName, { query })
  const createRecord = useCreateRecord(tableName)

  const currentName =
    userInfo?.name ||
    userInfo?.preferred_username ||
    rpcUserInfo?.display_name ||
    rpcUserInfo?.email ||
    t('User')
  const currentAvatar = userInfo?.picture || ''
  const currentUserId = rpcUserInfo?.user_id ?? null

  const comments = data ?? []
  const submitting = createRecord.isPending
  const canSubmit = draft.trim() !== '' && !submitting

  const submitDraft = async () => {
    const body = draft.trim()
    if (!body || submitting) return
    try {
      await createRecord.mutateAsync({
        [bodyField]: body,
        attached_to: parentRef,
      })
      setDraft('')
      await refetch()
    } catch {
      // createRecord.error is shown below the thread.
    }
  }

  let list: ReactNode
  if (isLoading) {
    list = <CommentsSkeleton />
  } else if (error) {
    list = <ApiErrorDisplay error={error} title={t('Error loading record')} />
  } else if (comments.length === 0) {
    list = (
      <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
        {emptyIcon}
        <p>{emptyMessage}</p>
      </div>
    )
  } else {
    list = (
      <ol className="flex flex-col gap-4" aria-label={t('Comments')}>
        {comments.map((record) => {
          const id = record[idColumn]
          const key = id == null ? JSON.stringify(record) : String(id)
          const author = commentAuthorName(record) || t('Unknown')
          const createdAt = typeof record.created_at === 'string' ? record.created_at : ''
          const when = createdAt ? formatDateForDisplay(createdAt, 'date-time', { locale }) : ''
          const body = typeof record[bodyField] === 'string' ? (record[bodyField] as string) : ''
          const avatar = Number(record.created_by) === currentUserId ? currentAvatar : ''
          return (
            <li key={key}>
              <article data-slot="comment" className="flex gap-3">
                <UserAvatar name={author} avatar={avatar} />
                <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-border">
                  <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-border bg-muted/50 px-3 py-2">
                    <span className="text-sm font-medium text-foreground">{author}</span>
                    {when ? (
                      <time
                        className="text-xs text-muted-foreground"
                        dateTime={createdAt}
                        title={when}
                      >
                        {when}
                      </time>
                    ) : null}
                  </header>
                  <div className="px-3 py-2">
                    <MarkdownView value={body} />
                  </div>
                </div>
              </article>
            </li>
          )
        })}
      </ol>
    )
  }

  return (
    <div data-slot="comments-thread" className="flex flex-col gap-4">
      {list}
      {createRecord.error ? (
        <ApiErrorDisplay error={createRecord.error} title={t('Error creating record')} />
      ) : null}
      {canEdit ? (
        <div data-slot="comment-composer" className="flex gap-3">
          <UserAvatar name={currentName} avatar={currentAvatar} />
          <div className="min-w-0 flex-1 space-y-2">
            <p id={NEW_COMMENT_LABEL_ID} className="sr-only">
              {t('Write a comment')}
            </p>
            <MarkdownEditor
              id="new-comment-body"
              value={draft}
              onChange={setDraft}
              aria-labelledby={NEW_COMMENT_LABEL_ID}
            />
            <div className="flex justify-end">
              <Button type="button" size="sm" disabled={!canSubmit} onClick={() => void submitDraft()}>
                {t('Comment')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Same shape as the sidebar account avatar: rounded square, photo when the
 * OIDC userinfo sent one, initials otherwise. Comment authors have no photo
 * column on `users`, so only the signed-in user's own comments can show a
 * picture.
 */
function UserAvatar({ name, avatar }: { name: string; avatar: string }) {
  return (
    <Avatar className="h-8 w-8 rounded-lg" aria-hidden="true">
      {avatar ? <AvatarImage src={avatar} alt="" /> : null}
      <AvatarFallback className="rounded-lg">{userInitials(name)}</AvatarFallback>
    </Avatar>
  )
}

function CommentsSkeleton() {
  return (
    <div data-slot="comments-skeleton" className="flex flex-col gap-4 py-2" aria-busy="true">
      {Array.from({ length: 3 }, (_, row) => (
        <div key={row} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="flex h-16 flex-1 flex-col justify-center gap-2">
            <Skeleton className="h-2.5 w-1/3" />
            <Skeleton className="h-2.5" style={{ width: `${55 + ((row * 7) % 4) * 10}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function commentAuthorName(record: RecordType): string {
  const label = record.created_by_label
  if (typeof label === 'string' && label.trim()) return label.trim()
  if (label && typeof label === 'object' && !Array.isArray(label)) {
    const nested = (label as Record<string, unknown>).display_name
    if (typeof nested === 'string' && nested.trim()) return nested.trim()
  }
  return ''
}

export function userInitials(name?: string): string {
  if (!name) return 'U'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'U'
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase()
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase()
}

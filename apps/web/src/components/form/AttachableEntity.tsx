import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { ApiErrorDisplay } from '@/components/ApiErrorDisplay'
import { DataTableView } from '@/components/data-table-view/DataTableView'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { NamedIcon } from '@/components/ui-ext/named-icon'
import { useRpc } from '@/hooks/useRpc'
import { useTable } from '@/hooks/useTable'
import { useCanEditEntity } from '@/hooks/useUserPermissions'
import { useT } from '@/i18n'
import type { Attachable, EntityMetadata } from '@/types/metadata'
import { CommentsThread } from './CommentsThread'
import {
  attachableAttachedToFilter,
  attachableIsaPrefixFilters,
  attachableLinksEmbed,
  ISA_PREFIX_CATALOG_QUERY,
  type IsaPrefixCatalogRow,
} from './attachables'

const DataFormPage = lazy(() =>
  import('@/components/data-table-view/DataFormPage').then((module) => ({ default: module.DataFormPage })),
)

type RecordType = Record<string, unknown>

type FormState =
  | { mode: 'create' }
  | { mode: 'edit' | 'view'; recordId: string }

/**
 * One attachable entity's panel: the entity's own grid, filtered to rows
 * linked to the parent record, with add/edit in a modal.
 */
export function AttachableEntity({
  attachable,
  parentRef,
  hostAttachables,
}: {
  attachable: Attachable
  /** Canonical `<entity>:<id>`. `undefined` while canonicalizing; `null` when there is no parent. */
  parentRef: string | null | undefined
  /** The parent's attachable list, so comments can store images on the host. */
  hostAttachables?: Attachable[]
}) {
  const t = useT()
  const canEdit = useCanEditEntity(attachable.edit_permission)
  const [form, setForm] = useState<FormState | null>(null)

  const schemaQuery = useRpc<EntityMetadata>('get_schema', {
    params: { p_table_name: attachable.entity_name },
    enabled: parentRef != null && parentRef !== undefined,
  })

  const schema = schemaQuery.data
  const idColumn = schema?.table?.id_column || 'id'
  const hostTabNames = useMemo(
    () => (hostAttachables ?? []).map((item) => item.entity_name),
    [hostAttachables],
  )
  const needsIsaCatalog = hostTabNames.length > 1
  const catalogQuery = useTable<IsaPrefixCatalogRow>('entities', {
    query: ISA_PREFIX_CATALOG_QUERY,
    enabled: parentRef != null && parentRef !== undefined && needsIsaCatalog,
  })
  const catalogPending = needsIsaCatalog && catalogQuery.isLoading

  const extraSelect = useMemo(
    () => [attachableLinksEmbed(attachable.entity_name)],
    [attachable.entity_name],
  )
  const extraFilters = useMemo(() => {
    if (!parentRef) return []
    const isaFilters =
      needsIsaCatalog && catalogQuery.data
        ? attachableIsaPrefixFilters(attachable.entity_name, hostTabNames, catalogQuery.data, idColumn)
        : []
    return [attachableAttachedToFilter(attachable.entity_name, parentRef), ...isaFilters]
  }, [attachable.entity_name, parentRef, needsIsaCatalog, catalogQuery.data, hostTabNames, idColumn])

  const emptyIcon = (
    <NamedIcon name={attachable.icon_name || 'square-plus'} className="h-12 w-12 mb-2" />
  )
  const emptyMessage = t('No {entity} found', { entity: attachable.plural_label })

  const openRecord = (record: RecordType) => {
    const id = record[idColumn]
    if (id === undefined || id === null) return
    setForm({ mode: canEdit ? 'edit' : 'view', recordId: String(id) })
  }

  const overlayTitle = (() => {
    if (!form) return ''
    if (form.mode === 'create') return t('New {label}', { label: attachable.singular_label })
    return t('{label} {key}', { label: attachable.singular_label, key: form.recordId })
  })()

  let body: ReactNode
  if (parentRef === undefined || (parentRef && schemaQuery.isLoading)) {
    body = <AttachableSkeleton />
  } else if (parentRef && schemaQuery.error) {
    body = <ApiErrorDisplay error={schemaQuery.error} title={t('Error loading record')} />
  } else if (!parentRef) {
    body = (
      <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
        {emptyIcon}
        <p>{emptyMessage}</p>
      </div>
    )
  } else if (!schema?.table) {
    body = <AttachableSkeleton />
  } else if (catalogPending) {
    body = <AttachableSkeleton />
  } else if (attachable.entity_name === 'comments') {
    // Standalone `/admin/comments` stays on EntityView's grid. This panel is
    // the embedded attachable tab, which EntityView overrides never reach.
    body = (
      <CommentsThread
        schema={schema}
        parentRef={parentRef}
        canEdit={canEdit}
        hostAttachables={hostAttachables}
        emptyIcon={emptyIcon}
        emptyMessage={emptyMessage}
      />
    )
  } else {
    body = (
      <DataTableView
        metadata={schema}
        canEdit={canEdit}
        syncUrl={false}
        extraSelect={extraSelect}
        extraFilters={extraFilters}
        excludeColumns={['attached_to']}
        emptyMessage={emptyMessage}
        emptyIcon={emptyIcon}
        onRowClick={openRecord}
        onEdit={openRecord}
        onEditModal={openRecord}
      />
    )
  }

  const showAdd = canEdit && parentRef && schema && attachable.entity_name !== 'comments'

  return (
    <div data-slot="attachable-entity" className="flex flex-col gap-2">
      {showAdd ? (
        <div className="flex shrink-0 justify-end">
          <Button type="button" size="sm" onClick={() => setForm({ mode: 'create' })}>
            <Plus data-icon="inline-start" />
            {t('Add {label}', { label: attachable.singular_label })}
          </Button>
        </div>
      ) : null}
      <div>{body}</div>
      <Dialog open={form !== null} onOpenChange={(open) => { if (!open) setForm(null) }}>
        <DialogContent
          className="w-full max-w-[90vw] sm:max-w-[800px] max-h-[90vh] overflow-y-auto pb-0"
          initialFocus={false}
        >
          <DialogHeader>
            <DialogTitle>{overlayTitle}</DialogTitle>
          </DialogHeader>
          {form && schema ? (
            <Suspense fallback={<AttachableSkeleton />}>
              <DataFormPage
                schema={schema}
                recordId={form.mode === 'create' ? null : form.recordId}
                formMode={form.mode}
                createExtras={form.mode === 'create' && parentRef ? { attached_to: parentRef } : undefined}
                onClose={() => setForm(null)}
              />
            </Suspense>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * Placeholder while the attachable's schema or the parent ref is loading.
 * Cap-height bars in line-box wrappers so the swap to the grid does not jump.
 */
function AttachableSkeleton() {
  return (
    <div data-slot="attachable-skeleton" className="flex flex-col gap-3 py-2" aria-busy="true">
      {Array.from({ length: 5 }, (_, row) => (
        <div key={row} className="flex h-5 items-center gap-3">
          <Skeleton className="h-2.5" style={{ width: `${55 + ((row * 7) % 4) * 10}%` }} />
        </div>
      ))}
    </div>
  )
}

import { useNavigate, useRouter, useRouterState, useSearch, Link } from '@tanstack/react-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { type EntityViewProps, type ChildRelation } from "@/types/metadata"
import { useTable, type FetchTableRows } from '@/hooks/useTable'
import { useRpc } from '@/hooks/useRpc'
import { useCanEditEntity } from '@/hooks/useUserPermissions'
import { DataTableView, type DeleteConfirmationProps, type RowMenuItem } from '@/components/data-table-view/DataTableView'
import { EntityBreadcrumb } from '@/components/EntityBreadcrumb'
import { BookmarkIcon } from '@/components/ui-ext/bookmark-icon'
import { NamedIcon } from '@/components/ui-ext/named-icon'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Pencil, Plus } from 'lucide-react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { DataFormPage } from '@/components/data-table-view/DataFormPage'
import { useT } from '@/i18n'
import { childRelationsForForm } from '@/lib/childRelations'
import { parseReferenceTable } from '@/lib/referenceTable'

type RecordType = Record<string, unknown>

/**
 * Existing records open in view. Edit is an explicit switch, and only when
 * the user holds the table's edit_permission (unnamed = open).
 */
function recordFormMode(
  isCreate: boolean,
  wantEdit: boolean,
  canEdit: boolean,
): 'create' | 'edit' | 'view' {
  if (isCreate) return 'create'
  return wantEdit && canEdit ? 'edit' : 'view'
}

function EditRecordButton({ show, onClick }: { show: boolean; onClick: () => void }) {
  const t = useT()
  if (!show) return null
  return (
    <Button type="button" variant="outline" onClick={onClick}>
      <Pencil data-icon="inline-start" />
      {t('Edit')}
    </Button>
  )
}

/**
 * What a per-table override may customize, beyond the route contract
 * (`EntityViewProps`). Every member is optional and absent means the generic
 * behavior. `views/README.md` lists each one with the child that consumes it —
 * add the row there when adding a member here.
 */
export interface EntityViewCustomization {
  /** Extra entries for the row "..." menu, appended before Delete. */
  getRowMenuItems?: (record: RecordType) => RowMenuItem[]
  /**
   * Replaces the list page's "Add {singular}" button label. Absent means the
   * generic sentence with the model's singular label.
   */
  addLabel?: string
  /**
   * Merged into a create form's starting values, over the schema defaults.
   * Edit forms never see it. Keep the object identity stable when it is a
   * constant — a new literal each render is harmless here (the form is not
   * the grid), but a module-scope object is the cheaper read.
   */
  createDefaults?: Record<string, unknown>
  /** Replaces the delete confirmation dialog; see `DeleteConfirmationProps`. */
  renderDeleteConfirmation?: (props: DeleteConfirmationProps) => React.ReactNode
  /**
   * Runs when the record form is submitted — in the Sheet, the Dialog and the
   * standalone page alike — with the button that submitted it, BEFORE validation
   * (it is `SchemaForm`'s `onBeforeSubmit`). Runs after EntityView's own
   * child-button bookkeeping, which it cannot replace.
   */
  onBeforeSubmit?: (submitter: Element | null) => void
  /**
   * Runs after a valid record form submit has been saved. SchemaForm awaits
   * `onSubmit` and then calls this, so a failed mutation does not fire it.
   */
  onAfterSubmit?: () => void
  /**
   * Path under the API base the grid GETs instead of the table name. Use
   * `rpc/my_tasks` for a table-valued function that returns this entity's rows.
   * The schema, form and mutations still use the table.
   */
  resource?: string
  /**
   * Replace the grid's GET. See `FetchTableRows`. The cache key follows
   * `resource` (or the table name), so a fetch that reads a different path
   * must set `resource` too.
   */
  fetchRows?: FetchTableRows<RecordType>
  /**
   * Field names the grid does not draw. Merged with the parent-filter column
   * (`?_pf`), which EntityView already hides. Keep the array identity stable —
   * the grid rebuilds its columns whenever this changes (see views/README.md).
   */
  excludeColumns?: string[]
}

/** Minimal shape of a get_schema response needed for parent breadcrumb */
interface ParentEntitySchema {
  table?: { plural_label?: string; id_column?: string; label_column?: string; module_slug?: string }
}

/**
 * Build the URL for navigating to a child relation table, pre-filtered to the parent record.
 * Uses manual URL construction (not TanStack Router search params) to avoid JSON-encoding
 * of plain string/numeric values — TanStack Router JSON-encodes strings that are valid JSON
 * (e.g. '1002' → %221002%22). router.history.push with a raw URL bypasses this.
 */
function buildChildNavUrl(moduleId: string, childId: string, recordId: string): string {
  const childTable = childId.split('.')[0]
  return `/${moduleId}/${childTable}?_pf=${encodeURIComponent(childId)}&_pv=${encodeURIComponent(String(recordId))}`
}

/**
 * Standalone view for a single record (/module/entity/id/view) or new record creation (/module/entity/new).
 * Renders breadcrumbs + form without the data table list.
 */
function StandaloneFormView({
  metadata,
  recordId,
  moduleId,
  viewName,
  canEdit,
  parentLabel,
  parentPath,
  parentRecordLabel,
  parentRecordPath,
  onBeforeSubmit,
  onAfterSubmit,
  createDefaults,
  wantEdit,
}: {
  metadata: EntityViewProps['metadata']
  recordId: string | null
  moduleId: string
  viewName: string
  canEdit: boolean
  parentLabel?: string
  parentPath?: string
  parentRecordLabel?: string
  parentRecordPath?: string
  onBeforeSubmit?: EntityViewCustomization['onBeforeSubmit']
  onAfterSubmit?: EntityViewCustomization['onAfterSubmit']
  createDefaults?: EntityViewCustomization['createDefaults']
  /** True on `/$id/edit`. Ignored when the user cannot edit — the form stays view. */
  wantEdit?: boolean
}) {
  const t = useT()
  const navigate = useNavigate()
  const router = useRouter()
  // Live pathname of the current record page — the canonical URL we bookmark.
  const currentPath = useRouterState({ select: (s) => s.location.pathname })
  const idColumn = metadata.table?.id_column || 'id'
  const labelColumn = metadata.table?.label_column || ''
  // The child relation whose button submitted the form, to open after the save.
  const postSaveChildRef = useRef<string | null>(null)
  const FORM_ID = 'standalone-record-form'
  const formMode = recordFormMode(!recordId, !!wantEdit, canEdit)
  // View: nothing to save, so child buttons navigate. Edit/create still submit first.
  const isViewOnly = formMode === 'view'

  // Fetch just the label column value for the breadcrumb display name
  const { data: labelData } = useTable(metadata.table?.table_name || '', {
    query: `select=${labelColumn}&${idColumn}=eq.${recordId}`,
    enabled: !!recordId && !!labelColumn,
  })

  const recordLabel = recordId
    ? (labelData?.[0]?.[labelColumn] as string) || String(recordId)
    : undefined

  const singularLabel = metadata.table?.singular_label || t('Record')
  const pageTitle = recordId
    ? recordLabel || singularLabel
    : t('New {label}', { label: singularLabel })

  const handleBeforeSubmit = (submitter: Element | null) => {
    const childId = submitter instanceof HTMLElement ? submitter.dataset.childId : undefined
    postSaveChildRef.current = childId ?? null
    onBeforeSubmit?.(submitter)
  }

  // A child button saves, then opens that child filtered to this record. A new
  // record has no id until the save returns, so it is read off the created row:
  // editing and creating go to the same place.
  const handleSave = (created?: Record<string, unknown>) => {
    const childId = postSaveChildRef.current
    postSaveChildRef.current = null
    const savedId = recordId ?? (created?.[idColumn] as string | number | undefined)
    if (childId && savedId !== undefined && savedId !== null) {
      router.history.push(buildChildNavUrl(moduleId, childId, String(savedId)))
    } else {
      navigate({ to: viewName })
    }
  }

  const children: ChildRelation[] = childRelationsForForm(metadata)
  // The related-record buttons sit right of the title, unless there are more
  // than two (they crowd it) or the content area is wider than 1350px (the form
  // is capped at 1250px, so right-aligned buttons drift away from it). Then they
  // go below the title, left-aligned. Width is a container query on this page's
  // content area, not the viewport: the sidebar takes its share of the window.
  const buttonsBelowTitle = children.length > 2

  return (
    <div className="@container space-y-6">
      <div className="flex items-center gap-1">
        <EntityBreadcrumb
          moduleId={moduleId}
          entityLabel={metadata.table?.plural_label || t('Records')}
          entityPath={viewName}
          recordLabel={pageTitle}
          parentLabel={parentLabel}
          parentPath={parentPath}
          parentRecordLabel={parentRecordLabel}
          parentRecordPath={parentRecordPath}
        />
        {recordId && (
          <BookmarkIcon url={currentPath} title={pageTitle} label={pageTitle} />
        )}
      </div>
      <div
        className={
          buttonsBelowTitle
            ? 'flex flex-col items-start gap-4'
            : 'flex items-start justify-between gap-4 @min-[1350px]:flex-col @min-[1350px]:justify-start'
        }
      >
        <h1 className="text-3xl font-bold tracking-tight">
          {pageTitle}
        </h1>
        {(children.length > 0 || (isViewOnly && canEdit && recordId)) && (
          <div
            className={
              buttonsBelowTitle
                ? 'flex gap-2 flex-wrap justify-start'
                : 'flex gap-2 flex-wrap justify-end @min-[1350px]:justify-start'
            }
          >
            <EditRecordButton
              show={isViewOnly && canEdit && !!recordId}
              onClick={() => router.history.push(`${viewName}/${recordId}/edit`)}
            />
            {children.map((child) => (
              <Button
                key={child.id}
                // In view mode there is nothing to save, and SchemaForm throws on
                // a view-mode submit on purpose — so the button navigates rather
                // than submitting. Editable modes keep the save-then-go behavior,
                // which is what `onBeforeSubmit` reads `data-child-id` for.
                type={isViewOnly ? 'button' : 'submit'}
                form={isViewOnly ? undefined : FORM_ID}
                data-child-id={child.id}
                onClick={
                  isViewOnly && recordId
                    ? () => router.history.push(buildChildNavUrl(moduleId, child.id, recordId))
                    : undefined
                }
              >
                {child.plural_label_parent || child.plural_label}...
              </Button>
            ))}
          </div>
        )}
      </div>
      <DataFormPage
        schema={metadata}
        recordId={recordId}
        onClose={handleSave}
        formMode={formMode}
        formId={FORM_ID}
        onBeforeSubmit={handleBeforeSubmit}
        onAfterSubmit={onAfterSubmit}
        createDefaults={createDefaults}
      />
    </div>
  )
}

export function EntityView({ moduleId: _moduleId, table_name: _table_name, recordId: _recordId, metadata, getRowMenuItems, addLabel, createDefaults, renderDeleteConfirmation, onBeforeSubmit, onAfterSubmit, resource, fetchRows, excludeColumns: extraExcludeColumns }: EntityViewProps & EntityViewCustomization) {
  const t = useT()
  const navigate = useNavigate()
  const router = useRouter()
  const routerState = useRouterState()

  // Extract primary key column name from metadata (source of truth)
  const idColumn = metadata.table?.id_column || 'id'

  // Same gate as lookup-field "Add {singular}": a named edit_permission covers
  // INSERT/UPDATE/DELETE; an unnamed one is open. False until get_userinfo
  // lands when a permission is named — callers wait on "Add {label}" for that.
  const canEdit = useCanEditEntity(metadata.table?.edit_permission)

  // Parse URL to determine mode
  const pathname = routerState.location.pathname
  // Extract module_name and table_name from pathname (e.g., /crm/customers)
  const pathParts = pathname.split('/').filter(Boolean)
  const module_name = pathParts[0] || ''
  const table_name = pathParts[1] || ''
  const view_name = `/${module_name}/${table_name}`
  const escapedViewName = view_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  const children: ChildRelation[] = childRelationsForForm(metadata)
  // 'auto' resolves to 'page' when the entity has child relations or attachables —
  // a record with either is a hub the user works from, and the standalone page
  // gives it a stable URL to come back to. With neither it is an overlay sidebar
  // (wide or narrow, see useWideSidebar below). An explicit edit_mode is taken as
  // given.
  const hasAttachables = (metadata.attachables?.length ?? 0) > 0
  const editMode = metadata.table?.edit_mode || 'auto'
  const effectiveEditMode =
    editMode === 'auto' && (children.length > 0 || hasAttachables) ? 'page' : editMode

  // Read parent-filter params from URL
  const { _pf, _pv } = useSearch({
    strict: false,
    select: (s: Record<string, unknown>) => ({
      _pf: s._pf as string | undefined,
      _pv: s._pv as string | undefined,
    }),
  })

  // Derive reference table for parent breadcrumb from the _pf field's schema
  const pfColumn = _pf?.includes('.') ? _pf.split('.')[1] : _pf
  const pfFieldSchema = pfColumn
    ? (metadata.properties?.[pfColumn] as Record<string, unknown> | undefined)
    : undefined
  const refTable = parseReferenceTable(pfFieldSchema?.reference_table)?.table

  // Fetch parent entity schema to get label_plural for breadcrumb
  const { data: parentEntitySchema } = useRpc<ParentEntitySchema>('get_schema', {
    params: { p_table_name: refTable || '' },
    enabled: !!refTable,
  })
  // The PARENT's schema is fetched here, not by the route, so it never passes
  // through `useLocalizedMetadata` — its one displayed label is looked up
  // directly, keyed by the PARENT's own module slug: this route's param is a
  // catch-all, and an `orders` view filtered on `users` is looking at the
  // admin module's entity, not this one's.
  const parentTable = parentEntitySchema?.table
  const parentLabel =
    refTable && parentTable?.module_slug && parentTable.plural_label
      ? t({
          id: ['module', parentTable.module_slug, refTable, 'entity', 'plural_label'],
          defaultMessage: parentTable.plural_label,
        })
      : parentTable?.plural_label
  const parentPath = refTable ? `/${module_name}/${refTable}` : undefined

  // Fetch the specific parent record to get its label value (e.g. "sales@test.com" for user 1002)
  const refIdCol = parentEntitySchema?.table?.id_column
  const refLabelCol = parentEntitySchema?.table?.label_column
  const { data: parentRecordData } = useTable(refTable || '', {
    query: refIdCol && _pv ? `select=${refLabelCol}&${refIdCol}=eq.${_pv}` : '',
    enabled: !!refTable && !!refIdCol && !!refLabelCol && !!_pv,
  })
  const parentRecordLabel = refLabelCol
    ? (parentRecordData?.[0]?.[refLabelCol] as string | undefined)
    : undefined
  const parentRecordPath = refTable && _pv ? `/${module_name}/${refTable}/${_pv}/view` : undefined

  // The navigation helpers and the grid props below are MEMOIZED, and have to
  // be. This component re-renders on every router-state change (it reads
  // `useRouterState()` whole), and the grid builds its columns in a memo keyed
  // on `onEdit`, `onEditModal`, `getRowHref` and `excludeColumns`. Every cell is
  // rendered from a column function, so a new identity for any of them remounted
  // every cell — the row's "..." button included, which dropped keyboard focus
  // mid-interaction and left a closing dialog nothing to return focus to.
  const navigatePreservingSearch = useCallback((opts: Record<string, unknown>) => {
    ;(navigate as any)({ ...opts, search: (prev: Record<string, unknown>) => prev })
  }, [navigate])

  /**
   * Single navigation function for all record interactions.
   * mode 'new'  → create form  (page: /new,       overlay: /create)
   * mode 'open' → view form    (page: /$id/view,  overlay: /$id)
   * mode 'edit' → edit form    (page: /$id/edit,  overlay: /$id/edit)
   */
  const navigateForEditMode = useCallback((mode: 'new' | 'open' | 'edit', record?: RecordType) => {
    if (mode === 'new') {
      if (effectiveEditMode === 'page') {
        // Preserve _pf/_pv so the create form can pre-fill parent field
        navigatePreservingSearch({ to: `${view_name}/new` })
      } else {
        navigatePreservingSearch({ to: `${view_name}/create` })
      }
    } else {
      const id = record ? String(record[idColumn]) : undefined
      if (effectiveEditMode === 'page') {
        navigate({ to: `${view_name}/${id}/${mode === 'edit' ? 'edit' : 'view'}` })
      } else if (mode === 'edit') {
        navigatePreservingSearch({ to: `${view_name}/${id}/edit` })
      } else {
        navigatePreservingSearch({
          to: `${view_name}/$id`,
          params: { id: id! },
        })
      }
    }
  }, [navigate, navigatePreservingSearch, effectiveEditMode, view_name, idColumn])

  const openRecord = useCallback((record: RecordType) => navigateForEditMode('open', record), [navigateForEditMode])
  const editRecord = useCallback((record: RecordType) => navigateForEditMode('edit', record), [navigateForEditMode])

  // Same destinations navigateForEditMode('open') computes, expressed as an href
  // so the record's name in the grid is a real link. A row that only has an
  // onClick is unreachable by keyboard (2.1.1).
  const getRowHref = useCallback(
    (record: RecordType) => {
      const id = String(record[idColumn])
      return effectiveEditMode === 'page' ? `${view_name}/${id}/view` : `${view_name}/${id}`
    },
    [idColumn, effectiveEditMode, view_name],
  )

  const excludeColumns = useMemo(() => {
    const extra = extraExcludeColumns ?? []
    if (!pfColumn) return extra
    return extra.includes(pfColumn) ? extra : [pfColumn, ...extra]
  }, [pfColumn, extraExcludeColumns])

  // Standalone: /module/entity/id/view, /module/entity/id/edit (page mode), or /new
  const standaloneViewMatch = pathname.match(new RegExp(`^${escapedViewName}/([^/]+)/view$`))
  const standaloneEditMatch = pathname.match(new RegExp(`^${escapedViewName}/([^/]+)/edit$`))
  const isStandaloneNew = pathname === `${view_name}/new`
  const isStandalone =
    !!standaloneViewMatch || isStandaloneNew || (effectiveEditMode === 'page' && !!standaloneEditMatch)

  // --- Overlay open-state detection (computed before the early return so the
  // width-capture hooks below run unconditionally — see rules-of-hooks note). ---
  const CREATE_SEGMENT = 'create'
  const isCreateMode = pathname === `${view_name}/${CREATE_SEGMENT}`

  const editMatch = pathname.match(new RegExp(`^${escapedViewName}/([^/]+)/edit$`))
  const viewMatchResult = pathname.match(new RegExp(`^${escapedViewName}/([^/]+)$`))
  // Exclude 'create' from being treated as a record ID
  const viewMatch =
    viewMatchResult && !editMatch && viewMatchResult[1] !== CREATE_SEGMENT
      ? viewMatchResult
      : null

  const isEditMode = !!editMatch
  const recordId = editMatch?.[1] || viewMatch?.[1]
  const isOpen = isCreateMode || !!recordId

  const fieldCount = Object.keys(metadata.properties || {}).length

  // All hooks (useNavigate, useRouter, useRouterState, useCanEditEntity, useRef) must be called
  // unconditionally before any early return to satisfy React's rules of hooks.
  const overlayPostSaveTargetRef = useRef<string | null>(null)

  // Capture the viewport width at the moment the overlay opens and freeze it for the
  // lifetime of that open. We adjust state during render when `isOpen` flips (React's
  // recommended derived-state pattern) rather than reading window.innerWidth live: this
  // re-checks the size on every open with no post-mount flash, and keeps the chosen
  // display mode stable while the form is open even if the window is resized.
  // Lazy initializer handles the deep-link case where the overlay is already open on the
  // first render (e.g. loading /module/entity/25 directly): wasOpen would equal isOpen, so
  // the flip below never fires — without this seed openWidth would stay null.
  const [openWidth, setOpenWidth] = useState<number | null>(() =>
    isOpen && typeof window !== 'undefined' ? window.innerWidth : null
  )
  const [wasOpen, setWasOpen] = useState(isOpen)
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    setOpenWidth(isOpen && typeof window !== 'undefined' ? window.innerWidth : null)
  }

  // Render standalone form (with breadcrumbs, no data table)
  if (isStandalone) {
    const standaloneRecordId = standaloneViewMatch?.[1] || standaloneEditMatch?.[1] || null
    return (
      <StandaloneFormView
        metadata={metadata}
        recordId={standaloneRecordId}
        moduleId={module_name}
        viewName={view_name}
        canEdit={canEdit}
        parentLabel={parentLabel}
        parentPath={parentPath}
        parentRecordLabel={parentRecordLabel}
        parentRecordPath={parentRecordPath}
        onBeforeSubmit={onBeforeSubmit}
        onAfterSubmit={onAfterSubmit}
        createDefaults={createDefaults}
        wantEdit={!!standaloneEditMatch}
      />
    )
  }

  // --- Overlay mode: list + sheet/dialog ---
  // (open-state detection + open-width capture computed above the early return)

  // Determine overlay display mode based on edit_mode from schema metadata.
  // 'auto' (or unset) without children or attachables, and 'sidebar': a sidebar —
  //   wide (two-column) on large screens with many fields, narrow otherwise.
  // 'modal': always use modal.
  // 'page' (and 'auto' with children or attachables): not applicable here (handled
  //   by isStandalone above) — unless an overlay URL is opened directly, which then
  //   shows the sidebar.
  //
  // "Large screen" is the Tailwind `lg` breakpoint (>= 1024px), measured against the
  // viewport width captured when the overlay opened (openWidth).
  const isLargeScreen = (openWidth ?? 0) >= 1024
  const resolveDisplayMode = (): 'modal' | 'sidebar' => {
    if (effectiveEditMode === 'modal') return 'modal'
    return 'sidebar'
  }
  const displayMode = resolveDisplayMode()
  const useModal = displayMode === 'modal'
  // Wide sidebar (~900px) renders the form in two columns via the container-query grid.
  // Only on a large screen, when the form has enough fields to benefit.
  const useWideSidebar = !useModal && isLargeScreen && fieldCount > 10

  const OVERLAY_FORM_ID = 'overlay-record-form'
  const overlayFormMode = recordFormMode(isCreateMode, isEditMode, canEdit)
  // Same rule as the standalone view: nothing to save in view mode, so go.
  const overlayIsViewOnly = overlayFormMode === 'view'
  const overlayActions = !isCreateMode && (children.length > 0 || (overlayIsViewOnly && canEdit && !!recordId)) && (
    <div className="flex gap-2 flex-wrap justify-end">
      <EditRecordButton
        show={overlayIsViewOnly && canEdit && !!recordId}
        onClick={() => recordId && navigateForEditMode('edit', { [idColumn]: recordId })}
      />
      {children.map((child) => (
        <Button
          key={child.id}
          type={overlayIsViewOnly ? 'button' : 'submit'}
          form={overlayIsViewOnly ? undefined : OVERLAY_FORM_ID}
          data-child-id={child.id}
          onClick={
            overlayIsViewOnly && recordId
              ? () => router.history.push(buildChildNavUrl(module_name, child.id, recordId))
              : undefined
          }
        >
          {child.plural_label_parent || child.plural_label}...
        </Button>
      ))}
    </div>
  )

  const handleOverlayBeforeSubmit = (submitter: Element | null) => {
    const childId = submitter instanceof HTMLElement ? submitter.dataset.childId : undefined
    if (childId && recordId) {
      overlayPostSaveTargetRef.current = buildChildNavUrl(module_name, childId, recordId)
    } else {
      overlayPostSaveTargetRef.current = null
    }
    onBeforeSubmit?.(submitter)
  }

  const handleClose = () => {
    const target = overlayPostSaveTargetRef.current
    overlayPostSaveTargetRef.current = null
    if (target) {
      router.history.push(target)
    } else {
      navigatePreservingSearch({ to: view_name })
    }
  }

  // Edit route template for DataTableView (used for keyboard/link navigation)
  const editRoute = effectiveEditMode === 'page'
    ? `${view_name}/$id/view`
    : `${view_name}/$id`

  // The sheet and the dialog show the same heading, so it is computed once.
  // "{label} {key}" is a message rather than a join because the key follows the
  // label only in English — another language may want it first, or separated by
  // something other than a space.
  const overlaySingular = metadata.table?.singular_label || t('Record')
  const overlayTitle = isCreateMode
    ? t('New {label}', { label: overlaySingular })
    : t('{label} {key}', { label: overlaySingular, key: recordId || '' })

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1">
        <EntityBreadcrumb
          moduleId={module_name}
          entityLabel={metadata.table?.plural_label || t('Records')}
          entityPath={view_name}
          parentLabel={parentLabel}
          parentPath={parentPath}
          parentRecordLabel={parentRecordLabel}
          parentRecordPath={parentRecordPath}
        />
        <BookmarkIcon
          url={pathname}
          title={metadata.table?.plural_label || t('Records')}
          label={metadata.table?.plural_label || t('Records')}
        />
      </div>
      {/* 1.4.10 Reflow. `flex-wrap` + `gap`: at a 320px-wide viewport (a laptop
          at 400% zoom) a heading and a ~150px button cannot share one row, and
          without wrapping the button hung 13px past the viewport with no
          scrollable ancestor — unreachable, not merely ugly. Wrapped, it drops
          below the heading and stays inside the page. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">
            {parentRecordLabel && parentRecordPath && (
              <>
                <Link to={parentRecordPath} className="text-muted-foreground font-normal hover:underline">{parentRecordLabel}</Link>
                <span className="text-muted-foreground font-normal mx-2" aria-hidden="true">›</span>
              </>
            )}
            {metadata.table?.plural_label || t('Records')}
          </h1>
          <p className="text-muted-foreground">
            {metadata.table?.description || t('Manage records')}
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => navigateForEditMode('new')}>
            <Plus className="mr-2 h-4 w-4" />
            {/* The model's label goes in as a placeholder, spelled exactly as
                the model spells it — the sentence around it is what changes
                per language, not the noun. */}
            {addLabel ?? t('Add {label}', { label: metadata.table?.singular_label || t('Record') })}
          </Button>
        )}
      </div>

      <DataTableView
        metadata={metadata}
        onRowClick={openRecord}
        onEdit={canEdit ? editRecord : openRecord}
        onEditModal={openRecord}
        getRowHref={getRowHref}
        rowHrefPreservesSearch={effectiveEditMode !== 'page'}
        editRoute={editRoute}
        canEdit={canEdit}
        // The plural label as given. It used to be lowercased, which is wrong
        // in every language that capitalizes nouns and wrong for any label whose
        // own capitalization is deliberate.
        emptyMessage={
          metadata.table?.plural_label
            ? t('No {entity} found', { entity: metadata.table.plural_label })
            : t('No records found')
        }
        emptyIcon={<NamedIcon name={metadata.table?.icon_name || 'square-plus'} className="h-12 w-12 mb-2" />}
        excludeColumns={excludeColumns}
        getRowMenuItems={getRowMenuItems}
        renderDeleteConfirmation={renderDeleteConfirmation}
        resource={resource}
        fetchRows={fetchRows}
      />

      {/* Sheet for viewing/editing record. Wide (~900px, two-column form) on large
          screens with many fields; otherwise the default 540px column. */}
      <Sheet open={isOpen && !useModal} onOpenChange={(open) => !open && handleClose()}>
        <SheetContent
          // NB: the override must carry the same `data-[side=right]:sm:` variant as the
          // base SheetContent class (`data-[side=right]:sm:max-w-sm`). tailwind-merge only
          // dedupes classes with identical modifiers, and the base attribute-scoped class
          // also out-specifies a plain `sm:max-w-*`. A bare `sm:max-w-[900px]` is therefore
          // silently ignored — the sidebar stays pinned at max-w-sm (384px).
          className={`data-[side=right]:w-full border-l-0 ${useWideSidebar ? 'data-[side=right]:sm:max-w-[900px]' : 'data-[side=right]:sm:max-w-[540px]'}`}
          initialFocus={false}
        >
          <SheetHeader>
            <div className="flex items-start justify-between gap-4">
              <SheetTitle>{overlayTitle}</SheetTitle>
              {overlayActions}
            </div>
          </SheetHeader>
          {/* No bottom padding: the sticky form footer (StickyContainer) must sit flush
              with the scroll container's bottom edge. A `pb-*` here would (a) add dead
              space below the action bar and (b) make the pinned position differ from the
              resting position, causing the bar to "jump" up when scrolled to the end. */}
          <div className="flex-1 overflow-y-auto px-6">
            <DataFormPage
              schema={metadata}
              recordId={isCreateMode ? null : recordId}
              onClose={handleClose}
              formMode={overlayFormMode}
              formId={OVERLAY_FORM_ID}
              onBeforeSubmit={handleOverlayBeforeSubmit}
              onAfterSubmit={onAfterSubmit}
              createDefaults={createDefaults}
            />
          </div>
        </SheetContent>
      </Sheet>

      {/* Dialog for viewing/editing a record — only when edit_mode is 'modal'. Field
          count and screen width do not choose it; they only size the sidebar. */}
      <Dialog open={useModal && isOpen} onOpenChange={(open) => !open && handleClose()}>
        {/* pb-0: the form's sticky footer must sit flush with the scroll edge — see the
            StickyContainer note. The dialog's base p-6 bottom padding would otherwise make
            the action bar gap/jump at the scroll end. */}
        <DialogContent className="w-full max-w-[90vw] sm:max-w-[800px] max-h-[90vh] overflow-y-auto pb-0" initialFocus={false}>
          <DialogHeader>
            <div className="flex items-start justify-between gap-4">
              <DialogTitle>{overlayTitle}</DialogTitle>
              {overlayActions}
            </div>
          </DialogHeader>
          <DataFormPage
            schema={metadata}
            recordId={isCreateMode ? null : recordId}
            onClose={handleClose}
            formMode={overlayFormMode}
            formId={OVERLAY_FORM_ID}
            onBeforeSubmit={handleOverlayBeforeSubmit}
            onAfterSubmit={onAfterSubmit}
            createDefaults={createDefaults}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}

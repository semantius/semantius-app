import { Fragment, useState, useEffect, useCallback, useMemo, useContext } from 'react'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { type EntityMetadata, type TableMetadata } from '@/types/metadata'
import { cn } from '@/lib/utils'
import { formatNumberForDisplay, groupsThousands, resolvePrecision } from '@/lib/number-format'
import { resolveControl } from '@/components/form/resolveControl'
import { formatDateForDisplay, isDateFormat } from '@/lib/date-format'
import { fileMetaGridLabel, fileMetaName, parseFileMeta } from '@/lib/fileMeta'
import { isSkippedGridColumn } from '@/lib/gridColumns'
import { isFilterColumn, presetFiltersOf } from '@/lib/filterColumns'
import { fileDownloadTarget } from '@/lib/fileUrl'
import { hrefForFormat } from '@/lib/formatLink'
import { FormatValueLink } from '@/components/FormatValueLink'
import { FileDownloadButton } from '@/components/ui-ext/file-download'
import { enumEntries, enumEntry, enumLabel, useFormattingLocale, useT, type TranslateFn } from '@/i18n'
import { useTable, type FetchTableRows } from '@/hooks/useTable'
import { useUpdateRecord } from '@/hooks/useTableMutations'
import { useConfirmDelete } from '@/hooks/useConfirmDelete'
import { useUserHasPermission } from '@/hooks/useUserPermissions'
import { GRID_PINNING_MIN_WIDTH_REM, useMinWidth } from '@/hooks/use-min-width'
import { ConfirmDeleteDialog } from '@/components/ConfirmDeleteDialog'
import { buildPostgRESTSelect, AUTO_LABEL, hasLabelColumn } from '@/lib/apiClient'
import { parseFiltersFromURL, serializeFiltersForURL } from '@/lib/gridFilters'
import {
  type SortingState,
  type Updater,
  type PaginationState,
} from '@tanstack/react-table'
import {
  DataTableRoot,
  DataTable,
  DataTableHeader,
  DataTableBody,
  DataTableEmptyBody,
  DataTableSkeleton,
  RowDragContext,
  type DataTableReorderEvent,
} from '@/components/niko-table/core'
import { DataTablePagination } from '@/components/niko-table/components/data-table-pagination'
import { DataTableSearchFilter } from '@/components/niko-table/components/data-table-search-filter'
import { DataTableFilterMenu } from '@/components/niko-table/components/data-table-filter-menu'
import { DataTableViewMenu } from '@/components/niko-table/components/data-table-view-menu'
import { DataTableSortMenu } from '@/components/niko-table/components/data-table-sort-menu'
import { DataTableToolbarSection } from '@/components/niko-table/components/data-table-toolbar-section'
import { DataTableColumnHeader } from '@/components/niko-table/components/data-table-column-header'
import { DataTableColumnTitle } from '@/components/niko-table/components/data-table-column-title'
import { DataTableColumnSortMenu } from '@/components/niko-table/components/data-table-column-sort'
import { FILTER_VARIANTS, JOIN_OPERATORS, type FilterVariant } from '@/components/niko-table/lib/constants'
import type { DataTableColumnDef, ExtendedColumnFilter } from '@/components/niko-table/types'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { NamedIcon } from '@/components/ui-ext/named-icon'
import { EnumBadge } from '@/components/ui-ext/enum-value'
import { ColorSwatch } from '@/components/ui-ext/color-picker'
import { PolymorphLabelText } from '@/components/form/PolymorphLabelText'
import { MultiReferenceLabels } from '@/components/form/MultiReferenceLabels'
import { parseReferenceTable, referenceLookupUrl } from '@/lib/referenceTable'
import {
  MoreHorizontal,
  Pencil,
  Eye,
  Trash2,
  GripVertical,
} from 'lucide-react'

type RecordType = Record<string, unknown>

// Drag handle for a reorderable row. Consumes RowDragContext (provided by the
// sortable row, which calls useSortable once) to get the activator ref +
// listeners — no second useSortable here. Rendered as a <button> so the row's
// click handler ignores grabs (it skips clicks inside buttons).
function RowDragHandle() {
  const t = useT()
  const ctx = useContext(RowDragContext)
  if (!ctx) return null
  // Destructured so that only the ref callback is passed to `ref`: react-hooks/refs
  // treats whatever reaches `ref` as a ref, and `ctx.attributes` then counts as a
  // ref read during render.
  const { setActivatorNodeRef, attributes, listeners } = ctx
  return (
    <button
      ref={setActivatorNodeRef}
      type="button"
      aria-label={t('Drag to reorder')}
      className={cn(
        'flex items-center justify-center text-muted-foreground hover:text-foreground',
        'cursor-grab touch-none rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'active:cursor-grabbing',
      )}
      {...attributes}
      {...listeners}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  )
}
type PlainFilter = Omit<ExtendedColumnFilter<RecordType>, 'filterId'>

/**
 * Descriptor for an extra per-row entry appended to the row "..." menu.
 * Declarative (not raw JSX) so DataTableView keeps ownership of the Base-UI
 * DropdownMenuItem wrapping, stopPropagation, icon spacing, and destructive
 * styling — consistent with the built-in Edit/Delete items.
 */
export interface RowMenuItem {
  key: string
  label: string
  icon?: React.ComponentType<{ className?: string }>
  onClick?: (record: RecordType) => void
  disabled?: boolean
  destructive?: boolean
}

/** What `renderDeleteConfirmation` receives: the row and the grid's delete flow. */
export interface DeleteConfirmationProps {
  /** The row being deleted. Never null while the slot renders. */
  record: RecordType
  /** The row's label-column value; `''` when the row has no name of its own. */
  displayName: string
  /** The model's singular label ("Module"). */
  entityType: string
  isOpen: boolean
  setIsOpen: (open: boolean) => void
  isPending: boolean
  error?: Error | null
  /** Runs the grid's mutation, refetch and toast; closes on success, stays open on error. */
  handleConfirm: () => void
  handleCancel: () => void
}

export interface DataTableViewProps {
  metadata: EntityMetadata
  onRowClick?: (record: RecordType) => void
  onEdit?: (record: RecordType) => void
  onEditModal?: (record: RecordType) => void
  editRoute?: string
  /**
   * Href of a record's own page. When supplied, the label column renders a real
   * <Link> instead of plain text.
   *
   * Rows are opened by clicking anywhere on them, which is mouse-only: a <tr>
   * takes no focus, fires no key events, and announces nothing (2.1.1). Rather
   * than bolt `role="button"` onto the row — which would make every cell's
   * content part of one enormous button label — the record's own name becomes
   * the link, which is what it already reads as.
   */
  getRowHref?: (record: RecordType) => string | undefined
  /**
   * Whether that link carries the grid's current search params (page, sort,
   * filters, the _pf/_pv parent filter). Mirrors whichever navigate() the row's
   * click handler uses, so link and click land in the same place.
   */
  rowHrefPreservesSearch?: boolean
  canEdit?: boolean
  emptyMessage?: string
  emptyIcon?: React.ReactNode
  excludeColumns?: string[]
  /** Optional per-row extra "..." menu entries, computed from the row record. */
  getRowMenuItems?: (record: RecordType) => RowMenuItem[]
  /**
   * Replaces the delete confirmation dialog. A fresh element is mounted each time
   * Delete is chosen (keyed per open) and stays mounted through its closing
   * transition, so its local state starts clean on every open with no reset code.
   *
   * Return a component defined at module scope. A component defined inside this
   * function is a new type on every grid render, and React would remount it —
   * back to its first step — whenever the grid re-renders, which includes the
   * refetch on window focus.
   *
   * It must call `handleConfirm` to delete and `handleCancel` to close; the grid
   * keeps the mutation, refetch and toast.
   */
  renderDeleteConfirmation?: (props: DeleteConfirmationProps) => React.ReactNode
  /**
   * Extra PostgREST `select` fragments appended to the schema select (for
   * example `comments_links!inner()`). Used by the attachable panel to keep
   * only rows linked to the parent record.
   */
  extraSelect?: string[]
  /**
   * Extra PostgREST query parameters ANDed with the grid's own filters
   * (for example `comments_links.attached_to=eq.customers%3AALFKI`).
   */
  extraFilters?: string[]
  /**
   * When false, the grid does not read or write URL search params (page, sort,
   * filters, `_pf`/`_pv`). Embeds such as the attachable panel must not steal
   * the host page's query string.
   */
  syncUrl?: boolean
  /** Initial sort, when the default (order_column, else primary key desc) is wrong. */
  initialSorting?: SortingState
  /**
   * Path under the API base to GET instead of the table name. Use `rpc/my_tasks`
   * for a table-valued function that returns this entity's rows. The schema,
   * form and mutations still use the table.
   */
  resource?: string
  /**
   * Replace the GET. Receives the URL useTable would have requested (query
   * string included) and the headers it would have sent. The cache key still
   * follows `resource` (or the table name), so a custom fetch that reads a
   * different path must set `resource` too.
   */
  fetchRows?: FetchTableRows<RecordType>
}

/** JSON Schema `type` unwrapped to a single name (`["integer","null"]` → `"integer"`). */
function schemaType(property: { type?: string | string[] }): string | undefined {
  const type = property.type
  return Array.isArray(type) ? type[0] : type
}

// Helper to map metadata property type to niko-table filter variant
function getFilterVariant(property: {
  type?: string | string[]
  enum?: unknown[]
  reference_table?: string
}): FilterVariant {
  if (property.enum && property.enum.length > 0) return FILTER_VARIANTS.SELECT
  if (property.reference_table) return FILTER_VARIANTS.SELECT
  const type = schemaType(property)
  if (type === 'integer' || type === 'number') return FILTER_VARIANTS.NUMBER
  if (type === 'boolean') return FILTER_VARIANTS.BOOLEAN
  return FILTER_VARIANTS.TEXT
}

/**
 * A figure column — integer/number, not a reference or enum that happens to
 * store a numeric key. Those render a label/badge and stay left-aligned.
 */
function isNumericGridColumn(property: {
  type?: string | string[]
  enum?: unknown[]
  reference_table?: string
}): boolean {
  const type = schemaType(property)
  return (
    (type === 'integer' || type === 'number') &&
    !property.reference_table &&
    !(property.enum && property.enum.length > 0)
  )
}

// Default display width for a property in the grid.
// The buckets come from the registry entry (components/form/controls.ts), the
// same list the form reads. This used to be a second copy, and the two had
// already drifted: the form gave `w` to json/html/jsonata and the grid gave the
// same, but neither knew about jsonlogic, object or array.
function getDefaultWidthForGrid(format?: string): 's' | 'm' | 'w' {
  return resolveControl({ format })?.width ?? 'm'
}

// Returns the width bucket ('s' | 'm' | 'w') for a metadata property.
// Explicit property.width takes precedence; falls back to getDefaultWidthForGrid.
function getWidthBucket(property: { width?: string; format?: string; type?: string | string[] }): 's' | 'm' | 'w' {
  if (property.width === 's' || property.width === 'm' || property.width === 'w') return property.width
  return getDefaultWidthForGrid(property.format)
}

// Fixed pixel widths for sticky-left-pinned columns, keyed by width bucket.
// Unpinned columns stay size-less (natural distribution); pinned columns MUST
// have an explicit width so the sticky offset (column.getStart('left')) matches
// the rendered width and the cell content can be truncated to it — otherwise
// long values overflow into the neighbouring column.
const PINNED_WIDTH_PX: Record<'s' | 'm' | 'w', number> = { s: 100, m: 220, w: 340 }

// Unpinned numeric columns shrink to content and never grow past this. 10rem
// fits a grouped 10-digit figure or a short heading ("Max guests") without
// letting a `w-full` table stretch Id/count columns across the page.
const NUMERIC_COL_MAX_PX = 160

// File-name columns use the same cap as a numeric column: about as wide as a
// formatted date-time ("11/29/2026, 10:24 AM"), so a long download name cannot
// push every later column off the page. Cell text is also cut to 15 characters.
const FILE_COL_MAX_PX = NUMERIC_COL_MAX_PX

// Convert one ExtendedColumnFilter to one or more PostgREST AND query parameters.
// Returns an array because 'between' requires two parameters.
function filterToPostgRESTParams(filter: PlainFilter): string[] {
  const col = filter.id as string
  const val = filter.value
  const op = filter.operator

  if (
    (val === undefined || val === null || val === '' ||
      (Array.isArray(val) && val.length === 0)) &&
    op !== 'empty' && op !== 'not.empty'
  ) return []

  const strVal = Array.isArray(val) ? (val[0] ?? '') : (val ?? '')

  switch (op) {
    case 'ilike': return [`${col}=ilike.*${strVal}*`]
    case 'not.ilike': return [`${col}=not.ilike.*${strVal}*`]
    case 'eq': return strVal !== '' ? [`${col}=eq.${strVal}`] : []
    case 'neq': return strVal !== '' ? [`${col}=neq.${strVal}`] : []
    case 'in': {
      const vals = (Array.isArray(val) ? val : String(val).split(',')).filter(v => v !== '')
      return vals.length > 0 ? [`${col}=in.(${vals.join(',')})`] : []
    }
    case 'not.in': {
      const vals = (Array.isArray(val) ? val : String(val).split(',')).filter(v => v !== '')
      return vals.length > 0 ? [`${col}=not.in.(${vals.join(',')})`] : []
    }
    case 'empty': return [`${col}=is.null`]
    case 'not.empty': return [`${col}=not.is.null`]
    case 'lt': return strVal !== '' ? [`${col}=lt.${strVal}`] : []
    case 'lte': return strVal !== '' ? [`${col}=lte.${strVal}`] : []
    case 'gt': return strVal !== '' ? [`${col}=gt.${strVal}`] : []
    case 'gte': return strVal !== '' ? [`${col}=gte.${strVal}`] : []
    case 'between': {
      const arr = Array.isArray(val) ? val : []
      const result: string[] = []
      if (arr[0] !== undefined && arr[0] !== '') result.push(`${col}=gte.${arr[0]}`)
      if (arr[1] !== undefined && arr[1] !== '') result.push(`${col}=lte.${arr[1]}`)
      return result
    }
    default: return []
  }
}

// Convert one filter to PostgREST dot-notation (for use inside or=(...))
function filterToORCondition(filter: PlainFilter): string | null {
  const col = filter.id as string
  const val = filter.value
  const op = filter.operator

  if (
    (val === undefined || val === null || val === '' ||
      (Array.isArray(val) && val.length === 0)) &&
    op !== 'empty' && op !== 'not.empty'
  ) return null

  const strVal = Array.isArray(val) ? (val[0] ?? '') : (val ?? '')

  switch (op) {
    case 'ilike': return `${col}.ilike.*${strVal}*`
    case 'not.ilike': return `${col}.not.ilike.*${strVal}*`
    case 'eq': return strVal !== '' ? `${col}.eq.${strVal}` : null
    case 'neq': return strVal !== '' ? `${col}.neq.${strVal}` : null
    case 'in': {
      const vals = (Array.isArray(val) ? val : String(val).split(',')).filter(v => v !== '')
      return vals.length > 0 ? `${col}.in.(${vals.join(',')})` : null
    }
    case 'lt': return strVal !== '' ? `${col}.lt.${strVal}` : null
    case 'lte': return strVal !== '' ? `${col}.lte.${strVal}` : null
    case 'gt': return strVal !== '' ? `${col}.gt.${strVal}` : null
    case 'gte': return strVal !== '' ? `${col}.gte.${strVal}` : null
    case 'empty': return `${col}.is.null`
    case 'not.empty': return `${col}.not.is.null`
    default: return null
  }
}



/**
 * The label column's cell. Renders the record's name as a real <Link> when the
 * caller supplies an href, and as plain text otherwise (the grid is also used
 * where rows do not open anything).
 *
 * This is what makes a row reachable without a mouse. The row's own onClick stays
 * — it is a convenience, and `DataTableBodyRow` already ignores clicks that land
 * on an <a>, so the two never both fire.
 */
function RecordLabelCell({
  href,
  preserveSearch,
  text,
  className,
  style,
  title,
}: {
  href?: string
  preserveSearch?: boolean
  text: string
  className?: string
  style?: React.CSSProperties
  title?: string
}) {
  if (!href) {
    return <div className={className} style={style} title={title}>{text}</div>
  }
  // A record link, not an external URL: no underline, including on hover.
  // The row's name is the keyboard path into the record (2.1.1); looking like
  // a web link made company name read as something that opens outside the app.
  return (
    <Link
      to={href}
      search={preserveSearch ? (prev) => prev : undefined}
      className={cn(className, 'block rounded-sm no-underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring')}
      style={style}
      title={title}
      onClick={(e) => e.stopPropagation()}
    >
      {text}
    </Link>
  )
}

export function DataTableView({
  metadata,
  onRowClick,
  onEdit,
  onEditModal,
  editRoute,
  getRowHref,
  rowHrefPreservesSearch,
  canEdit = true,
  emptyMessage,
  emptyIcon: _emptyIcon,
  excludeColumns = [],
  getRowMenuItems,
  renderDeleteConfirmation,
  extraSelect,
  extraFilters,
  syncUrl = true,
  initialSorting,
  resource,
  fetchRows,
}: DataTableViewProps) {
  const tableMetadata = metadata.table as TableMetadata | undefined

  if (!tableMetadata) throw new Error('DataTableView requires metadata.table to be defined')
  if (!tableMetadata.table_name) throw new Error('DataTableView requires metadata.table.table_name to be defined')
  if (!tableMetadata.id_column) throw new Error('DataTableView requires metadata.table.id_column to be defined')
  if (!tableMetadata.label_column) throw new Error('DataTableView requires metadata.table.label_column to be defined')

  const t = useT()
  // The FORMATTING locale drives every Intl call; the catalog language never
  // does. They are separate preferences (see src/i18n).
  const formattingLocale = useFormattingLocale()

  const tableName = tableMetadata.table_name
  const primaryKeyColumn = tableMetadata.id_column
  // Column pinning is keyed on `lg:`, not on the mobile breakpoint — see the hook.
  const canPin = useMinWidth(GRID_PINNING_MIN_WIDTH_REM)
  const displayColumn = tableMetadata.label_column
  // When the schema declares an order_column, the grid is sorted by it (asc) and
  // rows can be drag-reordered. The column may not exist in `properties`, so it
  // is appended to the query select/order explicitly below.
  const orderColumn = tableMetadata.order_column || ''

  // Default ordering: by the order_column (handled in the query as an appended
  // order term, so sorting state stays empty), else newest-first by primary key.
  const defaultSorting = (): SortingState =>
    initialSorting ?? (orderColumn ? [] : [{ id: primaryKeyColumn, desc: true }])

  // --- URL search params (read-only, truth comes from our state) ---
  const searchParams = useSearch({
    strict: false,
    select: (search) => ({
      page: (search as { page?: number }).page,
      pageSize: (search as { pageSize?: number }).pageSize,
      sortBy: (search as { sortBy?: string }).sortBy,
      sortOrder: (search as { sortOrder?: 'asc' | 'desc' }).sortOrder,
      search: (search as { search?: string }).search,
      filters: (search as { filters?: string }).filters,
      _pf: (search as { _pf?: string })._pf,
      _pv: (search as { _pv?: string })._pv,
    }),
    structuralSharing: true,
  })

  const navigate = useNavigate()

  const getDefaultPageSize = () => {
    const h = window.innerHeight
    if (h > 1330) return 20
    if (h > 1070) return 15
    return 10
  }

  // --- Controlled state: all owned here, synced to URL ---
  const [pagination, setPaginationState] = useState<PaginationState>(() => ({
    pageIndex: syncUrl && searchParams.page ? searchParams.page - 1 : 0,
    pageSize: (syncUrl && searchParams.pageSize) || getDefaultPageSize(),
  }))

  const [sorting, setSortingState] = useState<SortingState>(() => {
    if (!syncUrl) return defaultSorting()
    const col = searchParams.sortBy
    const exists = col && metadata.properties?.[col]
    return exists
      ? [{ id: col, desc: searchParams.sortOrder === 'desc' }]
      : defaultSorting()
  })

  // extFilters = all niko-table filter rows (AND + OR), server-side, in URL
  const [extFilters, setExtFilters] = useState<ExtendedColumnFilter<RecordType>[]>(
    () => (syncUrl ? parseFiltersFromURL(searchParams.filters) : []) as ExtendedColumnFilter<RecordType>[]
  )

  // searchText = global search box, server-side (or= ilike across text cols), in URL
  const [searchText, setSearchText] = useState<string>(syncUrl ? (searchParams.search || '') : '')

  // Reset state when the underlying table changes (navigation between routes)
  useEffect(() => {
    setPaginationState({
      pageIndex: syncUrl && searchParams.page ? searchParams.page - 1 : 0,
      pageSize: (syncUrl && searchParams.pageSize) || getDefaultPageSize(),
    })
    const col = syncUrl ? searchParams.sortBy : undefined
    const exists = col && metadata.properties?.[col]
    setSortingState(
      exists
        ? [{ id: col, desc: searchParams.sortOrder === 'desc' }]
        : defaultSorting()
    )
    setExtFilters(syncUrl ? parseFiltersFromURL(searchParams.filters) as ExtendedColumnFilter<RecordType>[] : [])
    setSearchText(syncUrl ? (searchParams.search || '') : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableName])

  // --- Sync ALL state to URL whenever any piece changes ---
  useEffect(() => {
    if (!syncUrl) return
    const targetPage = pagination.pageIndex + 1
    const targetPageSize = pagination.pageSize
    const targetSortBy = sorting[0]?.id
    const targetSortOrder = sorting[0]?.desc ? 'desc' : 'asc'
    const targetSearch = searchText || undefined
    const targetFilters = serializeFiltersForURL(extFilters)

    const currentPage = searchParams.page || 1
    const currentPageSize = searchParams.pageSize || 10
    const currentSortBy = searchParams.sortBy
    const currentSortOrder = searchParams.sortOrder || 'asc'
    const currentSearch = searchParams.search
    const currentFilters = searchParams.filters

    if (
      currentPage === targetPage &&
      currentPageSize === targetPageSize &&
      currentSortBy === targetSortBy &&
      currentSortOrder === targetSortOrder &&
      currentSearch === targetSearch &&
      currentFilters === targetFilters
    ) return

    navigate({
      search: (prev: unknown) => ({
        ...(prev as object),
        page: targetPage,
        pageSize: targetPageSize,
        ...(targetSortBy ? { sortBy: targetSortBy, sortOrder: targetSortOrder } : { sortBy: undefined, sortOrder: undefined }),
        ...(targetSearch ? { search: targetSearch } : { search: undefined }),
        ...(targetFilters ? { filters: targetFilters } : { filters: undefined }),
      }),
      replace: true,
      resetScroll: false,
    } as Parameters<typeof navigate>[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagination.pageIndex, pagination.pageSize, sorting, searchText, extFilters])

  // Column the active parent filter (_pf/_pv) pins to a single value, if any.
  // Rows are then constant in that column, so a sort on it does NOT change their
  // order — the appended order_column.asc still governs (e.g. fields filtered to
  // one table_name, sorted by table_name).
  const parentFilterColumn = useMemo(() => {
    if (!syncUrl) return ''
    const pf = searchParams._pf
    const pv = searchParams._pv
    if (!pf || pv === undefined || pv === '') return ''
    const dot = pf.indexOf('.')
    return dot >= 0 ? pf.slice(dot + 1) : pf
  }, [searchParams._pf, searchParams._pv, syncUrl])

  // Drag reordering needs the rows to actually be in order_column order. That holds
  // when there is no sort, or every sort column is the order_column itself or the
  // constant parent-filter column. Any OTHER column sort reorders the rows away
  // from order_column, so DnD is disabled then. (`every` is true for an empty sort.)
  const dndEnabled =
    !!orderColumn &&
    sorting.every(s => s.id === orderColumn || s.id === parentFilterColumn)

  // --- Build the PostgREST query (every state change triggers a new API call) ---
  const query = useMemo(() => {
    const params: string[] = []

    // The order_column may not be part of the schema properties, so append it to
    // the select explicitly (the grid reads it back when reordering).
    let selectClause = buildPostgRESTSelect(metadata)
    if (orderColumn && !selectClause.split(',').includes(orderColumn)) {
      selectClause += `,${orderColumn}`
    }
    if (extraSelect && extraSelect.length > 0) {
      selectClause = [selectClause, ...extraSelect].join(',')
    }
    params.push(`select=${selectClause}`)
    params.push(`limit=${pagination.pageSize}`)
    params.push(`offset=${pagination.pageIndex * pagination.pageSize}`)

    // Order: user-chosen sort first (if any), then the order_column.asc as the
    // saved/tiebreaker order so reordered rows come back in their persisted order.
    const orderParts: string[] = []
    if (sorting.length > 0) {
      orderParts.push(...sorting.map(s => `${s.id}.${s.desc ? 'desc' : 'asc'}`))
    }
    if (orderColumn && !sorting.some(s => s.id === orderColumn)) {
      orderParts.push(`${orderColumn}.asc`)
    }
    if (orderParts.length > 0) {
      params.push(`order=${orderParts.join(',')}`)
    }

    // AND filters from filter menu
    const andFilters = extFilters.filter(
      f => !f.joinOperator || f.joinOperator === JOIN_OPERATORS.AND
    )
    for (const f of andFilters) {
      params.push(...filterToPostgRESTParams(f))
    }

    // OR filters from filter menu → PostgREST or=(...)
    const orFilters = extFilters.filter(f => f.joinOperator === JOIN_OPERATORS.OR)
    if (orFilters.length > 0) {
      const conditions = orFilters.map(filterToORCondition).filter(Boolean) as string[]
      if (conditions.length > 0) params.push(`or=(${conditions.join(',')})`)
    }

    if (extraFilters && extraFilters.length > 0) {
      params.push(...extraFilters)
    }

    // Parent filter from _pf/_pv URL params (independent of filter menu)
    // _pf format: "{tableName}.{columnName}" — extract the column name after the dot
    const pf = syncUrl ? searchParams._pf : undefined
    const pv = syncUrl ? searchParams._pv : undefined
    if (pf && pv !== undefined && pv !== '') {
      const dotIndex = pf.indexOf('.')
      const parentColumn = dotIndex >= 0 ? pf.slice(dotIndex + 1) : pf
      if (parentColumn) {
        params.push(`${parentColumn}=eq.${pv}`)
      }
    }

    // Global search box → wfts (full-text search) on search_vector column
    const trimmedSearch = searchText.trim()
    if (trimmedSearch) {
      params.push(`search_vector=wfts(simple).${encodeURIComponent(trimmedSearch)}`)
    }

    return params.join('&')
  }, [pagination.pageIndex, pagination.pageSize, sorting, extFilters, searchText, metadata, orderColumn, searchParams._pf, searchParams._pv, extraSelect, extraFilters, syncUrl])

  const { data, totalCount, isLoading, error, refetch } = useTable<RecordType>(tableName, {
    query,
    count: true,
    placeholderData: (prev) => prev,
    resource,
    fetchRows,
  })

  if (error) throw error

  const totalPages = totalCount ? Math.ceil(totalCount / pagination.pageSize) : undefined

  // --- Permissions ---
  const hasEditPermission = useUserHasPermission(tableMetadata?.edit_permission || '')
  const effectiveCanEdit = canEdit && (tableMetadata?.edit_permission ? hasEditPermission : true)

  const deleteConfirm = useConfirmDelete(tableName, refetch, primaryKeyColumn, tableMetadata?.singular_label)
  // The columns memo depends on this one stable function, never on the whole
  // `deleteConfirm` object, which is new every render: rebuilding the columns
  // remounts every cell (see useConfirmDelete).
  const { showConfirmation } = deleteConfirm

  const updateOrder = useUpdateRecord<RecordType>(tableName, primaryKeyColumn)

  // Optimistic ordering applied immediately on drop so the UI doesn't wait for
  // the PATCH round-trip. Held until the server data actually reflects the new
  // order (see reconcile effect below) — NOT cleared on a fixed refetch, because
  // the data API has brief read-after-write lag and an immediate refetch can
  // return the pre-PATCH order, which would make the row snap back.
  const [optimisticData, setOptimisticData] = useState<RecordType[] | null>(null)

  // A drag reorder reuses the page's existing set of order_column values,
  // reassigning them to rows in their new visual order. Because the value SET is
  // unchanged, there are never collisions with other pages and the increment-of-10
  // gaps are preserved. Only rows whose value actually changed are PATCHed.
  const handleReorder = useCallback(
    async ({ orderedRows }: DataTableReorderEvent<RecordType>) => {
      if (!orderColumn) return

      const existingValues = orderedRows
        .map(r => r[orderColumn])
        .filter((v): v is number => typeof v === 'number')

      // Reuse existing values when every row has one; otherwise fall back to a
      // clean 10,20,30,… numbering for this page.
      const targetValues =
        existingValues.length === orderedRows.length
          ? [...existingValues].sort((a, b) => a - b)
          : orderedRows.map((_, i) => (i + 1) * 10)

      const recomputed = orderedRows.map((r, i) => ({
        ...r,
        [orderColumn]: targetValues[i],
      }))
      setOptimisticData(recomputed)

      const updates = orderedRows
        .map((r, i) => ({ row: r, value: targetValues[i] }))
        .filter(u => u.row[orderColumn] !== u.value)

      try {
        await Promise.all(
          updates.map(u =>
            updateOrder.mutateAsync({
              [primaryKeyColumn]: u.row[primaryKeyColumn],
              [orderColumn]: u.value,
            })
          )
        )
        // Nudge a refetch; the reconcile effect drops the optimistic layer once
        // the server returns rows in the new order (it may take an extra refetch
        // due to read-after-write lag — until then the optimistic order stands).
        refetch()
      } catch {
        // Persist failed — revert to whatever the server currently has.
        setOptimisticData(null)
      }
    },
    [orderColumn, primaryKeyColumn, updateOrder, refetch]
  )

  // Any deliberate query change (page/sort/filter/search) must show server data,
  // never a held reorder overlay — drop it whenever the query changes.
  useEffect(() => {
    setOptimisticData(null)
  }, [query])

  // Reconcile the optimistic order with server data. Clear the overlay when the
  // server's row id order matches the optimistic order (the PATCH is now visible),
  // or when membership changed elsewhere (add/delete) so the server should win.
  useEffect(() => {
    if (!optimisticData || !data) return
    const optIds = optimisticData.map(r => String(r[primaryKeyColumn]))
    const dataIds = data.map(r => String(r[primaryKeyColumn]))
    const sameSet =
      optIds.length === dataIds.length &&
      [...optIds].sort().join(' ') === [...dataIds].sort().join(' ')
    if (!sameSet || optIds.join(' ') === dataIds.join(' ')) {
      setOptimisticData(null)
    }
  }, [data, optimisticData, primaryKeyColumn])

  // --- Pagination change: from niko-table pagination component ---
  const handlePaginationChange = useCallback(
    (updater: Updater<PaginationState>) => {
      setPaginationState(prev =>
        typeof updater === 'function' ? updater(prev) : updater
      )
    },
    []
  )

  // --- Sorting change: resets to page 0 ---
  const handleSortingChange = useCallback(
    (updater: Updater<SortingState>) => {
      setSortingState(prev => {
        const next = typeof updater === 'function' ? updater(prev) : updater
        setPaginationState(p => ({ ...p, pageIndex: 0 }))
        return next
      })
    },
    []
  )

  const presetFilters = useMemo(
    () => presetFiltersOf(metadata.properties).filter(preset => !excludeColumns.includes(preset.id)),
    [metadata.properties, excludeColumns],
  )

  // --- Controlled filter change from DataTableFilterMenu ---
  const handleFiltersChange = useCallback(
    (filters: ExtendedColumnFilter<RecordType>[] | null) => {
      setExtFilters(filters ?? [])
      setPaginationState(p => ({ ...p, pageIndex: 0 }))
    },
    []
  )

  // --- Controlled search change from DataTableSearchFilter ---
  const handleSearchChange = useCallback((value: string) => {
    setSearchText(value)
    setPaginationState(p => ({ ...p, pageIndex: 0 }))
  }, [])

  // Sticky-left pinning target: the entity's label column (and any column to its
  // left) — but only when the label sits in grid position 1 or 2. Keeps the row's
  // human identifier visible while a wide table scrolls horizontally. Computed
  // from metadata (same skip rules as the column build) so it is available while
  // building the columns, where pinned columns need an explicit size + truncation.
  const leftPinnedKeys = useMemo(() => {
    // No sticky columns below `lg:`. The pinned set is sized in absolute pixels
    // (PINNED_WIDTH_PX), so on a 390px viewport it takes 320 of the grid's 343
    // available px, and at 768px still 370 of 480: every other column is then
    // permanently underneath it, and a focused header or cell control in one of
    // them cannot be scrolled clear (2.4.11 — measured at both widths, not
    // theorized; see GRID_PINNING_MIN_WIDTH_REM). Horizontal scrolling with no
    // sticky overlay is the usable behavior there.
    if (!canPin) return [] as string[]
    if (!metadata.properties) return [] as string[]
    const keys: string[] = []
    for (const [key, property] of Object.entries(metadata.properties)) {
      if (excludeColumns.includes(key)) continue
      if (isSkippedGridColumn(key)) continue
      if (property.ctype === 'fk_label' || property.ctype === '_label') continue
      if (isFilterColumn(property)) continue
      if (key.includes('[[Prototype]]')) continue
      keys.push(key)
    }
    const labelIndex = keys.indexOf(displayColumn)
    return labelIndex === 0 || labelIndex === 1 ? keys.slice(0, labelIndex + 1) : []
  }, [metadata.properties, excludeColumns, displayColumn, canPin])

  // --- Column definitions from metadata ---
  const columns = useMemo((): DataTableColumnDef<RecordType>[] => {
    const cols: DataTableColumnDef<RecordType>[] = []
    if (!metadata.properties) return cols

    for (const [key, property] of Object.entries(metadata.properties)) {
      if (excludeColumns.includes(key)) continue
      if (isSkippedGridColumn(key)) continue
      // Synthetic label companions (get_schema emits fk_label/_label as properties).
      // The owning reference column renders the label, so these must not become
      // their own columns — otherwise each reference shows twice, and the companion
      // column renders the embedded object as "[object Object]".
      if (property.ctype === 'fk_label' || property.ctype === '_label') continue
      // Predefined filters are offered on the filter menu's Select tab instead.
      if (isFilterColumn(property)) continue
      if (key.includes('[[Prototype]]')) continue

      // Rich-text and structured-data fields are too large to be useful in a
      // grid cell. Which ones those are is `gridColumn` on the registry entry,
      // so the grid and the skeleton below it cannot disagree. Markdown is a
      // catalog format and is hidden here the same way html is.
      if (resolveControl({ format: property.format })?.gridColumn === false) continue

      const variant = getFilterVariant(property)
      // Numeric columns are right-aligned (cells via text-right below, header via
      // justify-end + a text-right title) so the heading lines up with the figures.
      // Reference (FK) and enum columns have a numeric underlying type but render a
      // left-aligned label/badge in the cell — they must NOT get a right-aligned
      // heading.
      const isNumeric = isNumericGridColumn(property)
      const isFile = property.format === 'file'
      const columnTitle = property.title || key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

      // The filter's VALUE stays the raw enum value the database holds; only
      // the label is translated, so a filter built in German still queries the
      // same rows. `enum_labels` is filled by localizeMetadata at the route.
      // Entries may be `{ value, label }` pairs from `get_schema` — never pass
      // the raw entry to `enumLabel` or into the filter value.
      const enumValues = enumEntries(property.enum)
      const options = enumValues.length > 0
        ? enumValues.map(({ value }) => ({ label: enumLabel(property, value), value }))
        : undefined

      // Sticky-left-pinned columns get a fixed width and always truncate so their
      // content cannot overflow into the next (scrolling) column. Unpinned 'w'
      // columns truncate at a 400px max-width; everything else flows naturally.
      const isPinned = leftPinnedKeys.includes(key)
      const pinnedSize = isPinned ? PINNED_WIDTH_PX[getWidthBucket(property)] : undefined
      const isTruncating = getWidthBucket(property) === 'w'
      const truncateClasses =
        isPinned || isTruncating ? 'whitespace-nowrap overflow-hidden text-ellipsis' : undefined
      // Cap the inner content at the column width (minus cell padding) so the
      // ellipsis lands inside the pinned column rather than under its neighbour.
      const truncateStyle: React.CSSProperties | undefined = isPinned
        ? { maxWidth: pinnedSize! - 24 }
        : isTruncating
          ? { maxWidth: 400 }
          : undefined
      const showTitle = isPinned || isTruncating

      cols.push({
        accessorKey: key,
        // Pinned columns need an explicit width (sticky offsets depend on it);
        // unpinned columns stay size-less so the table distributes widths
        // naturally. The actions column retains size:50 to stay compact.
        ...(pinnedSize ? { size: pinnedSize } : {}),
        enableColumnFilter: true,
        meta: {
          label: columnTitle,
          variant,
          ...(options ? { options } : {}),
          ...(isNumeric ? { align: 'end' as const, maxWidth: NUMERIC_COL_MAX_PX } : {}),
          ...(isFile && !isPinned ? { maxWidth: FILE_COL_MAX_PX } : {}),
        },
        header: ({ column }) => {
          // Show the sort control only when the column is actually sorted — no hover-reveal
          // arrow — consistently for EVERY column format. Titles stay click-to-sort. Numeric
          // columns right-align (so unsorted captions sit flush against the figures); when a
          // numeric column is sorted, a tight (size-5) arrow shows to the right of the caption.
          const showSort = Boolean(column.getIsSorted())
          return (
            <DataTableColumnHeader className={isNumeric ? 'justify-end gap-0.5' : 'justify-start'}>
              <DataTableColumnTitle className={isNumeric ? 'text-right' : undefined}>
                {columnTitle}
              </DataTableColumnTitle>
              {showSort && <DataTableColumnSortMenu className={isNumeric ? 'size-6' : undefined} />}
            </DataTableColumnHeader>
          )
        },
        cell: ({ row }) => {
          const value = row.original[key]

          if (property.format === 'reference-polymorph') {
            return (
              <PolymorphLabelText
                value={value}
                className={truncateClasses}
                style={truncateStyle}
                showTitle={showTitle}
              />
            )
          }

          if (property.format === 'multi-reference') {
            const parsed = parseReferenceTable(property.reference_table_name)
            const idCol = property.reference_table_id_column
            const labelCol = property.reference_table_label_column
            const idUrl = parsed?.table && idCol ? referenceLookupUrl(parsed.table, idCol) : undefined
            return (
              <MultiReferenceLabels
                value={value}
                idUrl={idUrl}
                getRecordId={idCol ? `\${${idCol}}` : ((row) => String(row))}
                renderItem={labelCol ? `\${${labelCol}}` : ((row) => String(row))}
                className={truncateClasses}
                style={truncateStyle}
                showTitle={showTitle}
              />
            )
          }

          // Same test as the query: only a reference or parent field has a
          // `_label` column to show. Any other format falls through to the
          // plain cell below.
          if (hasLabelColumn(property)) {
            const labelKey = `${key}_label`
            if (AUTO_LABEL) {
              // DB-generated _label column already holds the label string.
              const labelValue = row.original[labelKey]
              const text = String(labelValue || value || '-')
              return <div className={truncateClasses} style={truncateStyle} title={showTitle ? text : undefined}>{text}</div>
            }
            const embedded = row.original[labelKey] as Record<string, unknown> | undefined
            if (embedded && typeof embedded === 'object' && !Array.isArray(embedded)) {
              const labelValue = embedded[property.reference_table_label_column]
              const text = String(labelValue || value || '-')
              return <div className={truncateClasses} style={truncateStyle} title={showTitle ? text : undefined}>{text}</div>
            }
            const text = String(value || '-')
            return <div className={truncateClasses} style={truncateStyle} title={showTitle ? text : undefined}>{text}</div>
          }

          if (schemaType(property) === 'boolean') {
            return <Badge variant={value ? 'default' : 'secondary'}>{value ? t('Yes') : t('No')}</Badge>
          }

          if (property.enum && Array.isArray(property.enum)) {
            // The variant keeps comparing the RAW value — it is data, and a
            // translated badge must not change color with the language. Only
            // the displayed text goes through the label override.
            // The label is the enum entry's label, or the raw value when no
            // entry matches. '' goes through the same lookup, since an enum
            // may label it (fields.ctype calls it "Regular field"). An empty
            // label leaves the cell empty: a pill around nothing reads as a
            // value.
            // A schema `color` paints the badge background and wins over these
            // fallbacks; `icon` sits to the left of the label.
            const sv = String(value || '')
            const entry = enumEntry(property, sv)
            const label = enumLabel(property, sv)
            if (!label) return null
            return (
              <EnumBadge
                icon={entry?.icon}
                color={entry?.color}
                label={label}
                variant={sv === 'active' ? 'default' : sv === 'inactive' ? 'secondary' : 'outline'}
              />
            )
          }

          if (isNumeric) {
            const precision = resolvePrecision(property)
            // Locale-aware number formatting (see lib/number-format.ts). Integer
            // formats have no thousands grouping; the id column never does either
            // (a grouped id like "1,002" reads wrong).
            return (
              <div className="w-full text-right tabular-nums">
                {formatNumberForDisplay(value, precision, {
                  locale: formattingLocale,
                  grouping: key !== primaryKeyColumn && groupsThousands(property),
                })}
              </div>
            )
          }

          if (isDateFormat(property.format)) {
            const text = formatDateForDisplay(value, property.format, { locale: formattingLocale }) || '-'
            return <div className={truncateClasses} style={truncateStyle} title={showTitle ? text : undefined}>{text}</div>
          }

          if (property.format === 'icon') {
            const iconName = typeof value === 'string' ? value.trim() : ''
            if (!iconName) {
              return <div className={truncateClasses} style={truncateStyle}>-</div>
            }
            return (
              <div className="flex items-center" title={iconName}>
                <NamedIcon name={iconName} className="size-4" aria-hidden="true" />
                <span className="sr-only">{iconName}</span>
              </div>
            )
          }

          if (property.format === 'color') {
            const colorValue = typeof value === 'string' ? value.trim() : ''
            if (!colorValue) {
              return <div className={truncateClasses} style={truncateStyle}>-</div>
            }
            return (
              <div className="flex items-center" title={colorValue}>
                <ColorSwatch color={colorValue} />
                <span className="sr-only">{colorValue}</span>
              </div>
            )
          }

          if (property.format === 'file') {
            const meta = parseFileMeta(value)
            const full = fileMetaName(meta)
            const text = full ? fileMetaGridLabel(full) : '-'
            const downloadable = Boolean(meta && fileDownloadTarget(meta))
            return (
              <div
                className="flex items-center gap-1 whitespace-nowrap overflow-hidden"
                style={truncateStyle ?? { maxWidth: FILE_COL_MAX_PX - 24 }}
                title={full || undefined}
              >
                {downloadable && meta && <FileDownloadButton meta={meta} />}
                <span className="min-w-0 truncate">{text}</span>
              </div>
            )
          }

          const text = String(value ?? '-')
          // Email and URL: the value text is the link (underline on hover).
          // The rest of the cell still opens the record — only the text
          // navigates out. Company name is not one of these formats, so it
          // stays a record link without looking like an external URL.
          const formatHref = hrefForFormat(property.format, value)
          if (formatHref && value != null && String(value) !== '') {
            return (
              <div className={truncateClasses} style={truncateStyle} title={showTitle ? text : undefined}>
                <FormatValueLink href={formatHref}>{text}</FormatValueLink>
              </div>
            )
          }
          if (key === displayColumn) {
            return (
              <RecordLabelCell
                href={getRowHref?.(row.original)}
                preserveSearch={rowHrefPreservesSearch}
                text={text}
                className={truncateClasses}
                style={truncateStyle}
                title={showTitle ? text : undefined}
              />
            )
          }
          return <div className={truncateClasses} style={truncateStyle} title={showTitle ? text : undefined}>{text}</div>
        },
      })
    }

    // Actions column
    const dataColumnCount = cols.length
    const showRecordIdentifier = dataColumnCount > 4
    cols.push({
      id: 'actions',
      header: '',
      size: 50,
      enableHiding: false,
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }) => {
        const recordId = row.original[primaryKeyColumn]
        const displayValue = row.original[displayColumn]
        const record = row.original
        const handleOpenRecord = (e: React.MouseEvent) => {
          e.stopPropagation()
            ; (onEdit || onEditModal)?.(record)
        }
        const hasOpenHandler = !!(onEdit || onEditModal)
        const extraItems = getRowMenuItems?.(record) ?? []
        return (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  className="h-8 w-8 p-0"
                  onClick={e => e.stopPropagation()}
                />
              }
            >
              <span className="sr-only">{t('Open menu')}</span>
              <MoreHorizontal className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48" sideOffset={5}>
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('Actions')}
                  {showRecordIdentifier && displayValue != null && String(displayValue) !== '' && (
                    <div className="text-xs font-medium text-foreground mt-0.5 truncate">
                      {String(displayValue)}
                    </div>
                  )}
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              {hasOpenHandler && (
                <DropdownMenuItem onClick={handleOpenRecord}>
                  {effectiveCanEdit ? (
                    <>
                      <Pencil className="mr-2 h-4 w-4" />
                      {t('Edit')}
                    </>
                  ) : (
                    <>
                      <Eye className="mr-2 h-4 w-4" />
                      {t('View')}
                    </>
                  )}
                </DropdownMenuItem>
              )}
              {extraItems.length > 0 && hasOpenHandler && <DropdownMenuSeparator />}
              {extraItems.map((item) => {
                const Icon = item.icon
                return (
                  <DropdownMenuItem
                    key={item.key}
                    disabled={item.disabled}
                    className={item.destructive ? 'text-destructive focus:text-destructive focus:bg-destructive/10' : undefined}
                    onClick={e => {
                      e.stopPropagation()
                      item.onClick?.(record)
                    }}
                  >
                    {Icon && <Icon className="mr-2 h-4 w-4" />}
                    {item.label}
                  </DropdownMenuItem>
                )
              })}
              {effectiveCanEdit && (hasOpenHandler || extraItems.length > 0) && <DropdownMenuSeparator />}
              {effectiveCanEdit && (
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                  onClick={e => {
                    e.stopPropagation()
                    showConfirmation(
                      recordId as string | number,
                      // Empty, not a stand-in phrase: ConfirmDeleteDialog and
                      // the delete toast each have their own sentence for a
                      // record with no name, because "this record" pushed into
                      // "{label} {name} deleted" reads as nonsense once the
                      // sentence inflects.
                      displayValue != null ? String(displayValue) : '',
                      record,
                    )
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t('Delete')}
                </DropdownMenuItem>
              )}
              {!hasOpenHandler && !effectiveCanEdit && extraItems.length === 0 && (
                <div className="px-2 py-1.5 text-sm text-muted-foreground">{t('No actions available')}</div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      },
    })

    // Drag-handle column (leftmost) — only when drag reordering is active.
    if (dndEnabled) {
      cols.unshift({
        id: '__drag',
        header: () => null,
        size: 40,
        enableHiding: false,
        enableSorting: false,
        enableColumnFilter: false,
        cell: () => (
          <div className="flex items-center justify-center">
            <RowDragHandle />
          </div>
        ),
      })
    }

    return cols
    // `t` and `formattingLocale` are dependencies for the same reason: both
    // change identity on a language or format switch, and the cells built here
    // are captured in a memo that would otherwise keep rendering the previous
    // language's "Yes"/"No" and the previous locale's numbers and dates.
    // `editRoute` is NOT here: the memo does not read it (the row menu
    // navigates through `onEdit`), and exhaustive-deps reports an unused
    // dependency as an error like any other.
  }, [metadata, excludeColumns, effectiveCanEdit, onEdit, onEditModal, showConfirmation, primaryKeyColumn, displayColumn, leftPinnedKeys, dndEnabled, getRowMenuItems, getRowHref, rowHrefPreservesSearch, t, formattingLocale])

  // Sticky pinning state: the label column (+ anything left of it, when in
  // position 1 or 2) on the left, and the row-actions column on the right.
  // leftPinnedKeys is in column order, and those columns are sized explicitly in
  // the column build so the sticky offsets stay aligned.
  // The drag handle pins to the far left (ahead of the label column) so it stays
  // the first visible column while a wide table scrolls. It carries an explicit
  // size (40px) so the sticky offsets stay aligned.
  //
  // NOTHING is pinned below `lg:` — not the label column (leftPinnedKeys is
  // already empty there), and not the drag handle or the actions column either.
  // "No sticky columns below md" was only two-thirds true: `__drag` and
  // `actions` kept their sticky position at 320/390, and a sticky column is
  // exactly what sits over a focused control scrolled to the container's edge
  // (2.4.11). Both columns are still there, first and last; they scroll with
  // the row.
  const columnPinning = useMemo(
    () => ({
      left: dndEnabled && canPin ? ['__drag', ...leftPinnedKeys] : leftPinnedKeys,
      right: canPin ? ['actions'] : [],
    }),
    [leftPinnedKeys, dndEnabled, canPin]
  )

  // Constrain the whole grid to max-w-[760px] when there are ≤ 4 data columns
  // columns includes the actions column, so threshold is columns.length <= 5.
  // Constrained grids are centered horizontally (mx-auto) rather than left-pinned.
  // disable centered grid, we need a card view for small number of columns
  // const isConstrained = columns.length <= 5

  const tableData = useMemo(() => optimisticData ?? data ?? [], [optimisticData, data])

  const entityType = metadata.table?.singular_label || metadata.title || t('Record')

  // Show empty state when first page is empty with no active search/filters
  if (!isLoading && tableData.length === 0 && pagination.pageIndex === 0 && !searchText && extFilters.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
        {_emptyIcon || <div className="h-12 w-12 mb-2" />}
        <p>{emptyMessage || t('No records found')}</p>
      </div>
    )
  }

  return (
    <>
      {/* disable centered grid, we need a card view for small number of columns */}
      {/* <div className={cn("w-full", isConstrained && "mx-auto max-w-[760px]")}> */}
      <div className="w-full">
        <DataTableRoot<RecordType, unknown>
          key={tableName}
          data={tableData}
          columns={columns}
          isLoading={isLoading}
          // Row id keyed off the dynamic primary key (id_column), NOT a literal
          // `id` property. Falls back to the row index when the PK value is
          // missing (e.g. transient placeholder rows) so keys are always unique —
          // a missing fallback produces duplicate keys and breaks reconciliation.
          getRowId={(row, index) => {
            const v = row[primaryKeyColumn]
            return v !== undefined && v !== null ? String(v) : String(index)
          }}
          state={{
            pagination,
            sorting,
            // CONTROLLED, not initialState. useMinWidth() resolves in an effect, so
            // its first render is always `false`; with pinning in initialState
            // TanStack read that first value and kept it forever — a phone got the
            // desktop pinning permanently, which is precisely the 2.4.11 failure
            // this was meant to fix. Nothing changes pinning interactively, so a
            // controlled value with no change handler is the right shape.
            columnPinning,
          }}
          onPaginationChange={handlePaginationChange}
          onSortingChange={handleSortingChange}
          config={{
            manualPagination: true,
            manualSorting: true,
            manualFiltering: true,
            enablePagination: true,
            enableFilters: true,
            enableSorting: true,
            pageCount: totalPages ?? -1,
          }}
        >
          {/* Toolbar */}
          <DataTableToolbarSection className="justify-between">
            <div className="flex flex-1 gap-2">
              {tableMetadata.searchable && (
                <DataTableSearchFilter
                  // The model's plural label EXACTLY as the model spells it —
                  // never lowercased, which is what this did and which German
                  // (where every noun is capitalized) would have rendered wrong.
                  placeholder={
                    tableMetadata.plural_label
                      ? t('Search {entity}...', { entity: tableMetadata.plural_label })
                      : t('Search records...')
                  }
                  value={searchText}
                  onChange={handleSearchChange}
                  className="max-w-[400px]"
                />
              )}
            </div>
            <div className="flex gap-2">
              <DataTableSortMenu />
              <DataTableFilterMenu
                filters={extFilters}
                onFiltersChange={handleFiltersChange}
                presetFilters={presetFilters}
              />
              <DataTableViewMenu />
            </div>
          </DataTableToolbarSection>

          {/* Table */}
          <DataTable>
            <DataTableHeader />
            <DataTableBody<RecordType>
              onRowClick={onRowClick}
              enableRowDnd={dndEnabled}
              onReorder={handleReorder}
            >
              {/* Must be a CHILD of DataTableBody — it renders its children
                  inside <tbody>, so as a sibling of DataTableBody these <tr>s
                  would sit directly under <table>. Self-gating: the skeleton
                  returns null unless the table context says isLoading, the body
                  hides its rows while loading, and the empty body nulls out.
                  `placeholderData` keeps isLoading false on paging/sorting, so
                  this only ever shows on a table's first load. Row height is
                  held by DataTableSkeleton's own line-box wrapper, so nothing
                  jumps when the rows land and no override is needed here. */}
              <DataTableSkeleton rows={pagination.pageSize} />
            </DataTableBody>
            <DataTableEmptyBody />
          </DataTable>

          {/* Pagination */}
          <DataTablePagination
            totalCount={totalCount}
            pageSizeOptions={[10, 15, 20, 25, 30, 40, 50]}
            isLoading={isLoading}
          />
        </DataTableRoot>
      </div>

      {/*
        The custom dialog is keyed per open and is never unmounted to close it:
        the hook keeps the record through the close, so Base UI runs its closing
        transition. That transition is what lets ModalInert take `inert` off
        #root before focus returns to the row's menu button — unmounting instead
        queues the focus call while #root is still inert, and focus is lost.
      */}
      {renderDeleteConfirmation && deleteConfirm.record ? (
        <Fragment key={deleteConfirm.openCount}>
          {renderDeleteConfirmation({
            record: deleteConfirm.record,
            displayName: deleteConfirm.displayName,
            entityType,
            isOpen: deleteConfirm.isOpen,
            setIsOpen: deleteConfirm.setIsOpen,
            isPending: deleteConfirm.isPending,
            error: deleteConfirm.error,
            handleConfirm: deleteConfirm.handleConfirm,
            handleCancel: deleteConfirm.handleCancel,
          })}
        </Fragment>
      ) : (
        <ConfirmDeleteDialog {...deleteConfirm} entityType={entityType} />
      )}
    </>
  )
}
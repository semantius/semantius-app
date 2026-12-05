import type { CSSProperties, ReactNode } from 'react'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { interpolate } from '@/lib/utils-ext'
import { Skeleton } from '@/components/ui/skeleton'
import { storedReferenceIds, useReferenceRecords } from '@/hooks/useReferenceRecords'

/**
 * Grid-cell display of a `multi-reference` value: the referenced rows' labels,
 * with a skeleton while those labels load.
 *
 * Each id is its own PostgREST request under the same query key APISelect
 * uses, so a label that already appeared on another row is not fetched again.
 * The skeleton stays until every id has settled — not a mix of labels and
 * raw keys.
 */
export function MultiReferenceLabels({
  value,
  idUrl,
  getRecordId,
  renderItem,
  className,
  style,
  showTitle,
}: {
  value: unknown
  idUrl?: string
  getRecordId: ((option: Record<string, unknown>) => string) | string
  renderItem: ((option: Record<string, unknown>) => ReactNode) | string
  className?: string
  style?: CSSProperties
  showTitle?: boolean
}) {
  const t = useT()
  const ids = storedReferenceIds(value)
  const { records, loading } = useReferenceRecords<Record<string, unknown>>(ids, { idUrl })

  const resolveId = typeof getRecordId === 'string'
    ? (option: Record<string, unknown>) => interpolate(getRecordId, option)
    : getRecordId
  const resolveLabel = typeof renderItem === 'string'
    ? (option: Record<string, unknown>) => interpolate(renderItem, option)
    : renderItem

  if (ids.length === 0) {
    return (
      <div className={className} style={style}>
        -
      </div>
    )
  }

  if (loading) {
    return (
      <div
        className={cn('flex h-5 items-center gap-1', className)}
        style={style}
        role="status"
        aria-label={t('Loading...')}
      >
        {ids.map((id) => (
          <Skeleton key={id} className="h-2.5 w-16 rounded-sm" />
        ))}
      </div>
    )
  }

  const labels = ids.map((id, index) => {
    const record = records[index]
    if (record && typeof record === 'object') {
      const text = resolveLabel(record)
      return text != null && String(text) !== '' ? String(text) : (resolveId(record) || id)
    }
    return id
  })
  const text = labels.join(', ')

  return (
    <div className={className} style={style} title={showTitle ? text : undefined}>
      {text}
    </div>
  )
}

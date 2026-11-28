import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { usePolymorphLabel } from '@/hooks/usePolymorphLabel'

/**
 * Grid-cell display of a `reference-polymorph` value: the referenced row's
 * label, with a skeleton while that label loads.
 *
 * The skeleton bar is cap-height (10px for `text-sm`) inside a line-box-height
 * (`h-5`) row so the cell does not jump when the label arrives.
 */
export function PolymorphLabelText({
  value,
  className,
  style,
  showTitle,
}: {
  value: unknown
  className?: string
  style?: React.CSSProperties
  showTitle?: boolean
}) {
  const t = useT()
  const { loading, display, raw } = usePolymorphLabel(value)

  if (!raw) {
    return (
      <div className={className} style={style}>
        -
      </div>
    )
  }

  if (loading) {
    return (
      <div
        className={cn('flex h-5 items-center', className)}
        style={style}
        role="status"
        aria-label={t('Loading...')}
      >
        <Skeleton className="h-2.5 w-24 rounded-sm" />
      </div>
    )
  }

  const text = display || '-'
  return (
    <div className={className} style={style} title={showTitle ? text : undefined}>
      {text}
    </div>
  )
}

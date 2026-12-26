import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The clickable text of a catalog email or URL. Underline only on hover, and
 * only as wide as the text — never the whole grid cell or form field. A real
 * `<a>`, so middle-click and "open in new tab" work. `stopPropagation` keeps a
 * grid row click from also opening the record.
 */
export const formatValueLinkClassName = 'hover:underline underline-offset-2'

export function FormatValueLink({
  href,
  children,
  className,
  id,
}: {
  href: string
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <a
      id={id}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => event.stopPropagation()}
      className={cn(formatValueLinkClassName, className)}
    >
      {children}
    </a>
  )
}

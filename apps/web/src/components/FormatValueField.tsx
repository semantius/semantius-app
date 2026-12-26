import { useState, type ReactNode } from 'react'
import { FormatValueLink } from '@/components/FormatValueLink'

/**
 * Email / URL / URI as the value text itself: underline on hover, click opens
 * a new tab or mailto. The hit target is only the text — not the whole field.
 *
 * View/readonly: just that link (the field is not editable).
 * Edit: the same link sits over the input until the field is focused, so
 * clicking the text opens it and clicking the rest of the field (or the
 * label) still edits. The editor stays mounted the whole time — swapping it
 * out when the value first becomes a valid href would steal keystrokes.
 */
export function FormatValueField({
  href,
  valueText,
  id,
  readonly,
  disabled,
  children,
}: {
  href?: string
  valueText: string
  id: string
  readonly: boolean
  disabled?: boolean
  children: ReactNode
}) {
  const [editing, setEditing] = useState(false)

  if (readonly && href) {
    return (
      <div className="flex h-8 min-w-0 items-center px-2.5">
        <FormatValueLink id={id} href={href}>
          {valueText}
        </FormatValueLink>
      </div>
    )
  }

  if (disabled) return children

  return (
    <div
      className="relative"
      data-format-value-field=""
      onFocusCapture={() => setEditing(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setEditing(false)
        }
      }}
    >
      <div className={href && !editing ? '[&_input]:text-transparent [&_input]:caret-transparent' : undefined}>
        {children}
      </div>
      {href && !editing && (
        <FormatValueLink
          href={href}
          className="absolute inset-y-0 left-2.5 z-10 flex items-center"
        >
          {valueText}
        </FormatValueLink>
      )}
    </div>
  )
}

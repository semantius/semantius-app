import { useEffect, useMemo, useRef } from 'react'
import { Download, Trash2, Upload, X } from 'lucide-react'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText } from '@/components/ui/input-group'
import { FileDownloadButton } from '@/components/ui-ext/file-download'
import { cn } from '@/lib/utils'
import { formatByteSize } from '@/lib/number-format'
import { useFormattingLocale, useT } from '@/i18n'
import type { FileMeta } from '@/lib/fileMeta'
import { fileDownloadTarget } from '@/lib/fileUrl'

export interface FileInputProps {
  /** Id of the control that the field's `<FormLabel htmlFor>` points at. */
  id: string
  /** The field's current contents, already decoded. */
  bytes?: Uint8Array
  /**
   * Text shown instead of the byte size. The catalog `file` format uses this
   * for a just-chosen name so the upload button can stay, without implying
   * the bytes are held in this control (they are not — they are form JSON).
   */
  displayText?: string
  /**
   * Persisted catalog `file` metadata. When it names `entity` / `id` / `field`,
   * a download control is shown left of the name and asks `get_file_url` on
   * each click. A just-chosen file (bytes in this control) uses a blob URL
   * instead.
   */
  fileMeta?: FileMeta
  /** Name to offer the download as. */
  downloadName: string
  disabled?: boolean
  readOnly?: boolean
  /** A required field offers no Clear: emptying it could not then be saved. */
  required?: boolean
  invalid?: boolean
  /** Id of the field's `<FormLabel>`, for naming the icon-only buttons. */
  labelledBy?: string
  describedBy?: string
  onSelect: (file: File) => void
  onClear: () => void
}

/**
 * A file field built from the same `InputGroup` surface as every other control.
 *
 * The native `<input type="file">` is unstyleable and its button carries the
 * browser's own text in the browser's own language, so it is hidden and driven
 * from a real `InputGroupButton` that carries the field's `id` — which is what
 * the `<FormLabel htmlFor>` points at, so clicking the label opens the picker.
 *
 * There is no hidden `<input value>` mirroring the contents: a 5 MB hex string
 * in the DOM is 10 MB of markup, and nothing reads it. The form holds the value.
 */
export function FileInput({
  id,
  bytes,
  displayText,
  fileMeta,
  downloadName,
  disabled,
  readOnly,
  required,
  invalid,
  labelledBy,
  describedBy,
  onSelect,
  onClear,
}: FileInputProps) {
  const t = useT()
  const locale = useFormattingLocale()
  const fileRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<HTMLButtonElement>(null)

  // A blob URL is a document-scoped resource: without the revoke it leaks for
  // the lifetime of the page, once per edit.
  const href = useMemo(
    () => (bytes && bytes.length > 0 ? URL.createObjectURL(new Blob([bytes as BlobPart])) : undefined),
    [bytes],
  )
  useEffect(() => {
    if (!href) return
    return () => URL.revokeObjectURL(href)
  }, [href])

  const locked = disabled || readOnly
  const hasBytes = Boolean(bytes && bytes.length > 0)
  // Catalog `file` holds the name in form JSON, not as bytes in this control.
  const hasPendingName = Boolean(displayText)
  const canClear = !required && !locked && (hasBytes || hasPendingName)
  const persistedDownload = !href && fileDownloadTarget(fileMeta)
  // Empty and editable: the whole pill opens the picker, not just the icon.
  // Once a name or bytes are shown, only the icon (and Clear) should fire.
  const openOnSurfaceClick = !locked && !hasBytes && !hasPendingName

  function openPicker() {
    fileRef.current?.click()
  }

  return (
    <InputGroup
      data-invalid={invalid || undefined}
      data-disabled={locked || undefined}
      className={openOnSurfaceClick ? 'cursor-pointer [&_[data-slot=input-group-addon]]:cursor-pointer' : undefined}
      onClick={openOnSurfaceClick ? (event) => {
        if ((event.target as HTMLElement).closest('button, a')) return
        openPicker()
      } : undefined}
    >
      <InputGroupAddon align="inline-start">
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Reset so choosing the same file twice still fires a change.
            e.target.value = ''
            if (file) onSelect(file)
          }}
        />
        <InputGroupButton
          ref={uploadRef}
          id={id}
          size="icon-xs"
          disabled={locked}
          aria-labelledby={labelledBy ? `${labelledBy} ${id}-upload` : undefined}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onClick={openPicker}
        >
          <Upload aria-hidden="true" />
          <span id={`${id}-upload`} className="sr-only">
            {t('Choose a file')}
          </span>
        </InputGroupButton>
      </InputGroupAddon>

      {/* The only place the field's contents are described, so it announces on
          its own when a file is chosen or cleared. Download sits left of the
          name: a blob URL for bytes held here, otherwise get_file_url. */}
      <InputGroupText
        aria-live="polite"
        title={displayText || undefined}
        className={cn('min-w-0 flex-1 gap-1 px-1', openOnSurfaceClick && 'cursor-pointer')}
      >
        {href && (
          <a
            href={href}
            download={downloadName}
            onClick={(e) => e.stopPropagation()}
            className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground [&>svg]:h-3 [&>svg]:w-3"
          >
            <Download aria-hidden="true" />
            <span className="sr-only">{t('Download the file')}</span>
          </a>
        )}
        {persistedDownload && fileMeta && <FileDownloadButton meta={fileMeta} />}
        <span className="min-w-0 truncate">
          {displayText
            || (hasBytes && bytes ? formatByteSize(bytes.length, locale) : t('No file'))}
        </span>
      </InputGroupText>

      <InputGroupAddon align="inline-end">
        {canClear && (
          // Same size and hover/focus reveal as a reference field's Clear
          // (api-select): size-6 box, 12px X, invisible until the group is
          // hovered, focused, or this button itself is focused.
          <button
            type="button"
            aria-label={hasPendingName ? t('Clear selection') : t('Remove the file')}
            className="flex size-6 shrink-0 items-center justify-center rounded-sm opacity-0 transition-opacity focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring group-hover/input-group:opacity-100 group-focus-within/input-group:opacity-100"
            onClick={() => {
              onClear()
              // Focus would otherwise land on <body>: this button unmounts with
              // the value it clears.
              uploadRef.current?.focus()
            }}
          >
            {hasPendingName
              ? <X className="opacity-50 hover:opacity-100 h-3 w-3" aria-hidden="true" />
              : <Trash2 className="opacity-50 hover:opacity-100 h-3 w-3" aria-hidden="true" />}
          </button>
        )}
      </InputGroupAddon>
    </InputGroup>
  )
}

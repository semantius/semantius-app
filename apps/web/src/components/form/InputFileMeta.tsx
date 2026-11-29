import { useState } from 'react'
import { FileInput } from '@/components/ui-ext/file-input'
import { FileDownloadButton } from '@/components/ui-ext/file-download'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { fileDownloadTarget } from '@/lib/fileUrl'
import { MAX_FILE_BYTES } from '@/lib/fileEncoding'
import {
  fileMetaFromFile,
  fileMetaName,
  isEmptyFileMeta,
  parseFileMeta,
} from '@/lib/fileMeta'
import { formatByteSize } from '@/lib/number-format'
import { useFormattingLocale, useT } from '@/i18n'
import type { FormControlProps } from './types'
import { useFormContext } from './FormContext'
import { FormLabel } from './FormLabel'
import { FormDescription } from './FormDescription'
import { FormError } from './FormError'
import { describedBy, labelId } from './fieldAria'

/**
 * The control for the catalog `file` format.
 *
 * Empty (`{}`) is a picker. Choosing a file writes `{ content, file_name,
 * content_type, size }` into the field — `content` is write-only base64 —
 * and the picker stays so a wrong choice can be replaced before save. An X
 * (the same "Clear selection" as a lookup) sets the value back to `{}`, which
 * SchemaForm submits, including when the name already comes from a persisted
 * record. SchemaForm still omits an untouched persisted object, because posting
 * metadata without `content` would look like a new upload with no bytes.
 */
export function InputFileMeta({
  name,
  label,
  description,
  inputMode = 'default',
  validators,
}: FormControlProps) {
  const { form, formMode } = useFormContext()
  const t = useT()
  const locale = useFormattingLocale()
  const [sizeError, setSizeError] = useState<string | undefined>(undefined)

  const required = inputMode === 'required'
  const readonly = inputMode === 'readonly'
  const disabled = inputMode === 'disabled'
  const hidden = inputMode === 'hidden'

  return (
    <form.Field name={name} validators={validators}>
      {(field: any) => {
        const error = sizeError ?? field.state.meta.errors?.[0]
        const meta = parseFileMeta(field.state.value)
        const empty = isEmptyFileMeta(field.state.value)
        const displayName = fileMetaName(meta, label || name)

        async function handleSelect(file: File) {
          if (file.size > MAX_FILE_BYTES) {
            setSizeError(
              t('The file is larger than {limit}', {
                limit: formatByteSize(MAX_FILE_BYTES, locale),
              }),
            )
            return
          }
          setSizeError(undefined)
          const buffer = await file.arrayBuffer()
          field.handleChange(fileMetaFromFile(file, new Uint8Array(buffer)))
          field.handleBlur()
        }

        function handleClear() {
          setSizeError(undefined)
          field.handleChange({})
          field.handleBlur()
        }

        if (hidden) return null

        const locked = disabled || readonly

        return (
          <div className="pt-2 space-y-1">
            <FormLabel htmlFor={name} label={label} description={description} required={required} error={!!error} />
            {!locked ? (
              <FileInput
                id={name}
                downloadName={label || name}
                displayText={empty ? undefined : displayName}
                fileMeta={meta}
                disabled={disabled}
                readOnly={readonly}
                required={required}
                invalid={!!error}
                labelledBy={label ? labelId(name) : undefined}
                describedBy={describedBy(name, { description, error, formMode })}
                onSelect={handleSelect}
                onClear={handleClear}
              />
            ) : (
              <InputGroup data-invalid={error ? true : undefined} data-disabled={locked || undefined}>
                {meta && fileDownloadTarget(meta) && (
                  <InputGroupAddon align="inline-start">
                    <FileDownloadButton meta={meta} />
                  </InputGroupAddon>
                )}
                <InputGroupInput
                  id={name}
                  readOnly
                  disabled={disabled}
                  value={empty ? t('No file') : displayName}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={describedBy(name, { description, error, formMode })}
                />
              </InputGroup>
            )}
            <FormDescription name={name} description={description} error={error} />
            <FormError name={name} error={error} />
          </div>
        )
      }}
    </form.Field>
  )
}

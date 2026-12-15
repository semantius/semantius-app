import { lazy, Suspense, useState } from 'react'
import { Pencil } from 'lucide-react'
import type { FormControlProps } from './types'
import { useFormContext } from './FormContext'
import { FormLabel } from './FormLabel'
import { FormDescription } from './FormDescription'
import { FormError } from './FormError'
import { describedBy, labelledBy } from './fieldAria'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n'

const MarkdownField = lazy(() => import('@/components/ui-ext/markdown-editor'))

export function InputMarkdown({
  name,
  label,
  description,
  inputMode = 'default',
  validators,
}: FormControlProps) {
  const t = useT()
  const { form, formMode } = useFormContext()

  const required = inputMode === 'required'
  const readonly = inputMode === 'readonly'
  const disabled = inputMode === 'disabled'
  const hidden = inputMode === 'hidden'
  // HTML-only when the field cannot be edited, and when an existing record is
  // first opened. A pencil next to the label (or after the content if there is
  // no label) switches that opening view to the Write/Preview editor.
  const locked = readonly || disabled || formMode === 'view'
  const editExisting = formMode === 'edit' && !readonly && !disabled
  const [editing, setEditing] = useState(!editExisting)
  const previewOnly = locked || (editExisting && !editing)

  if (hidden) {
    return (
      <form.Field name={name} validators={validators}>
        {(field: any) => (
          <input type="hidden" name={name} value={field.state.value || ''} />
        )}
      </form.Field>
    )
  }

  const editName = t('Edit {label}', { label: label || name })
  const pencil = editExisting && !editing ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      data-icon-button=""
      data-slot="markdown-edit"
      aria-label={editName}
      className="-my-0.5 text-muted-foreground"
      onClick={() => setEditing(true)}
    >
      <Pencil aria-hidden="true" />
    </Button>
  ) : null

  return (
    <form.Field name={name} validators={validators}>
      {(field: any) => (
        <div className="pt-2 space-y-1">
          <FormLabel
            htmlFor={name}
            label={label}
            description={description}
            required={required}
            error={!!field.state.meta.errors?.[0]}
            action={label ? pencil : undefined}
          />
          <Suspense fallback={<div className="p-4 text-muted-foreground">{t('Loading editor...')}</div>}>
            <MarkdownField
              id={name}
              value={field.state.value || ''}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              disabled={disabled}
              readOnly={readonly}
              previewOnly={previewOnly}
              defaultTab="write"
              aria-labelledby={labelledBy(name, label)}
              aria-describedby={describedBy(name, { description, error: field.state.meta.errors?.[0], formMode })}
              aria-invalid={!!field.state.meta.errors?.[0]}
            />
          </Suspense>
          {!label && pencil ? (
            <div className="flex justify-end">{pencil}</div>
          ) : null}
          <FormDescription name={name} description={description} error={field.state.meta.errors?.[0]} />
          <FormError name={name} error={field.state.meta.errors?.[0]} />
        </div>
      )}
    </form.Field>
  )
}

import { lazy, Suspense } from 'react'
import type { FormControlProps } from './types'
import { useFormContext } from './FormContext'
import { FormLabel } from './FormLabel'
import { FormDescription } from './FormDescription'
import { FormError } from './FormError'
import { describedBy, labelledBy } from './fieldAria'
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
  // HTML-only when the field cannot be edited. Opening an existing record
  // still mounts the editor (Preview tab) so Write remains available.
  const previewOnly = readonly || disabled || formMode === 'view'

  if (hidden) {
    return (
      <form.Field name={name} validators={validators}>
        {(field: any) => (
          <input type="hidden" name={name} value={field.state.value || ''} />
        )}
      </form.Field>
    )
  }

  return (
    <form.Field name={name} validators={validators}>
      {(field: any) => (
        <div className="pt-2 space-y-1">
          <FormLabel htmlFor={name} label={label} description={description} required={required} error={!!field.state.meta.errors?.[0]} />
          <Suspense fallback={<div className="p-4 text-muted-foreground">{t('Loading editor...')}</div>}>
            <MarkdownField
              id={name}
              value={field.state.value || ''}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              disabled={disabled}
              readOnly={readonly}
              previewOnly={previewOnly}
              defaultTab={formMode === 'edit' ? 'preview' : 'write'}
              aria-labelledby={labelledBy(name, label)}
              aria-describedby={describedBy(name, { description, error: field.state.meta.errors?.[0], formMode })}
              aria-invalid={!!field.state.meta.errors?.[0]}
            />
          </Suspense>
          <FormDescription name={name} description={description} error={field.state.meta.errors?.[0]} />
          <FormError name={name} error={field.state.meta.errors?.[0]} />
        </div>
      )}
    </form.Field>
  )
}

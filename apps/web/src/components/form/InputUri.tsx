import { Input } from '@/components/ui/input'
import { hrefForUrl } from '@/lib/formatLink'
import { FormatValueLink } from '@/components/FormatValueLink'
import type { FormControlProps } from './types'
import { useFormContext } from './FormContext'
import { FormLabel } from './FormLabel'
import { FormDescription } from './FormDescription'
import { FormError } from './FormError'
import { describedBy } from './fieldAria'

export function InputUri({
  name,
  label,
  description,
  inputMode = 'default',
  validators,
  schema,
}: FormControlProps) {
  const { form, formMode } = useFormContext()
  
  
  // Derive props from inputMode
  const required = inputMode === 'required'
  const readonly = inputMode === 'readonly'
  const disabled = inputMode === 'disabled'
  const hidden = inputMode === 'hidden'
  
  if (hidden) {
    // Hidden fields should render as <input type="hidden"> to be included in form submission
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
      {(field: any) => {
        const href = hrefForUrl(field.state.value)
        const valueText = typeof field.state.value === 'string' ? field.state.value : ''
        return (
        <>
          {(hidden || readonly) && <input type="hidden" name={name} value={field.state.value || ''} />}
          {!hidden && (
            <div className="pt-2 space-y-1">
              <FormLabel htmlFor={name} label={label} description={description} required={required} error={!!field.state.meta.errors?.[0]} />
              {readonly && href ? (
                // View/readonly: the value itself is the link (underline on
                // hover). Clicking the text — not the whole field — opens it.
                <div className="flex h-8 items-center px-2.5">
                  <FormatValueLink id={name} href={href}>{valueText}</FormatValueLink>
                </div>
              ) : (
              <Input
                id={name}
                name={readonly ? undefined : name}
                // type="text" keeps the browser's own URL constraint validation out
                // of a form that renders sem-schema's errors: a natively :invalid
                // field blocks EntityView.tsx's native form={FORM_ID} submit with a
                // browser bubble instead. inputMode still gives the URL keyboard.
                type="text"
                inputMode="url"
                value={field.state.value || ''}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                disabled={disabled || readonly}
                placeholder="https://example.com/path"
                aria-invalid={!!field.state.meta.errors?.[0]}
                aria-describedby={describedBy(name, { description, error: field.state.meta.errors?.[0], formMode })}
              />
              )}
              <FormDescription name={name} description={description} error={field.state.meta.errors?.[0]} />
              <FormError name={name} error={field.state.meta.errors?.[0]} />
            </div>
          )}
        </>
        )
      }}
    </form.Field>
  )
}

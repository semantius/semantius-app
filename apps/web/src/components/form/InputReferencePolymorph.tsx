import { ExternalLink } from 'lucide-react'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { inputGroupIconButtonClassName } from '@/lib/utils-ext'
import { buttonVariants } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { usePolymorphLabel } from '@/hooks/usePolymorphLabel'
import type { FormControlProps } from './types'
import { useFormContext, type FormContextValue } from './FormContext'
import { FormLabel } from './FormLabel'
import { FormDescription } from './FormDescription'
import { FormError } from './FormError'
import { describedBy } from './fieldAria'

/**
 * Read-only display of a `reference-polymorph` field (`entity-name:id`).
 *
 * The target entity is in the value, so the label cannot come from a list-query
 * embed the way a regular reference does. The lookup is async; a skeleton
 * stands in for the label until it arrives. Editing is out of scope.
 */
export function InputReferencePolymorph({
  name,
  label,
  description,
  inputMode = 'default',
  validators,
}: FormControlProps) {
  const { form, formMode } = useFormContext()
  const required = inputMode === 'required'
  const hidden = inputMode === 'hidden'

  return (
    <form.Field name={name} validators={validators}>
      {(field: { state: { value: unknown; meta: { errors?: string[] } } }) => (
        <PolymorphValue
          name={name}
          label={label}
          description={description}
          required={required}
          hidden={hidden}
          formMode={formMode}
          field={field}
        />
      )}
    </form.Field>
  )
}

function PolymorphValue({
  name,
  label,
  description,
  required,
  hidden,
  formMode,
  field,
}: {
  name: string
  label?: string
  description?: string
  required: boolean
  hidden: boolean
  formMode: FormContextValue['formMode']
  field: { state: { value: unknown; meta: { errors?: string[] } } }
}) {
  const t = useT()
  const error = field.state.meta.errors?.[0]
  const { loading, display, raw, href } = usePolymorphLabel(field.state.value)

  return (
    <>
      <input type="hidden" name={name} value={raw} />
      {!hidden && (
        <div className="pt-2 space-y-1">
          <FormLabel
            htmlFor={name}
            label={label}
            description={description}
            required={required}
            error={!!error}
          />
          <div className="relative">
            <InputGroup>
              <InputGroupInput
                id={name}
                name={undefined}
                type="text"
                value={loading ? '' : display}
                readOnly
                disabled
                aria-busy={loading || undefined}
                aria-invalid={!!error}
                aria-describedby={describedBy(name, { description, error, formMode })}
              />
              {href && !loading && (
                <InputGroupAddon align="inline-end">
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={t('Open {field} in a new tab', { field: label ?? name })}
                    className={cn(
                      buttonVariants({ variant: 'ghost' }),
                      inputGroupIconButtonClassName,
                    )}
                  >
                    <ExternalLink aria-hidden="true" />
                  </a>
                </InputGroupAddon>
              )}
            </InputGroup>
            {loading && (
              <div className="pointer-events-none absolute inset-0 flex items-center px-2.5">
                <Skeleton
                  className="h-2.5 w-24 rounded-sm"
                  role="status"
                  aria-label={t('Loading...')}
                />
              </div>
            )}
          </div>
          <FormDescription name={name} description={description} error={error} />
          <FormError name={name} error={error} />
        </div>
      )}
    </>
  )
}

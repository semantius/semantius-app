import type { ReactNode } from 'react'
import { useT } from '@/i18n'
import { parseReferenceTable, referenceLookupUrl, referenceSearchUrl } from '@/lib/referenceTable'
import { storedReferenceIds } from '@/hooks/useReferenceRecords'
import { useRpc } from '@/hooks/useRpc'
import { useCanEditEntity } from '@/hooks/useUserPermissions'
import type { EntityMetadata } from '@/types/metadata'
import type { FormControlProps } from './types'
import { useFormContext } from './FormContext'
import { FormLabel } from './FormLabel'
import { FormDescription } from './FormDescription'
import { FormError } from './FormError'
import { describedBy, labelledBy } from './fieldAria'
import { APIMultiSelect } from './api-multi-select'

export function InputMultiReference({
  name,
  label,
  description,
  inputMode = 'default',
  validators,
  schema,
}: FormControlProps) {
  const t = useT()
  const { form, formMode } = useFormContext()
  // The target table is `reference_table_name`, not `reference_table`.
  // `reference_table` names the junction (`entity_attachables:attachable`);
  // `reference_table_name` is the entity the picker searches, and may carry
  // the same optional boolean filter as a single reference
  // (`entities:is_attachable`). Using `reference_table` as a PostgREST path
  // 404s.
  const parsedReference = parseReferenceTable(schema?.reference_table_name)
  const referenceTable = parsedReference?.table
  const referenceFilter = parsedReference?.filter
  const targetHidden = !!referenceTable && !schema?.reference_table_id_column
  const { data: referenced } = useRpc<EntityMetadata>('get_schema', {
    params: { p_table_name: referenceTable ?? '' },
    enabled: !!referenceTable,
  })
  const referencedModule = referenced?.table?.module_slug
  const referencedTable = referenced?.table?.table_name || referenceTable
  const referencedSingularFallback = referenced?.table?.singular_label
  const referencedSingular = referencedModule && referencedTable && referencedSingularFallback
    ? t({
        id: ['module', referencedModule, referencedTable, 'entity', 'singular_label'],
        defaultMessage: referencedSingularFallback,
      })
    : referencedSingularFallback
  const recordUrl = referencedModule && referencedTable
    ? `/${referencedModule}/${referencedTable}/\${id}`
    : undefined
  const canAdd = useCanEditEntity(referenced?.table?.edit_permission)
  const addUrl = canAdd && referencedModule && referencedTable && referencedSingular
    ? `/${referencedModule}/${referencedTable}/create`
    : undefined
  const addLabel = canAdd && referencedSingular ? t('Add {label}', { label: referencedSingular }) : undefined

  const required = inputMode === 'required'
  const readonly = inputMode === 'readonly'
  const disabled = inputMode === 'disabled'
  const hidden = inputMode === 'hidden'

  const fieldType = (schema as { type?: unknown } | undefined)?.type
  let searchUrl = (schema as { searchUrl?: string } | undefined)?.searchUrl
  let idUrl = (schema as { idUrl?: string } | undefined)?.idUrl
  const getRecords = (schema as { getRecords?: unknown } | undefined)?.getRecords
  let getRecordId: string | ((option: unknown) => string) = (schema as { getRecordId?: string } | undefined)?.getRecordId ?? '${id}'
  let renderItem: string | ((option: unknown) => ReactNode) = (schema as { renderItem?: string } | undefined)?.renderItem ?? '${label}'
  let placeholder = (schema as { placeholder?: string } | undefined)?.placeholder || (label ? t('Search {label}...', { label }) : t('Search...'))

  const idColumn = schema?.reference_table_id_column
  const labelColumn = schema?.reference_table_label_column
  if (typeof idColumn === 'string') getRecordId = '${' + idColumn + '}'
  if (typeof labelColumn === 'string') renderItem = '${' + labelColumn + '}'
  if (schema?.reference_table_plural_label) placeholder = t('Search {label}...', { label: String(schema.reference_table_plural_label) })

  if (!searchUrl && schema && referenceTable && typeof idColumn === 'string' && !targetHidden) {
    searchUrl = referenceSearchUrl(referenceTable, idColumn, typeof labelColumn === 'string' ? labelColumn : 'label', referenceFilter)
  }

  if (!idUrl && schema && referenceTable && typeof idColumn === 'string' && !targetHidden) {
    idUrl = referenceLookupUrl(referenceTable, idColumn)
  }

  let recordFetcher: ((id: string) => Promise<string>) | undefined
  if (targetHidden && !searchUrl && !idUrl) {
    recordFetcher = async (id) => id
    getRecordId = (option: unknown) => String(option)
    renderItem = (option: unknown) => String(option)
  }

  // The field itself is an array; the type of each key lives on `items`.
  const itemsType = (schema?.items as { type?: unknown } | undefined)?.type
  const itemTypes: unknown[] = Array.isArray(itemsType) ? itemsType : [itemsType]
  const isNumeric = itemTypes.some((type) => type === 'integer' || type === 'number')
    || (fieldType !== 'array' && (fieldType === 'integer' || fieldType === 'number'))

  function toSelectValues(formValue: unknown): string[] {
    return storedReferenceIds(formValue)
  }

  function toFormValue(selectValues: string[]): unknown[] {
    return selectValues.map((selectValue) => {
      if (isNumeric) {
        const n = Number(selectValue)
        return Number.isNaN(n) ? selectValue : n
      }
      return selectValue
    })
  }

  return (
    <form.Field name={name} validators={validators}>
      {(field: { state: { value: unknown; meta: { errors?: string[] } }; handleChange: (value: unknown) => void; handleBlur: () => void }) => (
        <>
          {(hidden || readonly) && (
            <input type="hidden" name={name} value={JSON.stringify(toSelectValues(field.state.value))} />
          )}
          {!hidden && (
            <div className="pt-2 space-y-1">
              <FormLabel htmlFor={name} label={label} description={description} required={required} error={!!field.state.meta.errors?.[0]} />
              <APIMultiSelect
                searchUrl={searchUrl}
                idUrl={idUrl}
                recordFetcher={recordFetcher}
                getRecords={getRecords as ((data: unknown) => unknown[]) | string | undefined}
                getRecordId={getRecordId}
                renderItem={renderItem}
                label={schema?.reference_table_plural_label ? String(schema.reference_table_plural_label) : (label ?? name)}
                placeholder={disabled || readonly ? '' : placeholder}
                value={toSelectValues(field.state.value)}
                onChange={(next) => field.handleChange(toFormValue(next))}
                onBlur={field.handleBlur}
                disabled={disabled || readonly}
                width="100%"
                id={name}
                aria-labelledby={labelledBy(name, label)}
                aria-describedby={describedBy(name, { description, error: field.state.meta.errors?.[0], formMode })}
                aria-invalid={!!field.state.meta.errors?.[0]}
                recordUrl={recordUrl}
                recordLabel={referencedSingular}
                addUrl={addUrl}
                addLabel={addLabel}
              />
              <FormDescription name={name} description={description} error={field.state.meta.errors?.[0]} />
              <FormError name={name} error={field.state.meta.errors?.[0]} />
            </div>
          )}
        </>
      )}
    </form.Field>
  )
}

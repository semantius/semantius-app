import type { ReactNode } from 'react'
import { useSearch } from '@tanstack/react-router'
import { toast } from 'sonner'
import { useTable } from '@/hooks/useTable'
import { useAuth } from '@/hooks/useAuth'
import { useCreateRecord, useUpdateRecord } from '@/hooks/useTableMutations'
import { AttachablesPanel } from '@/components/form/AttachablesPanel'
import { attachablesForForm, canonicalRecordRef, recordRef } from '@/components/form/attachables'
import { MarkdownAttachmentsProvider, useMarkdownAttachments } from '@/components/form/MarkdownAttachmentsContext'
import {
  formatSavedHref,
  markdownFieldNames,
  removePendingFromFields,
  rewritePendingInFields,
} from '@/components/form/markdownAttachments'
import { SchemaForm, type FormMode } from '@/components/form/SchemaForm'
import { ApiErrorDisplay } from '@/components/ApiErrorDisplay'
import { Loader2 } from 'lucide-react'
import { useT } from '@/i18n'
import { buildPostgRESTSelect, callRpc } from '@/lib/apiClient'
import { fileMetaFromFile } from '@/lib/fileMeta'
import type { EntityMetadata } from '@/types/metadata'

interface DataFormPageProps {
  schema: EntityMetadata
  recordId?: string | null
  /** After a save. A create passes the record the server created, so the caller can go on to it. */
  onClose?: (created?: Record<string, unknown>) => void
  formMode?: 'edit' | 'create' | 'view'
  formId?: string
  onBeforeSubmit?: (submitter: Element | null) => void
  onAfterSubmit?: () => void
  /**
   * Merged into a create body only. The attachable panel uses this for
   * `attached_to` — never sent on an update (91025).
   */
  createExtras?: Record<string, unknown>
  /**
   * Starting values for a create form, merged over schema defaults and under
   * a parent-filter value. Ignored when `recordId` is set.
   */
  createDefaults?: Record<string, unknown>
}

export function DataFormPage({ schema, recordId, onClose, formMode, formId, onBeforeSubmit, onAfterSubmit, createExtras, createDefaults }: DataFormPageProps) {
  const t = useT()
  const tableName = schema.table?.table_name
  const idColumn = schema.table?.id_column

  // Read parent-filter params from URL (_pf = "{tableName}.{columnName}", _pv = value)
  const { _pf, _pv } = useSearch({
    strict: false,
    select: (s: Record<string, unknown>) => ({
      _pf: s._pf as string | undefined,
      _pv: s._pv as string | undefined,
    }),
  })

  // Derive parent column from _pf (format: "tableName.columnName")
  const pfTable = _pf?.includes('.') ? _pf.split('.')[0] : undefined
  const pfColumn = _pf?.includes('.') ? _pf.split('.')[1] : _pf
  // Only apply if column exists in schema and table name matches (or no table prefix)
  const parentField =
    pfColumn &&
    (schema.properties as Record<string, unknown>)?.[pfColumn] !== undefined &&
    (!pfTable || pfTable === tableName)
      ? pfColumn
      : undefined

  // Determine formMode: 'create' if no recordId, 'edit' if recordId provided, or use explicit formMode
  const resolvedFormMode = formMode || (recordId ? 'edit' : 'create')

  // Hooks run BEFORE the schema guards below, and unconditionally. The guards
  // are early returns, so hooks placed after them are skipped on the error
  // render — React then sees a different hook count between renders and throws.
  // Both identifiers can legitimately be missing here, so each hook takes a
  // safe fallback and the query stays disabled until the schema is usable.
  //
  // Junction arrays (`permission_names_get`, `attachables_get`) are computed columns.
  // PostgREST omits them from a default GET; the grid already names them via
  // `buildPostgRESTSelect`. The form has to use the same select or the
  // multi-reference picker starts empty on an existing record.
  const selectClause = buildPostgRESTSelect(schema)
  const { data, isLoading, error, refetch } = useTable(tableName ?? '', {
    query: recordId && idColumn ? `select=${selectClause}&${idColumn}=eq.${recordId}` : undefined,
    enabled: !!recordId && !!tableName && !!idColumn,
  })

  // Mutation hooks for create and update
  const createRecord = useCreateRecord(tableName ?? '')
  const updateRecord = useUpdateRecord(tableName ?? '', idColumn ?? '')

  if (!tableName) {
    return (
      <div className="rounded-md bg-destructive/10 p-4 text-sm text-destructive">
        {t('This entity has no table name in its schema, so the form cannot be shown.')}
      </div>
    )
  }

  if (!idColumn) {
    return (
      <div className="rounded-md bg-destructive/10 p-4 text-sm text-destructive">
        {t('This entity has no id column in its schema, so the form cannot be shown.')}
      </div>
    )
  }

  // Show loading state while fetching data
  if (recordId && isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  // Show error if fetch failed
  if (recordId && error) {
    return <ApiErrorDisplay error={error} title={t('Error loading record')} />
  }

  // Get the record data (first item in array)
  const recordData = recordId && data && data.length > 0 ? data[0] : undefined

  // Inject parent field value from _pv into the initial data (for both create and edit modes)
  // Convert to number if the field type is integer/number
  const parentFieldSchema = parentField
    ? (schema.properties as unknown as Record<string, Record<string, unknown>>)?.[parentField]
    : undefined
  const isNumericParent =
    parentFieldSchema?.type === 'integer' || parentFieldSchema?.type === 'number'
  const parentValue =
    parentField && _pv !== undefined
      ? isNumericParent
        ? (Number.isNaN(Number(_pv)) ? _pv : Number(_pv))
        : _pv
      : undefined
  // Create defaults fill gaps the schema leaves (a boolean that should start
  // true). They never overlay an existing row, and a parent filter still wins
  // so a child created from a parent link keeps that foreign key.
  const effectiveInitialValue = {
    ...(!recordId ? (createDefaults ?? {}) : {}),
    ...(recordData || {}),
    ...(parentField && parentValue !== undefined ? { [parentField]: parentValue } : {}),
  }

  // Mutation errors render inside the form's sticky footer (above the buttons) so
  // they stay visible even when the footer is pinned to the bottom of a scroll area.
  const mutationError = createRecord.error ? (
    <ApiErrorDisplay error={createRecord.error} title={t('Error creating record')} />
  ) : updateRecord.error ? (
    <ApiErrorDisplay error={updateRecord.error} title={t('Error updating record')} />
  ) : null

  const panelAttachables = attachablesForForm(resolvedFormMode, schema.attachables)

  return (
    <MarkdownAttachmentsProvider schema={schema}>
      <DataFormFields
        schema={schema}
        tableName={tableName}
        idColumn={idColumn}
        recordId={recordId}
        formId={formId}
        onBeforeSubmit={onBeforeSubmit}
        onAfterSubmit={onAfterSubmit}
        onClose={onClose}
        createExtras={createExtras}
        resolvedFormMode={resolvedFormMode}
        parentField={parentField}
        effectiveInitialValue={effectiveInitialValue}
        mutationError={mutationError}
        panelAttachables={panelAttachables}
        createRecord={createRecord}
        updateRecord={updateRecord}
        refetch={refetch}
      />
    </MarkdownAttachmentsProvider>
  )
}

function DataFormFields({
  schema,
  tableName,
  idColumn,
  recordId,
  formId,
  onBeforeSubmit,
  onAfterSubmit,
  onClose,
  createExtras,
  resolvedFormMode,
  parentField,
  effectiveInitialValue,
  mutationError,
  panelAttachables,
  createRecord,
  updateRecord,
  refetch,
}: {
  schema: EntityMetadata
  tableName: string
  idColumn: string
  recordId?: string | null
  formId?: string
  onBeforeSubmit?: (submitter: Element | null) => void
  onAfterSubmit?: () => void
  onClose?: (created?: Record<string, unknown>) => void
  createExtras?: Record<string, unknown>
  resolvedFormMode: FormMode
  parentField?: string
  effectiveInitialValue: Record<string, unknown>
  mutationError: ReactNode
  panelAttachables: ReturnType<typeof attachablesForForm>
  createRecord: ReturnType<typeof useCreateRecord>
  updateRecord: ReturnType<typeof useUpdateRecord>
  refetch: () => void | Promise<unknown>
}) {
  const t = useT()
  const { token } = useAuth()
  const attachments = useMarkdownAttachments()
  const createAttachable = useCreateRecord(attachments.target?.entityName ?? '')

  const handleSubmit = async (value: Record<string, any>) => {
    try {
      const singularLabel = schema.table?.singular_label || t('Record')
      const labelColumn = schema.table?.label_column
      let created: Record<string, unknown> | undefined

      const flushUploads = async (
        current: Record<string, unknown>,
        parentId: string,
      ): Promise<Record<string, unknown>> => {
        const target = attachments.target
        const pending = attachments.pending
        const fields = markdownFieldNames(schema)
        if (!target || pending.length === 0 || !token) return current

        const raw = recordRef(tableName, parentId)
        let attachedTo = raw
        try {
          const canonical = canonicalRecordRef(
            await callRpc('record_ref_canonical', { p_ref: raw }, token),
          )
          if (canonical) attachedTo = canonical
        } catch {
          // The raw ref is accepted when the RPC is unavailable.
        }

        let next = { ...current }
        for (const item of pending) {
          try {
            const bytes = new Uint8Array(await item.file.arrayBuffer())
            const body: Record<string, unknown> = {
              attached_to: attachedTo,
              [target.fileField]: fileMetaFromFile(item.file, bytes),
            }
            if (target.labelColumn) body[target.labelColumn] = item.name
            const uploaded = await createAttachable.mutateAsync(body) as Record<string, unknown>
            const savedId = uploaded?.[target.idColumn]
            if (savedId == null) throw new Error('missing id')
            const savedHref = formatSavedHref(target.entityName, String(savedId), target.fileField)
            next = rewritePendingInFields(next, fields, item.id, savedHref)
          } catch {
            toast.error(t('The file {name} could not be uploaded', { name: item.name }))
            next = removePendingFromFields(next, fields, item.id)
          }
        }
        attachments.clearPending()
        return next
      }

      if (recordId) {
        const flushed = await flushUploads(value, recordId)
        await updateRecord.mutateAsync({
          ...flushed,
          [idColumn]: recordId,
        })
      } else {
        created = await createRecord.mutateAsync({
          ...value,
          ...createExtras,
        }) as Record<string, unknown> | undefined
        const newId = created?.[idColumn]
        if (attachments.pending.length > 0 && newId != null) {
          const flushed = await flushUploads(value, String(newId))
          const markdownPatch: Record<string, unknown> = {}
          for (const name of markdownFieldNames(schema)) {
            markdownPatch[name] = flushed[name]
          }
          await updateRecord.mutateAsync({
            ...markdownPatch,
            [idColumn]: newId,
          })
        }
        const labelValue = labelColumn && created ? String(created[labelColumn] || '') : ''
        // Two sentences, not one with the name appended: where the name sits in
        // "Customer Acme created" is a property of the language, not of a space.
        toast.success(
          labelValue
            ? t('{label} {name} created', { label: singularLabel, name: labelValue })
            : t('{label} created', { label: singularLabel }),
        )
      }

      if (recordId) {
        await refetch()
      }

      onClose?.(created)
    } catch (error) {
      console.error('Failed to save record:', error)
      // Error is handled by the mutation hooks and displayed in the form.
      // Re-throw so SchemaForm does not fire onAfterSubmit for a failed save.
      throw error
    }
  }

  return (
    <SchemaForm
      id={formId}
      onBeforeSubmit={onBeforeSubmit}
      onAfterSubmit={onAfterSubmit}
      schema={schema}
      initialValue={effectiveInitialValue}
      onSubmit={handleSubmit}
      formMode={resolvedFormMode}
      parentField={parentField}
      footerContent={mutationError}
      attachables={
        panelAttachables.length > 0 ? (
          <AttachablesPanel
            attachables={panelAttachables}
            parentEntityName={tableName}
            parentRecordId={recordId}
          />
        ) : undefined
      }
    />
  )
}

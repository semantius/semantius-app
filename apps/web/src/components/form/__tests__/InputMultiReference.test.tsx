import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SchemaObject } from 'ajv'
import { AppHarness, bootApp } from '@/test/appHarness'
import { PREFIX, TABLE_PREFIX, db } from '@/test/moduleFixture'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import { parseReferenceTable, referenceSearchFilterQuery } from '@/lib/referenceTable'
import type { EntityMetadata, JsonSchemaProperty } from '@/types/metadata'
import { SchemaForm } from '../SchemaForm'
import { InputMultiReference } from '../InputMultiReference'
import { MultiReferenceLabels } from '../MultiReferenceLabels'
import { referenceLookupUrl } from '@/lib/referenceTable'
import { FormHarness } from './harness'

async function pickableRows(property: JsonSchemaProperty, count: number): Promise<Array<{ key: unknown; label: string }>> {
  const parsed = parseReferenceTable(property.reference_table_name)
  const table = parsed?.table ?? String(property.reference_table_name)
  const idCol = String(property.reference_table_id_column)
  const labelCol = String(property.reference_table_label_column)
  const filterQuery = referenceSearchFilterQuery(parsed?.filter)
  const filterParam = filterQuery ? `&${filterQuery}` : ''
  const res = await db(`/${table}?select=${idCol},${labelCol}&limit=21&offset=0&order=${idCol}.desc${filterParam}`)
  expect(res.ok).toBe(true)
  const rows = (await res.json()) as Record<string, unknown>[]
  const labels = rows.map((row) => String(row[labelCol] ?? ''))
  const picked: Array<{ key: unknown; label: string }> = []
  for (let i = 0; i < rows.length && picked.length < count; i++) {
    const label = labels[i]
    if (
      label !== ''
      && !label.includes(PREFIX)
      && !String(rows[i][idCol]).includes(PREFIX)
      && !String(rows[i][idCol]).startsWith(TABLE_PREFIX)
      && labels.indexOf(label) === labels.lastIndexOf(label)
      && !picked.some((row) => row.label === label)
    ) {
      picked.push({ key: rows[i][idCol], label })
    }
  }
  if (picked.length < count) throw new Error(`no ${count} rows in ${table} with unique, non-empty ${labelCol}`)
  return picked
}

describe('InputMultiReference — labels, search filter, and the submitted keys', () => {
  let attachables: JsonSchemaProperty

  beforeEach(async () => {
    await bootApp()
    const metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'entities' }, testToken())
    attachables = metadata.properties?.attachables_get as JsonSchemaProperty
    expect(attachables.format).toBe('multi-reference')
    expect(attachables.reference_table_name).toMatch(/^entities:/)
  })

  it('looks up each stored id on its own, without the search filter', async () => {
    const parsed = parseReferenceTable(attachables.reference_table_name)
    expect(parsed?.filter).toBeTruthy()
    const [first, second] = await pickableRows(attachables, 2)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const requestUrl = (input: RequestInfo | URL) =>
      new URL(input instanceof Request ? input.url : String(input), window.location.origin)
    try {
      render(
        <AppHarness>
          <FormHarness
            defaultValues={{ attachables: [first.key, second.key] }}
            properties={{ attachables: attachables as unknown as Record<string, unknown> }}
            formMode="edit"
          >
            <InputMultiReference
              name="attachables"
              label={String(attachables.title ?? 'Attachables')}
              inputMode="default"
              schema={attachables as unknown as Record<string, unknown>}
            />
          </FormHarness>
        </AppHarness>,
      )

      expect(await screen.findByRole('button', { name: `Remove ${first.label}` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Remove ${second.label}` })).toBeInTheDocument()

      const idCol = String(attachables.reference_table_id_column)
      const lookups = fetchSpy.mock.calls
        .map(([input]) => requestUrl(input))
        .filter((url) => url.pathname.endsWith(`/${parsed!.table}`) && url.searchParams.get(idCol)?.startsWith('eq.'))
      const lookedUp = new Set(lookups.map((url) => url.searchParams.get(idCol)))
      expect(lookedUp.has(`eq.${first.key}`)).toBe(true)
      expect(lookedUp.has(`eq.${second.key}`)).toBe(true)
      expect(lookups.every((url) => !url.searchParams.has(parsed!.filter!))).toBe(true)
      expect(lookups.some((url) => [...url.searchParams.values()].some((value) => value.startsWith('in.')))).toBe(false)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('searches the target table with the filter from reference_table_name', async () => {
    const parsed = parseReferenceTable(attachables.reference_table_name)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const requestUrl = (input: RequestInfo | URL) =>
      new URL(input instanceof Request ? input.url : String(input), window.location.origin)
    try {
      const user = userEvent.setup()
      render(
        <AppHarness>
          <FormHarness
            defaultValues={{ attachables: [] }}
            properties={{ attachables: attachables as unknown as Record<string, unknown> }}
            formMode="edit"
          >
            <InputMultiReference
              name="attachables"
              label={String(attachables.title ?? 'Attachables')}
              inputMode="default"
              schema={attachables as unknown as Record<string, unknown>}
            />
          </FormHarness>
        </AppHarness>,
      )
      await user.click(screen.getByRole('combobox', { name: new RegExp(`^${String(attachables.title ?? 'Attachables')}`) }))
      await waitFor(() => {
        const search = fetchSpy.mock.calls
          .map(([input]) => requestUrl(input))
          .find((url) => url.pathname.endsWith(`/${parsed!.table}`) && url.searchParams.has('limit'))
        expect(search?.searchParams.get(parsed!.filter!)).toBe('eq.true')
      })
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('submits text keys as text on {field}_set, not on the stored field', async () => {
    const [target] = await pickableRows(attachables, 1)
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <AppHarness>
        <SchemaForm
          schema={{ type: 'object', properties: { attachables_get: attachables as unknown as SchemaObject } }}
          formMode="create"
          onSubmit={onSubmit}
        />
      </AppHarness>,
    )
    await user.click(await screen.findByRole('combobox', { name: new RegExp(`^${String(attachables.title)}`) }))
    await user.click(await screen.findByRole('option', { name: target.label }))
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const submitted = onSubmit.mock.calls[0][0] as Record<string, unknown>
    expect(submitted).not.toHaveProperty('attachables_get')
    expect(submitted.attachables_set).toEqual([target.key])
    expect(typeof (submitted.attachables_set as unknown[])[0]).toBe('string')
  })

  it('does not post _set when the list is left as it was loaded', async () => {
    const [target] = await pickableRows(attachables, 1)
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <AppHarness>
        <SchemaForm
          schema={{ type: 'object', properties: { attachables_get: attachables as unknown as SchemaObject } }}
          formMode="edit"
          initialValue={{ attachables_get: [target.key] }}
          onSubmit={onSubmit}
        />
      </AppHarness>,
    )
    expect(await screen.findByRole('button', { name: `Remove ${target.label}` })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const submitted = onSubmit.mock.calls[0][0] as Record<string, unknown>
    expect(submitted).not.toHaveProperty('attachables_get')
    expect(submitted).not.toHaveProperty('attachables_set')
  })
})

const TARGET_KEYS = [
  'reference_table_id_column',
  'reference_table_label_column',
  'reference_table_singular_label',
  'reference_table_plural_label',
] as const

describe('InputMultiReference — a target entity the user may not see', () => {
  let attachables: Record<string, unknown>
  let stored: unknown[]
  let fetchSpy: MockInstance<typeof fetch>

  const pathOf = (input: RequestInfo | URL) =>
    new URL(input instanceof Request ? input.url : String(input), window.location.origin).pathname

  beforeEach(async () => {
    await bootApp()
    const metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'entities' }, testToken())
    const property = metadata.properties?.attachables_get as JsonSchemaProperty
    const [picked] = await pickableRows(property, 1)
    stored = [picked.key]
    attachables = { ...(property as unknown as Record<string, unknown>) }
    for (const key of TARGET_KEYS) expect(attachables).toHaveProperty(key)
    for (const key of TARGET_KEYS) delete attachables[key]

    fetchSpy = vi.spyOn(globalThis, 'fetch')
  })

  afterEach(() => {
    fetchSpy?.mockRestore()
  })

  it('shows the stored ids, and neither looks them up nor searches the target', async () => {
    const user = userEvent.setup()
    render(
      <AppHarness>
        <FormHarness defaultValues={{ attachables: stored }} properties={{ attachables }} formMode="edit">
          <InputMultiReference
            name="attachables"
            label={String(attachables.title ?? 'Attachables')}
            inputMode="default"
            schema={attachables}
          />
        </FormHarness>
      </AppHarness>,
    )
    const first = String(stored[0])
    expect(await screen.findByText(first, { selector: '.truncate' })).toBeInTheDocument()
    const trigger = screen.getByRole('combobox')
    await user.click(trigger)
    const emptyLabel = String(attachables.reference_table_plural_label ?? attachables.title ?? 'Attachables')
    expect(await screen.findByText(`No ${emptyLabel} found.`)).toBeInTheDocument()
    expect(fetchSpy.mock.calls.some(([input]) => pathOf(input).endsWith('/entities'))).toBe(false)
  })
})

describe('MultiReferenceLabels', () => {
  let attachables: JsonSchemaProperty

  beforeEach(async () => {
    await bootApp()
    const metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'entities' }, testToken())
    attachables = metadata.properties?.attachables_get as JsonSchemaProperty
  })

  it('shows a skeleton while labels load, then the referenced labels', async () => {
    const [first] = await pickableRows(attachables, 1)
    const parsed = parseReferenceTable(attachables.reference_table_name)
    const idUrl = referenceLookupUrl(parsed!.table, String(attachables.reference_table_id_column))
    render(
      <AppHarness>
        <MultiReferenceLabels
          value={[first.key]}
          idUrl={idUrl}
          getRecordId={`\${${attachables.reference_table_id_column}}`}
          renderItem={`\${${attachables.reference_table_label_column}}`}
        />
      </AppHarness>,
    )
    expect(screen.getByRole('status', { name: 'Loading...' })).toBeInTheDocument()
    expect(await screen.findByText(first.label)).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading...' })).not.toBeInTheDocument()
  })

  it('shows a dash when the value is empty', () => {
    render(
      <AppHarness>
        <MultiReferenceLabels value={[]} getRecordId="${id}" renderItem="${label}" />
      </AppHarness>,
    )
    expect(screen.getByText('-')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { AppHarness, bootApp } from '@/test/appHarness'
import { db, deleteVitestModules, moduleFixture } from '@/test/moduleFixture'
import { disableCollector } from '@/i18n/missing'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'
import { InputReferencePolymorph } from '../InputReferencePolymorph'
import { PolymorphLabelText } from '../PolymorphLabelText'
import { FormHarness } from './harness'

const FILE = 'InputReferencePolymorph.test.tsx'

let modules: {
  idColumn: string
  labelColumn: string
  moduleSlug: string
  tableName: string
  id: string
  label: string
}

beforeEach(async () => {
  await bootApp()
  // The fixture's name must not reach the language index.
  disableCollector()
  const metadata = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'modules' }, testToken())
  const idColumn = metadata.table?.id_column
  const labelColumn = metadata.table?.label_column
  const moduleSlug = metadata.table?.module_slug
  const tableName = metadata.table?.table_name
  if (!idColumn || !labelColumn || !moduleSlug || !tableName) {
    throw new Error('modules schema is missing id, label, or module slug')
  }
  const fixture = moduleFixture(FILE)
  const res = await db(`/${tableName}`, { method: 'POST', body: JSON.stringify(fixture) })
  expect(res.ok).toBe(true)
  const [row] = (await res.json()) as Record<string, unknown>[]
  if (!row) throw new Error('could not create a modules row to resolve')
  modules = {
    idColumn,
    labelColumn,
    moduleSlug,
    tableName,
    id: String(row[idColumn]),
    label: String(row[labelColumn]),
  }
})

afterEach(async () => {
  await deleteVitestModules()
})

function renderField(value: unknown, inputMode?: 'hidden' | 'required') {
  return render(
    <AppHarness>
      <FormHarness
        defaultValues={{ target: value }}
        properties={{ target: { type: 'string', format: 'reference-polymorph', title: 'Target' } }}
      >
        <InputReferencePolymorph
          name="target"
          label="Target"
          inputMode={inputMode}
          schema={{ type: 'string', format: 'reference-polymorph' }}
        />
      </FormHarness>
    </AppHarness>,
  )
}

describe('InputReferencePolymorph', () => {
  it('is named by its label and stays read-only', () => {
    renderField('')
    const input = screen.getByRole('textbox', { name: 'Target' })
    expect(input).toBeDisabled()
    expect(input).toHaveAttribute('readonly')
  })

  it('references its description from aria-describedby', () => {
    render(
      <AppHarness>
        <FormHarness defaultValues={{ target: '' }} properties={{ target: { format: 'reference-polymorph' } }}>
          <InputReferencePolymorph
            name="target"
            label="Target"
            description="Record this row points at"
            schema={{ format: 'reference-polymorph' }}
          />
        </FormHarness>
      </AppHarness>,
    )
    expect(screen.getByRole('textbox', { name: 'Target' })).toHaveAccessibleDescription(
      'Record this row points at',
    )
  })

  it('shows a required indicator', () => {
    renderField('', 'required')
    expect(screen.getByText('*')).toBeInTheDocument()
  })

  it('shows the stored value when it is not entity-name:id, without loading', () => {
    renderField('not-a-ref')
    expect(screen.getByRole('textbox', { name: 'Target' })).toHaveValue('not-a-ref')
    expect(screen.queryByRole('status', { name: 'Loading...' })).not.toBeInTheDocument()
  })

  it('shows a skeleton while the label loads, then the referenced label', async () => {
    const value = `${modules.tableName}:${modules.id}`
    renderField(value)
    expect(screen.getByRole('status', { name: 'Loading...' })).toBeInTheDocument()
    expect(await screen.findByDisplayValue(modules.label)).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading...' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Target' })).toBeDisabled()
  })

  it('offers an open-in-new-tab link to the referenced record', async () => {
    const value = `${modules.tableName}:${modules.id}`
    renderField(value)
    const link = await screen.findByRole('link', { name: 'Open Target in a new tab' })
    expect(link).toHaveAttribute(
      'href',
      `/${modules.moduleSlug}/${modules.tableName}/${encodeURIComponent(modules.id)}`,
    )
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('falls back to the stored value when the entity does not exist', async () => {
    renderField('not_a_real_entity_zzzx:1')
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Target' })).toHaveValue('not_a_real_entity_zzzx:1')
    })
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('hides the control when inputMode is hidden', () => {
    renderField(`${modules.tableName}:${modules.id}`, 'hidden')
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(document.querySelector('input[type="hidden"][name="target"]')).toHaveValue(
      `${modules.tableName}:${modules.id}`,
    )
  })
})

describe('PolymorphLabelText', () => {
  it('shows a skeleton while the label loads, then the referenced label', async () => {
    const value = `${modules.tableName}:${modules.id}`
    render(
      <AppHarness>
        <PolymorphLabelText value={value} />
      </AppHarness>,
    )
    expect(screen.getByRole('status', { name: 'Loading...' })).toBeInTheDocument()
    expect(await screen.findByText(modules.label)).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading...' })).not.toBeInTheDocument()
  })

  it('shows a dash when the value is empty', () => {
    render(
      <AppHarness>
        <PolymorphLabelText value="" />
      </AppHarness>,
    )
    expect(screen.getByText('-')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows the stored value when the entity does not exist', async () => {
    render(
      <AppHarness>
        <PolymorphLabelText value="not_a_real_entity_zzzx:1" />
      </AppHarness>,
    )
    await waitFor(() => {
      expect(screen.getByText('not_a_real_entity_zzzx:1')).toBeInTheDocument()
    })
  })
})

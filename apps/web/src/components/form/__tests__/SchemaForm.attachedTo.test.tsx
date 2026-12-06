import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SchemaObject } from 'ajv'
import { AppHarness, bootApp } from '@/test/appHarness'
import { db, deleteVitestModules, moduleFixture } from '@/test/moduleFixture'
import { disableCollector } from '@/i18n/missing'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'
import { SchemaForm, type FormMode } from '../SchemaForm'

/**
 * `attached_to` on an attachable entity (tasks, comments, files): the record's
 * parent as `<table>:<key>`, set on create and never changed. The form shows
 * it read-only, with a link to the parent, and never sends it back (91025).
 * The property mirrors what `get_schema` answers for `tasks.attached_to`.
 */

const FILE = 'SchemaForm.attachedTo.test.tsx'

const SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    title: { type: 'string', format: 'text', title: 'Title' },
    attached_to: {
      type: 'string',
      format: 'reference-polymorph',
      ctype: 'attached_to',
      title: 'Attached to',
      inputMode: 'default',
    },
    is_parent: { type: 'boolean', format: 'boolean', title: 'Is parent' },
  },
}

let parent: { ref: string; label: string; href: string }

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
  const res = await db(`/${tableName}`, { method: 'POST', body: JSON.stringify(moduleFixture(FILE)) })
  expect(res.ok).toBe(true)
  const [row] = (await res.json()) as Record<string, unknown>[]
  if (!row) throw new Error('could not create a modules row to attach to')
  const id = String(row[idColumn])
  parent = {
    ref: `${tableName}:${id}`,
    label: String(row[labelColumn]),
    href: `/${moduleSlug}/${tableName}/${encodeURIComponent(id)}`,
  }
})

afterEach(async () => {
  await deleteVitestModules()
})

function renderForm(formMode: FormMode, onSubmit = vi.fn()) {
  render(
    <AppHarness>
      <SchemaForm
        schema={SCHEMA}
        formMode={formMode}
        initialValue={{ title: 'Call back', attached_to: parent.ref, is_parent: true }}
        onSubmit={onSubmit}
      />
    </AppHarness>,
  )
  return onSubmit
}

describe('SchemaForm attached_to', () => {
  it('shows the parent read-only with a link to it on an existing record', async () => {
    renderForm('edit')
    const input = screen.getByRole('textbox', { name: 'Attached to' })
    expect(input).toHaveAttribute('readonly')
    expect(input).toBeDisabled()
    await waitFor(() => expect(input).toHaveValue(parent.label))
    const link = screen.getByRole('link', { name: 'Open Attached to in a new tab' })
    expect(link).toHaveAttribute('href', parent.href)
  })

  it('shows the parent in view mode too', async () => {
    renderForm('view')
    const input = screen.getByRole('textbox', { name: 'Attached to' })
    await waitFor(() => expect(input).toHaveValue(parent.label))
    expect(screen.getByRole('link', { name: 'Open Attached to in a new tab' })).toHaveAttribute('href', parent.href)
  })

  it('never sends attached_to or is_parent on a save', async () => {
    const user = userEvent.setup()
    const onSubmit = renderForm('edit')
    await screen.findByDisplayValue(parent.label)
    await user.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    const body = onSubmit.mock.calls[0][0] as Record<string, unknown>
    expect(body).toEqual(expect.objectContaining({ title: 'Call back' }))
    expect(body).not.toHaveProperty('attached_to')
    expect(body).not.toHaveProperty('is_parent')
  })

  it('leaves attached_to off an add-record form', async () => {
    renderForm('create')
    await screen.findByRole('button', { name: 'Submit' })
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Attached to' })).not.toBeInTheDocument()
  })

  it('never draws is_parent', async () => {
    renderForm('edit')
    await screen.findByDisplayValue(parent.label)
    expect(screen.queryByText('Is parent')).not.toBeInTheDocument()
  })
})

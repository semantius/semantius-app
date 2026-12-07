import { beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { DataFormPage } from './DataFormPage'
import { bootApp, renderInApp } from '@/test/appHarness'
import { testToken } from '@/test/session'
import { db } from '@/test/moduleFixture'
import { callRpc } from '@/lib/apiClient'
import type { Attachable, EntityMetadata } from '@/types/metadata'

const CUSTOMER_ATTACHABLES: Attachable[] = [
  {
    entity_name: 'comments',
    singular_label: 'Comment',
    plural_label: 'Comments',
    icon_name: 'message-square',
    view_permission: 'public:read',
    edit_permission: 'public:write',
  },
  {
    entity_name: 'files',
    singular_label: 'File',
    plural_label: 'Files',
    icon_name: 'paperclip',
    view_permission: 'public:read',
    edit_permission: 'public:write',
  },
  {
    entity_name: 'tasks',
    singular_label: 'Task',
    plural_label: 'Tasks',
    icon_name: 'list-checks',
    view_permission: 'public:read',
    edit_permission: 'public:write',
  },
]

function schema(attachables?: Attachable[]): EntityMetadata {
  return {
    type: 'object',
    properties: {
      name: { type: 'string', format: 'text', title: 'Name' },
    },
    table: {
      table_name: 'customers',
      singular: 'customer',
      plural: 'customers',
      singular_label: 'Customer',
      plural_label: 'Customers',
      module_slug: 'nwind',
      id_column: 'id',
      label_column: 'name',
    },
    attachables,
  }
}

describe('DataFormPage attachables', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('renders a tab per attachable on an existing-record form', async () => {
    renderInApp(<DataFormPage schema={schema(CUSTOMER_ATTACHABLES)} formMode="edit" />)
    expect(await screen.findByRole('tab', { name: 'Comments' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Files' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Tasks' })).toBeTruthy()
    expect(await screen.findByText('No Comments found')).toBeTruthy()
  })

  it('does not show the panel on an add-record form', async () => {
    renderInApp(<DataFormPage schema={schema(CUSTOMER_ATTACHABLES)} formMode="create" />)
    await screen.findByRole('button', { name: 'Submit' })
    expect(screen.queryByRole('complementary', { name: 'Attachables' })).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('does not show the panel when attachables is empty', async () => {
    renderInApp(<DataFormPage schema={schema([])} formMode="edit" />)
    await screen.findByRole('button', { name: 'Submit' })
    expect(screen.queryByRole('complementary', { name: 'Attachables' })).toBeNull()
  })

  it('does not show the panel when attachables is missing', async () => {
    renderInApp(<DataFormPage schema={schema()} formMode="edit" />)
    await screen.findByRole('button', { name: 'Submit' })
    expect(screen.queryByRole('complementary', { name: 'Attachables' })).toBeNull()
  })
})

describe('DataFormPage multi-reference', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('loads junction keys on an existing record, which a default GET omits', async () => {
    const roles = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'roles' }, testToken())
    const idColumn = roles.table?.id_column
    if (!idColumn) throw new Error('roles has no id column')
    const res = await db(`/roles?select=${idColumn},permission_names_get`)
    expect(res.ok).toBe(true)
    const rows = (await res.json()) as Array<Record<string, unknown>>
    const row = rows.find((candidate) => Array.isArray(candidate.permission_names_get) && candidate.permission_names_get.length > 0)
    if (!row) throw new Error('no role with permission_names_get to load')
    const stored = String((row.permission_names_get as unknown[])[0])

    renderInApp(<DataFormPage schema={roles} recordId={String(row[idColumn])} formMode="edit" />)
    expect(await screen.findByRole('button', { name: `Remove ${stored}` })).toBeInTheDocument()
  })
})

import { beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { DataFormPage } from './DataFormPage'
import { bootApp, renderInApp } from '@/test/appHarness'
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
    expect(screen.getByRole('tabpanel')).toHaveTextContent('comments')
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

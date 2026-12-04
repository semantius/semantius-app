import { beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AttachablesPanel } from '../AttachablesPanel'
import { bootApp, renderInApp } from '@/test/appHarness'
import type { Attachable } from '@/types/metadata'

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

describe('AttachablesPanel', () => {
  beforeEach(async () => {
    await bootApp()
  })

  it('renders a line tab per attachable, using the plural label', async () => {
    renderInApp(<AttachablesPanel attachables={CUSTOMER_ATTACHABLES} />)
    const tabs = await screen.findAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Comments', 'Files', 'Tasks'])
    expect(screen.getByRole('tablist')).toHaveAttribute('data-variant', 'line')
  })

  it('puts icon_name to the left of the label when present', async () => {
    renderInApp(<AttachablesPanel attachables={CUSTOMER_ATTACHABLES} />)
    const comments = await screen.findByRole('tab', { name: 'Comments' })
    await waitFor(() => expect(comments.querySelector('svg')).not.toBeNull())
    expect(comments.firstElementChild?.tagName.toLowerCase()).toBe('svg')
    expect(comments).toHaveTextContent('Comments')
  })

  it('omits an icon when icon_name is absent', async () => {
    renderInApp(
      <AttachablesPanel
        attachables={[{ entity_name: 'notes', singular_label: 'Note', plural_label: 'Notes' }]}
      />,
    )
    expect((await screen.findByRole('tab', { name: 'Notes' })).querySelector('svg')).toBeNull()
  })

  it('shows the empty state for the active tab when there is no parent record', async () => {
    const ui = userEvent.setup()
    renderInApp(<AttachablesPanel attachables={CUSTOMER_ATTACHABLES} />)
    expect(await screen.findByText('No Comments found')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add Comment' })).toBeNull()

    await ui.click(screen.getByRole('tab', { name: 'Files' }))
    expect(await screen.findByText('No Files found')).toBeTruthy()

    await ui.click(screen.getByRole('tab', { name: 'Tasks' }))
    expect(await screen.findByText('No Tasks found')).toBeTruthy()
  })
})

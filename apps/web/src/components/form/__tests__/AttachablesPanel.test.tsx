import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AttachablesPanel } from '../AttachablesPanel'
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
  it('renders a line tab per attachable, using the plural label', () => {
    render(<AttachablesPanel attachables={CUSTOMER_ATTACHABLES} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Comments', 'Files', 'Tasks'])
    expect(screen.getByRole('tablist')).toHaveAttribute('data-variant', 'line')
  })

  it('puts icon_name to the left of the label when present', async () => {
    render(<AttachablesPanel attachables={CUSTOMER_ATTACHABLES} />)
    const comments = screen.getByRole('tab', { name: 'Comments' })
    await waitFor(() => expect(comments.querySelector('svg')).not.toBeNull())
    expect(comments.firstElementChild?.tagName.toLowerCase()).toBe('svg')
    expect(comments).toHaveTextContent('Comments')
  })

  it('omits an icon when icon_name is absent', () => {
    render(
      <AttachablesPanel
        attachables={[{ entity_name: 'notes', singular_label: 'Note', plural_label: 'Notes' }]}
      />,
    )
    expect(screen.getByRole('tab', { name: 'Notes' }).querySelector('svg')).toBeNull()
  })

  it('renders the active attachable entity_name, and switches with the tab', async () => {
    const ui = userEvent.setup()
    render(<AttachablesPanel attachables={CUSTOMER_ATTACHABLES} />)
    expect(screen.getByRole('tabpanel')).toHaveTextContent('comments')

    await ui.click(screen.getByRole('tab', { name: 'Files' }))
    expect(screen.getByRole('tabpanel')).toHaveTextContent('files')

    await ui.click(screen.getByRole('tab', { name: 'Tasks' }))
    expect(screen.getByRole('tabpanel')).toHaveTextContent('tasks')
  })
})

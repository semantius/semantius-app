import { useState, type ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import { APIMultiSelect } from '../api-multi-select'

type Row = { id: string; name: string }
const ROWS: Row[] = [
  { id: '1', name: 'Ada' },
  { id: '2', name: 'Grace' },
  { id: '3', name: 'Katherine' },
]

function renderSelect(props: Partial<ComponentProps<typeof APIMultiSelect<Row>>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <APIMultiSelect<Row>
          label="Owners"
          value={[]}
          onChange={() => {}}
          getRecordId={(r) => r.id}
          renderItem={(r) => r.name}
          fetcher={async () => ROWS}
          recordFetcher={async (id) => ROWS.find((r) => r.id === id) ?? null}
          id="owners"
          {...props}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

describe('APIMultiSelect', () => {
  it('renders remove buttons OUTSIDE the combobox trigger', async () => {
    renderSelect({ value: ['1'] })
    const remove = await screen.findByRole('button', { name: 'Remove Ada' })
    expect(screen.getByRole('combobox').contains(remove)).toBe(false)
  })

  it('keeps the remove button out of the trigger accessible name', async () => {
    renderSelect({ value: ['1'], 'aria-labelledby': 'owners-label' })
    render(<span id="owners-label">Owners</span>)
    await screen.findByRole('button', { name: 'Remove Ada' })
    expect(screen.getByRole('combobox')).not.toHaveAccessibleName(/Remove Ada/)
    expect(screen.getByRole('combobox')).toHaveAccessibleName(/Owners/)
  })

  it('shows a skeleton until every selected label has loaded', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    renderSelect({
      value: ['1', '2'],
      recordFetcher: async (id) => {
        await gate
        return ROWS.find((r) => r.id === id) ?? null
      },
    })
    expect(screen.getByRole('status', { name: 'Loading...' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Ada' })).not.toBeInTheDocument()
    release()
    expect(await screen.findByRole('button', { name: 'Remove Ada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Grace' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading...' })).not.toBeInTheDocument()
  })

  it('toggles a second value without closing the list', async () => {
    const user = userEvent.setup()
    function Controlled() {
      const [value, setValue] = useState<string[]>(['1'])
      return (
        <APIMultiSelect<Row>
          label="Owners"
          value={value}
          onChange={setValue}
          getRecordId={(r) => r.id}
          renderItem={(r) => r.name}
          fetcher={async () => ROWS}
          recordFetcher={async (id) => ROWS.find((r) => r.id === id) ?? null}
          id="owners"
        />
      )
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <Controlled />
        </TooltipProvider>
      </QueryClientProvider>,
    )
    await screen.findByRole('button', { name: 'Remove Ada' })
    const trigger = screen.getByRole('combobox')
    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: 'Grace' }))
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByRole('button', { name: 'Remove Grace' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Ada' })).toBeInTheDocument()
  })

  it('removes a chip and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    function Controlled() {
      const [value, setValue] = useState<string[]>(['1'])
      return (
        <APIMultiSelect<Row>
          label="Owners"
          value={value}
          onChange={setValue}
          getRecordId={(r) => r.id}
          renderItem={(r) => r.name}
          fetcher={async () => ROWS}
          recordFetcher={async (id) => ROWS.find((r) => r.id === id) ?? null}
          id="owners"
        />
      )
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <Controlled />
        </TooltipProvider>
      </QueryClientProvider>,
    )
    const trigger = screen.getByRole('combobox')
    await user.click(await screen.findByRole('button', { name: 'Remove Ada' }))
    await waitFor(() => expect(screen.queryByText('Ada')).not.toBeInTheDocument())
    expect(document.activeElement).toBe(trigger)
  })

  it('does not put an open-in-new-tab icon on a chip', async () => {
    renderSelect({
      value: ['1'],
      recordUrl: '/admin/users/${id}',
      recordLabel: 'User',
    })
    expect(await screen.findByRole('button', { name: 'Remove Ada' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open User in a new tab' })).not.toBeInTheDocument()
  })

  it('shows an Add action at the bottom of the list only when addUrl and addLabel are set', async () => {
    const user = userEvent.setup()
    renderSelect({ addUrl: '/admin/users/create', addLabel: 'Add User' })
    expect(screen.queryByRole('link', { name: 'Add User' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('combobox'))
    const add = await screen.findByRole('link', { name: 'Add User' })
    expect(add).toHaveAttribute('href', '/admin/users/create')
  })

  it('keeps a fixed-width list when the chevron trigger has shrunk beside chips', async () => {
    const user = userEvent.setup()
    renderSelect({ value: ['1', '2', '3'] })
    await screen.findByRole('button', { name: 'Remove Ada' })
    const trigger = screen.getByRole('combobox')
    await user.click(trigger)
    await waitFor(() => {
      const listId = trigger.getAttribute('aria-controls')
      expect(listId).toBeTruthy()
      const list = document.getElementById(listId!)
      expect(list).not.toBeNull()
      const popup = list!.closest('[data-slot="popover-content"]')
      expect(popup).not.toBeNull()
      expect(popup!.getBoundingClientRect().width).toBeGreaterThanOrEqual(250)
    })
  })

  it('points aria-controls at an element that actually exists', async () => {
    const user = userEvent.setup()
    renderSelect()
    const trigger = screen.getByRole('combobox')
    expect(trigger).not.toHaveAttribute('aria-controls')
    await user.click(trigger)
    await waitFor(() => {
      const listId = trigger.getAttribute('aria-controls')
      expect(listId).toBeTruthy()
      expect(document.getElementById(listId!)).not.toBeNull()
    })
  })
})

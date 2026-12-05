import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataTableRoot } from '../core'
import { DataTableFilterMenu } from '../components/data-table-filter-menu'
import type { DataTableColumnDef, ExtendedColumnFilter } from '../types'
import type { PresetFilter } from '@/lib/filterColumns'

type Row = { name: string; email: string }
type Filter = ExtendedColumnFilter<Row>

const columns: DataTableColumnDef<Row>[] = [
  { id: 'name', accessorKey: 'name', header: 'Name', enableColumnFilter: true, meta: { label: 'Name', variant: 'text' } },
  { id: 'email', accessorKey: 'email', header: 'Email', enableColumnFilter: true, meta: { label: 'Email', variant: 'text' } },
]

const presets: PresetFilter[] = [
  { id: 'is_active_user', label: 'Active users', description: 'People who can sign in' },
  { id: 'is_active_agent', label: 'Active agents' },
]

const activeUsers: Filter = {
  id: 'is_active_user' as keyof Row & string,
  value: 'true',
  variant: 'boolean',
  operator: 'eq',
  joinOperator: 'and',
  filterId: 'url-filter-is_active_user-eq-0',
}

const nameFilter: Filter = {
  id: 'name',
  value: 'Ada',
  variant: 'text',
  operator: 'ilike',
  joinOperator: 'and',
  filterId: 'url-filter-name-ilike-0',
}

function Harness({
  initial,
  presetFilters = presets,
  onChange,
}: {
  initial: Filter[]
  presetFilters?: PresetFilter[]
  onChange?: (filters: Filter[]) => void
}) {
  const [filters, setFilters] = useState<Filter[]>(initial)
  return (
    <DataTableRoot<Row, unknown> columns={columns} data={[]} config={{ manualFiltering: true }}>
      <DataTableFilterMenu
        filters={filters}
        presetFilters={presetFilters}
        onFiltersChange={next => {
          const value = next ?? []
          setFilters(value)
          onChange?.(value)
        }}
      />
    </DataTableRoot>
  )
}

async function openMenu() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /filter/i }))
  return { user, dialog: await screen.findByRole('dialog') }
}

describe('TableFilterMenu predefined filters', () => {
  it('shows no tabs when the entity has no predefined filters', async () => {
    render(<Harness initial={[]} presetFilters={[]} />)
    const { dialog } = await openMenu()
    expect(within(dialog).queryByRole('tab')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add filter' })).toBeInTheDocument()
  })

  it('opens on Select when nothing is filtered, and selecting adds <id> eq true', async () => {
    const onChange = vi.fn()
    render(<Harness initial={[]} onChange={onChange} />)
    const { user, dialog } = await openMenu()

    expect(within(dialog).getByRole('tab', { name: 'Select' })).toHaveAttribute('aria-selected', 'true')
    const option = within(dialog).getByRole('button', { name: /active users/i })
    expect(option).toHaveAttribute('aria-pressed', 'false')

    await user.click(option)
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'is_active_user', operator: 'eq', value: 'true', variant: 'boolean' }),
    ])
    expect(within(dialog).getByRole('button', { name: /active users/i })).toHaveAttribute('aria-pressed', 'true')

    // Choosing another replaces it; choosing the selected one clears it.
    await user.click(within(dialog).getByRole('button', { name: /active agents/i }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'is_active_agent' })])
    await user.click(within(dialog).getByRole('button', { name: /active agents/i }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('opens on Select when a deep link carries a predefined filter', async () => {
    render(<Harness initial={[activeUsers, nameFilter]} />)
    const { dialog } = await openMenu()
    expect(within(dialog).getByRole('tab', { name: 'Select' })).toHaveAttribute('aria-selected', 'true')
    expect(within(dialog).getByRole('button', { name: /active users/i })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens on Custom when only column filters are active, and keeps the preset out of it', async () => {
    const onChange = vi.fn()
    render(<Harness initial={[nameFilter]} onChange={onChange} />)
    const { user, dialog } = await openMenu()

    expect(within(dialog).getByRole('tab', { name: 'Custom' })).toHaveAttribute('aria-selected', 'true')
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1)

    // Selecting a preset keeps the custom filter beside it.
    await user.click(within(dialog).getByRole('tab', { name: 'Select' }))
    await user.click(within(dialog).getByRole('button', { name: /active users/i }))
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'is_active_user' }),
      expect.objectContaining({ id: 'name' }),
    ])

    // Custom still lists only the column filter, and its field picker offers
    // only grid columns.
    await user.click(within(dialog).getByRole('tab', { name: 'Custom' }))
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1)
    await user.click(within(dialog).getByTitle('Select field to filter'))
    const options = await screen.findAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual(['Name', 'Email'])

    // Reset clears the custom filters and leaves the selected preset alone.
    await user.keyboard('{Escape}')
    await user.click(within(dialog).getByRole('button', { name: 'Reset filters' }))
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'is_active_user' })])
  })
})

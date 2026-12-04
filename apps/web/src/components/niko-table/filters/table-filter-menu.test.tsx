import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { DataTableRoot } from '../core'
import { DataTableFilterMenu } from '../components/data-table-filter-menu'
import type { DataTableColumnDef, ExtendedColumnFilter } from '../types'
import { filterMenuTabFor } from './table-filter-menu'

type Row = { name: string; active_users?: boolean }

const columns: DataTableColumnDef<Row>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    enableColumnFilter: true,
    meta: { label: 'Name', variant: 'text' },
  },
]

const filterColumns = [{ id: 'active_users', label: 'Active users' }]

const activeFilter: ExtendedColumnFilter<Row> = {
  id: 'active_users',
  value: 'true',
  variant: 'boolean',
  operator: 'eq',
  joinOperator: 'and',
  filterId: 'url-active-filter',
}

function FilterHarness({
  initialFilters = [],
}: {
  initialFilters?: ExtendedColumnFilter<Row>[]
}) {
  const [filters, setFilters] = useState(initialFilters)
  return (
    <DataTableRoot<Row, unknown> columns={columns} data={[]}>
      <DataTableFilterMenu
        autoOptions={false}
        filters={filters}
        onFiltersChange={next => setFilters(next ?? [])}
        filterColumns={filterColumns}
      />
      <output data-testid="filter-state">
        {JSON.stringify(filters.map(({ filterId: _filterId, ...filter }) => filter))}
      </output>
    </DataTableRoot>
  )
}

describe('filter column menu', () => {
  it('chooses Select for a filter-column deeplink and empty filters, Custom otherwise', () => {
    expect(filterMenuTabFor([], filterColumns)).toBe('select')
    expect(filterMenuTabFor([activeFilter], filterColumns)).toBe('select')
    expect(filterMenuTabFor([{ id: 'name' }], filterColumns)).toBe('custom')
  })

  it('applies and clears a filter column as an equals-true filter', async () => {
    const user = userEvent.setup()
    render(<FilterHarness />)

    await user.click(screen.getByRole('button', { name: 'Filter' }))
    expect(screen.getByRole('tab', { name: 'Select' })).toHaveAttribute('aria-selected', 'true')

    const activeUsers = screen.getByRole('button', { name: 'Active users' })
    await user.click(activeUsers)

    expect(activeUsers).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('filter-state')).toHaveTextContent(
      JSON.stringify([
        {
          id: 'active_users',
          value: 'true',
          variant: 'boolean',
          operator: 'eq',
          joinOperator: 'and',
        },
      ]),
    )

    await user.click(activeUsers)
    expect(screen.getByTestId('filter-state')).toHaveTextContent('[]')
  })

  it('restores the Select tab for a deeplinked filter column', async () => {
    const user = userEvent.setup()
    render(<FilterHarness initialFilters={[activeFilter]} />)

    await user.click(screen.getByRole('button', { name: /Filter/ }))
    expect(screen.getByRole('tab', { name: 'Select' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Active users' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps filter columns out of the Custom field picker', async () => {
    const user = userEvent.setup()
    render(
      <FilterHarness
        initialFilters={[
          {
            id: 'name',
            value: 'John',
            variant: 'text',
            operator: 'ilike',
            joinOperator: 'and',
            filterId: 'name-filter',
          },
        ]}
      />,
    )

    await user.click(screen.getByRole('button', { name: /Filter/ }))
    expect(screen.getByRole('tab', { name: 'Custom' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByTitle('Select field to filter'))

    expect(screen.getByRole('option', { name: 'Name' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Active users' })).not.toBeInTheDocument()
  })

  it('returns to Select when the last custom filter is cleared', async () => {
    const user = userEvent.setup()
    render(
      <FilterHarness
        initialFilters={[
          {
            id: 'name',
            value: 'John',
            variant: 'text',
            operator: 'ilike',
            joinOperator: 'and',
            filterId: 'name-filter',
          },
        ]}
      />,
    )

    await user.click(screen.getByRole('button', { name: /Filter/ }))
    expect(screen.getByRole('tab', { name: 'Custom' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('button', { name: 'Reset filters' }))

    expect(screen.getByRole('tab', { name: 'Select' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('filter-state')).toHaveTextContent('[]')
  })
})

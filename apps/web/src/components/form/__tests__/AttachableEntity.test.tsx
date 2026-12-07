import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormPage } from '@/components/data-table-view/DataFormPage'
import { bootApp, renderInApp } from '@/test/appHarness'
import { db } from '@/test/moduleFixture'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'

/**
 * The attachable panel against a real parent record: schema-driven tabs, the
 * `_links!inner()` list, empty/grid, add-in-a-modal, and a tab switch.
 *
 * `projects` is the parent every tests tenant has (comments, files, tasks).
 * Northwind `customers` is not on this tenant.
 */
describe('AttachableEntity records', () => {
  let fetchSpy: MockInstance<typeof fetch>
  let parent: EntityMetadata
  let recordId: string

  beforeEach(async () => {
    await bootApp()
    parent = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'projects' }, testToken())
    const idColumn = parent.table?.id_column
    expect(idColumn).toBeTruthy()
    const rows = (await (await db(`/projects?select=${idColumn}&limit=1`)).json()) as Record<string, unknown>[]
    expect(rows.length).toBeGreaterThan(0)
    recordId = String(rows[0][idColumn as string])
    fetchSpy = vi.spyOn(globalThis, 'fetch')
  })

  it('lists linked rows for the parent record and opens add in a modal', async () => {
    expect(parent.attachables?.length).toBeGreaterThan(0)
    const first = parent.attachables![0]
    const ui = userEvent.setup()
    const moduleSlug = parent.table?.module_slug || 'team-workspace'

    renderInApp(
      <DataFormPage schema={parent} recordId={recordId} formMode="edit" />,
      { initialEntries: [`/${moduleSlug}/projects/${recordId}/view`], anyPath: true },
    )

    await screen.findByRole('tab', { name: first.plural_label })

    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
    }, { timeout: 15_000 })

    const panel = screen.getByRole('tabpanel')
    const empty = screen.queryByText(`No ${first.plural_label} found`)
    const table = panel.querySelector('table')
    expect(empty || table).toBeTruthy()

    const attachableSchema = await callRpc<EntityMetadata>(
      'get_schema',
      { p_table_name: first.entity_name },
      testToken(),
    )
    const orderColumn = attachableSchema.table?.order_column
    const attachableId = attachableSchema.table?.id_column || 'id'
    const expectedOrder = orderColumn ? `${orderColumn}.asc` : `${attachableId}.desc`

    await waitFor(() => {
      const requested = fetchSpy.mock.calls.some(([input]) => {
        const url = String(input)
        return (
          url.includes(`/${first.entity_name}?`) &&
          url.includes(`${first.entity_name}_links!inner()`) &&
          url.includes(`${first.entity_name}_links.attached_to=eq.`) &&
          url.includes(`order=${expectedOrder}`)
        )
      })
      expect(requested).toBe(true)
    })

    const add = await screen.findByRole('button', { name: `Add ${first.singular_label}` })
    await ui.click(add)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(`New ${first.singular_label}`)
    await waitFor(() => expect(dialog.querySelector('form')).toBeTruthy())

    await ui.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const second = parent.attachables![1]
    expect(second).toBeTruthy()
    await ui.click(screen.getByRole('tab', { name: second.plural_label }))
    await waitFor(() => {
      expect(
        document.querySelector('[data-slot=attachable-skeleton]') ||
          screen.queryByText(`No ${second.plural_label} found`) ||
          screen.getByRole('tabpanel').querySelector('table'),
      ).toBeTruthy()
    })
    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
    }, { timeout: 15_000 })
    expect(screen.getByRole('tab', { name: second.plural_label })).toHaveAttribute('data-active')
  })
})

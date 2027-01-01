import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormPage } from '@/components/data-table-view/DataFormPage'
import { bootApp, renderInApp } from '@/test/appHarness'
import { PREFIX, db } from '@/test/moduleFixture'
import { testToken } from '@/test/session'
import { callRpc } from '@/lib/apiClient'
import type { EntityMetadata } from '@/types/metadata'

/**
 * The attachable panel against a real customer: schema-driven tabs, the
 * `_links!inner()` list, empty/grid, add-in-a-modal, and a tab switch.
 */
describe('AttachableEntity records', () => {
  let fetchSpy: MockInstance<typeof fetch>
  let customers: EntityMetadata
  let recordId: string

  beforeEach(async () => {
    await bootApp()
    customers = await callRpc<EntityMetadata>('get_schema', { p_table_name: 'customers' }, testToken())
    const idColumn = customers.table?.id_column
    expect(idColumn).toBeTruthy()
    const rows = (await (await db(`/customers?select=${idColumn}&limit=1`)).json()) as Record<string, unknown>[]
    expect(rows.length).toBeGreaterThan(0)
    recordId = String(rows[0][idColumn as string])
    fetchSpy = vi.spyOn(globalThis, 'fetch')
  })

  it('lists linked rows for the parent record and opens add in a modal', async () => {
    expect(customers.attachables?.length).toBeGreaterThan(0)
    const first = customers.attachables![0]
    const ui = userEvent.setup()

    renderInApp(
      <DataFormPage schema={customers} recordId={recordId} formMode="edit" />,
      { initialEntries: [`/nwind/customers/${recordId}/view`], anyPath: true },
    )

    await screen.findByRole('tab', { name: first.plural_label })

    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
    }, { timeout: 15_000 })

    const attachables = screen.getByRole('complementary', { name: 'Attachables' })
    const entity = attachables.querySelector('[data-slot=attachable-entity]')
    expect(entity).toBeTruthy()
    if (first.entity_name === 'comments') {
      expect(entity!.querySelector('[data-slot=comments-thread]')).toBeTruthy()
      expect(entity!.querySelector('table')).toBeNull()
      expect(screen.queryByRole('button', { name: `Add ${first.singular_label}` })).toBeNull()
    } else {
      const empty = screen.queryByText(`No ${first.plural_label} found`)
      const table = entity!.querySelector('table')
      expect(empty || table).toBeTruthy()
    }

    const second = customers.attachables![1]
    expect(second).toBeTruthy()
    await ui.click(screen.getByRole('tab', { name: second.plural_label }))
    await waitFor(() => {
      expect(
        document.querySelector('[data-slot=attachable-skeleton]') ||
          screen.queryByText(`No ${second.plural_label} found`) ||
          screen.getByRole('complementary', { name: 'Attachables' }).querySelector('[data-slot=attachable-entity] table'),
      ).toBeTruthy()
    })
    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
    }, { timeout: 15_000 })
    expect(screen.getByRole('tab', { name: second.plural_label })).toHaveAttribute('data-active')

    const attachableSchema = await callRpc<EntityMetadata>(
      'get_schema',
      { p_table_name: second.entity_name },
      testToken(),
    )
    const orderColumn = attachableSchema.table?.order_column
    const attachableId = attachableSchema.table?.id_column || 'id'
    const expectedOrder = orderColumn ? `${orderColumn}.asc` : `${attachableId}.desc`

    await waitFor(() => {
      const requested = fetchSpy.mock.calls.some(([input]) => {
        const url = String(input)
        return (
          url.includes(`/${second.entity_name}?`) &&
          url.includes(`${second.entity_name}_links!inner()`) &&
          url.includes(`${second.entity_name}_links.attached_to=eq.`) &&
          url.includes(`order=${expectedOrder}`)
        )
      })
      expect(requested).toBe(true)
    })

    const add = await screen.findByRole('button', { name: `Add ${second.singular_label}` })
    await ui.click(add)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(`New ${second.singular_label}`)
    await waitFor(() => expect(dialog.querySelector('form')).toBeTruthy())

    await ui.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

function tasksListUrls(fetchSpy: MockInstance<typeof fetch>): string[] {
  return fetchSpy.mock.calls
    .map(([input]) => String(input))
    .filter((url) => {
      const path = new URL(url, 'http://local').pathname
      return path.endsWith('/tasks') && url.includes('tasks_links!inner()')
    })
}

/**
 * A record with both `tasks` and `onboarding_tasks` switched on must not list
 * ONT rows on the Tasks tab. A host with only `tasks` among the task family
 * keeps showing every linked task.
 */
describe('AttachableEntity is_a tabs', () => {
  let fetchSpy: MockInstance<typeof fetch>
  let taskId: string | undefined

  beforeEach(async () => {
    await bootApp()
    fetchSpy = vi.spyOn(globalThis, 'fetch')
    taskId = undefined
  })

  afterEach(async () => {
    fetchSpy.mockRestore()
    if (taskId) await db(`/tasks?id=eq.${encodeURIComponent(taskId)}`, { method: 'DELETE' })
  })

  it('leaves is_a rows out of the tasks tab when onboarding_tasks has its own tab', async () => {
    const onboardings = await callRpc<EntityMetadata>(
      'get_schema',
      { p_table_name: 'onboardings' },
      testToken(),
    )
    expect(onboardings.attachables?.map((item) => item.entity_name)).toEqual(
      expect.arrayContaining(['tasks', 'onboarding_tasks']),
    )
    const title = `${PREFIX}isa_tab_${crypto.randomUUID().slice(0, 8)}`
    const created = await db('/tasks', {
      method: 'POST',
      body: JSON.stringify({ title, status: 10, priority: 30, attached_to: 'onboardings:1' }),
    })
    expect(created.ok, await created.clone().text()).toBe(true)
    const [row] = (await created.json()) as { id: string }[]
    taskId = row.id

    const ui = userEvent.setup()
    const { queryClient } = renderInApp(
      <DataFormPage schema={onboardings} recordId="1" formMode="edit" />,
      { initialEntries: ['/hcm/onboardings/1/view'], anyPath: true },
    )

    await ui.click(await screen.findByRole('tab', { name: 'Tasks' }))
    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
    }, { timeout: 15_000 })
    await waitFor(() => expect(queryClient.isFetching()).toBe(0), { timeout: 20_000 })

    await waitFor(() => {
      const urls = tasksListUrls(fetchSpy)
      expect(urls.some((url) => url.includes('id=not.like.ONT-*'))).toBe(true)
      expect(urls.some((url) => url.includes('id=not.like.OFT-*'))).toBe(false)
    })

    const attachables = screen.getByRole('complementary', { name: 'Attachables' })
    expect(await within(attachables).findByText(title)).toBeTruthy()
    expect(within(attachables).queryByText('[DEMO] Welcome and policy briefing')).toBeNull()
    expect(within(attachables).getByText('1-1 of 1 item')).toBeTruthy()
  })

  it('does not filter the tasks tab when it is the only task-family tab', async () => {
    const customers = await callRpc<EntityMetadata>(
      'get_schema',
      { p_table_name: 'customers' },
      testToken(),
    )
    expect(customers.attachables?.some((item) => item.entity_name === 'onboarding_tasks')).toBe(false)
    const idColumn = customers.table?.id_column
    const rows = (await (await db(`/customers?select=${idColumn}&limit=1`)).json()) as Record<string, unknown>[]
    const recordId = String(rows[0][idColumn as string])

    const ui = userEvent.setup()
    renderInApp(
      <DataFormPage schema={customers} recordId={recordId} formMode="edit" />,
      { initialEntries: [`/nwind/customers/${recordId}/view`], anyPath: true },
    )

    await ui.click(await screen.findByRole('tab', { name: 'Tasks' }))
    await waitFor(() => {
      expect(document.querySelector('[data-slot=attachable-skeleton]')).toBeNull()
    }, { timeout: 15_000 })

    await waitFor(() => {
      const urls = tasksListUrls(fetchSpy)
      expect(urls.length).toBeGreaterThan(0)
      expect(urls.some((url) => url.includes('id=not.like.'))).toBe(false)
    })
  })
})
